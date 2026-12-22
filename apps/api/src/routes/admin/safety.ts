import { quarantineImages, releaseImage } from '../../storage/quarantine.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import sharp from 'sharp';
import { one, q, tx } from '../../lib/db.js';
import { assertManageable, staff } from './guard.js';
import { audit } from '../../lib/audit.js';
import { clientIp } from '../../http/context.js';
import { storage } from '../../storage/storage.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { invalidateTerms, loadTerms, matchTerms } from '../../safety/blocklist.js';
import { findUnderageNumbers } from '../../safety/normalize.js';
import { sendMail } from '../../lib/mailer.js';

async function targetPreview(type: string, id: string) {
  if (type === 'image') {
    const img = await one('SELECT id, user_id, rating, status, visibility, storage_key, thumb_key, safety_scores, recipe, created_at FROM images WHERE id::text=$1', [id]);
    return img ? { ...img, storage_key: undefined, thumb_key: undefined } : null;
  }
  if (type === 'character') return one('SELECT id, user_id, name, recipe, status FROM characters WHERE id::text=$1', [id]);
  if (type === 'user') return one('SELECT id, email, status, risk_score, created_at FROM users WHERE id::text=$1', [id]);
  return null;
}

export async function adminSafety(app: FastifyInstance) {
  /** Queue ordered by severity: CSAM/minor > real person / non-consensual > illegal > other, then SLA. */
  app.get('/admin/moderation/queue', async (req) => {
    staff(req, 'moderation');
    const { status } = z.object({ status: z.string().default('open') }).parse(req.query);
    const statuses = status === 'open' ? ['open', 'in_review', 'escalated'] : [status];
    const rows = await q(`SELECT r.*, (r.sla_due_at < now()) AS overdue, u.email reporter FROM reports r LEFT JOIN users u ON u.id=r.reporter_id
                          WHERE r.status = ANY($1) ORDER BY r.severity, r.sla_due_at LIMIT 200`, [statuses]);
    return { items: rows };
  });
  app.get('/admin/reports/:id', async (req) => {
    const me = staff(req, 'moderation');
    const r = await one('SELECT * FROM reports WHERE id=$1', [(req.params as any).id]);
    if (!r) throw notFound();
    if (r.status === 'open') { await q("UPDATE reports SET status='in_review', handled_by=$2 WHERE id=$1", [r.id, me.id]); r.status = 'in_review'; r.handled_by = me.id; }
    const target = await targetPreview(r.target_type, r.target_id);
    const actions = await q('SELECT a.*, u.email actor FROM moderation_actions a LEFT JOIN users u ON u.id=a.actor_id WHERE target_id=$1 ORDER BY created_at DESC', [r.target_id]);
    return { report: r, target, actions };
  });

  /**
   * Moderator image view. Always blurred server-side by default; ?reveal=1 returns the clear image and is audited.
   * CSAM-suspected items are NEVER revealed through this endpoint (handled per SOP in an isolated environment).
   */
  app.get('/admin/images/:id/view', async (req, reply) => {
    const me = staff(req, 'moderation');
    const img = await one('SELECT * FROM images WHERE id=$1', [(req.params as any).id]);
    if (!img) throw notFound();
    const reveal = (req.query as any).reveal === '1';
    const csam = img.safety_scores?.blocked === 'csam_suspect' || !!(await one("SELECT 1 FROM legal_holds WHERE image_id=$1", [img.id]));
    const bucket = img.status === 'quarantined' ? 'quarantine' : 'main';
    const other = bucket === 'main' ? 'quarantine' : 'main';
    let buf = await storage.get(bucket, img.storage_key).catch(() => storage.get(other, img.storage_key)).catch(() => null);
    if (!buf) throw notFound();
    if (!reveal || csam) buf = await sharp(buf).resize({ width: 512 }).blur(40).png().toBuffer();
    else await audit(me.id, 'moderation.reveal_image', `image:${img.id}`, { status: img.status }, clientIp(req));
    reply.header('cache-control', 'no-store').type('image/png');
    return reply.send(buf);
  });

  const ACTION_EFFECT: Record<string, (c: any, type: string, id: string) => Promise<void>> = {
    hide: async (c, t, id) => { if (t === 'image') await q("UPDATE images SET status='hidden' WHERE id::text=$1 AND status='visible'", [id], c); if (t === 'character') await q("UPDATE characters SET status='hidden' WHERE id::text=$1 AND status='active'", [id], c); },
    unhide: async (c, t, id) => { if (t === 'image') await q("UPDATE images SET status='visible' WHERE id::text=$1 AND status='hidden'", [id], c); if (t === 'character') await q("UPDATE characters SET status='active' WHERE id::text=$1 AND status='hidden'", [id], c); },
    remove: async (c, t, id) => { if (t === 'image') await q("UPDATE images SET status='removed', visibility='private' WHERE id::text=$1 AND status <> 'quarantined'", [id], c); if (t === 'character') await q("UPDATE characters SET status='removed' WHERE id::text=$1", [id], c); },
    quarantine: async (c, t, id) => { if (t === 'image') await quarantineImages(c, 'id::text=$1', [id]); },
    restore: async (c, t, id) => {
      if (t === 'user') await q("UPDATE users SET status='active' WHERE id::text=$1 AND status <> 'deleted'", [id], c);
      if (t === 'image') {
        const held = await one("SELECT 1 FROM legal_holds WHERE image_id::text=$1 AND category='csam_suspect' AND status <> 'closed'", [id], c);
        if (held) throw badRequest('LEGAL_HOLD', 'This picture is under a legal hold. Close the hold before restoring it.');
        await releaseImage(c, id);
      }
    },
    warn: async () => {},
    limit: async (c, t, id) => { if (t === 'user') await q("UPDATE users SET status='limited', nsfw_enabled=false WHERE id::text=$1 AND status <> 'deleted'", [id], c); },
    suspend: async (c, t, id) => { if (t === 'user') { await q("UPDATE users SET status='suspended' WHERE id::text=$1 AND status <> 'deleted'", [id], c); await q('DELETE FROM sessions WHERE user_id::text=$1', [id], c); } },
    ban: async (c, t, id) => {
      if (t !== 'user') return;
      await q("UPDATE users SET status='banned', nsfw_enabled=false WHERE id::text=$1 AND status <> 'deleted'", [id], c);
      await q('DELETE FROM sessions WHERE user_id::text=$1', [id], c);
      await q("UPDATE images SET visibility='private' WHERE user_id::text=$1", [id], c);
    },
    escalate_legal: async (c, t, id) => {
      const userId = t === 'user' ? id : t === 'likeness' ? null : (await one(`SELECT user_id FROM ${t === 'image' ? 'images' : 'characters'} WHERE id::text=$1`, [id], c))?.user_id;
      await q('INSERT INTO legal_holds(user_id, image_id, category, evidence) VALUES ($1,$2,$3,$4)', [userId ?? null, t === 'image' ? id : null, 'manual_escalation', JSON.stringify({ target_type: t, target_id: id, at: new Date().toISOString() })], c);
    },
    dismiss: async () => {},
  };

  app.post('/admin/moderation/actions', async (req) => {
    const me = staff(req, 'moderation');
    const b = z.object({
      target_type: z.enum(['image', 'character', 'user', 'likeness']), target_id: z.string(), action: z.enum(['hide', 'unhide', 'remove', 'quarantine', 'warn', 'limit', 'suspend', 'ban', 'restore', 'escalate_legal', 'dismiss']),
      reason: z.string().min(3).max(1000), report_id: z.string().uuid().optional(), resolve_report: z.boolean().default(true),
    }).parse(req.body);
    if (['suspend', 'ban', 'limit'].includes(b.action) && b.target_type !== 'user') throw badRequest('ACTION_NEEDS_USER');
    if (b.target_type === 'likeness' && !['dismiss', 'escalate_legal'].includes(b.action)) throw badRequest('ACTION_NOT_APPLICABLE', 'Likeness claims can only be dismissed or escalated.');
    if (b.target_type === 'user' && ['limit', 'suspend', 'ban', 'restore'].includes(b.action)) {
      if (b.target_id === me.id) throw forbidden('SELF_CHANGE', 'You cannot change your own status.');
      await assertManageable(me, b.target_id);
    }
    await tx(async (c) => {
      await ACTION_EFFECT[b.action](c, b.target_type, b.target_id);
      await q('INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason, report_id) VALUES ($1,$2,$3,$4,$5,$6)', [me.id, b.target_type, b.target_id, b.action, b.reason, b.report_id ?? null], c);
      if (b.report_id && b.resolve_report) {
        const st = b.action === 'dismiss' ? 'dismissed' : b.action === 'escalate_legal' ? 'escalated' : 'actioned';
        await q('UPDATE reports SET status=$2, handled_by=$3, handled_at=now(), resolution=$4 WHERE id=$1', [b.report_id, st, me.id, `${b.action}: ${b.reason}`], c);
      }
      await audit(me.id, `moderation.${b.action}`, `${b.target_type}:${b.target_id}`, { reason: b.reason, report: b.report_id }, clientIp(req), c);
    });
    if (b.action === 'warn' && b.target_type === 'user') {
      const u = await one('SELECT email FROM users WHERE id::text=$1', [b.target_id]);
      if (u) await sendMail(u.email, 'Account warning', `Your recent activity violated our Acceptable Use Policy: ${b.reason}`);
    }
    // Notify reporter of outcome (PRD journey step 6)
    if (b.report_id) {
      const r = await one('SELECT reporter_email FROM reports WHERE id=$1', [b.report_id]);
      if (r?.reporter_email) await sendMail(r.reporter_email, 'Your report has been reviewed', `Thank you. Outcome: ${b.action === 'dismiss' ? 'no violation found' : 'action taken'}.`);
    }
    return { ok: true };
  });

  app.get('/admin/moderation/events', async (req) => {
    staff(req, 'moderation');
    const f = z.object({ category: z.string().optional(), gate: z.string().optional() }).parse(req.query);
    const params: unknown[] = [];
    const where = ['TRUE'];
    if (f.category) { params.push(f.category); where.push(`e.category=$${params.length}`); }
    if (f.gate) { params.push(f.gate); where.push(`e.gate=$${params.length}`); }
    const items = await q(`SELECT e.*, u.email FROM moderation_events e LEFT JOIN users u ON u.id=e.user_id WHERE ${where.join(' AND ')} ORDER BY e.id DESC LIMIT 300`, params);
    const stats = await q("SELECT category, COUNT(*)::int n FROM moderation_events WHERE created_at > now() - interval '7 days' GROUP BY category ORDER BY n DESC");
    return { items, stats };
  });

  // Images (gallery curation + review)
  app.get('/admin/images', async (req) => {
    staff(req, 'moderation');
    const f = z.object({ status: z.string().optional(), visibility: z.string().optional(), rating: z.string().optional(), user_id: z.string().optional() }).parse(req.query);
    const params: unknown[] = [];
    const where = ['TRUE'];
    for (const [k, v] of Object.entries(f)) if (v) { params.push(v); where.push(`${k}=$${params.length}`); }
    return { items: await q(`SELECT id, user_id, job_id, rating, status, visibility, is_featured, age_estimate_min, safety_scores, style, ethnicity, created_at FROM images WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT 120`, params) };
  });
  app.patch('/admin/images/:id', async (req) => {
    const me = staff(req, 'catalog');
    const b = z.object({ visibility: z.enum(['private', 'public', 'gallery']).optional(), is_featured: z.boolean().optional() }).parse(req.body);
    const r = await one("UPDATE images SET visibility=COALESCE($2,visibility), is_featured=COALESCE($3,is_featured) WHERE id=$1 AND status='visible' RETURNING id", [(req.params as any).id, b.visibility ?? null, b.is_featured ?? null]);
    if (!r) throw badRequest('NOT_VISIBLE', 'Only visible images can be published to the gallery');
    await audit(me.id, 'gallery.curate', `image:${r.id}`, b, clientIp(req));
    return { ok: true };
  });

  // Legal holds (CSAM / escalations): record hotline reports
  app.get('/admin/legal-holds', async (req) => {
    staff(req, 'legal');
    return { items: await q('SELECT h.id, h.user_id, h.image_id, h.category, h.status, h.reported_to, h.reported_ref, h.reported_at, h.created_at, u.email FROM legal_holds h LEFT JOIN users u ON u.id=h.user_id ORDER BY h.created_at DESC') };
  });
  app.get('/admin/legal-holds/:id', async (req) => {
    const me = staff(req, 'legal');
    const h = await one('SELECT * FROM legal_holds WHERE id=$1', [(req.params as any).id]);
    if (!h) throw notFound();
    await audit(me.id, 'legal.view_hold', `hold:${h.id}`, null, clientIp(req));
    return h;
  });
  app.patch('/admin/legal-holds/:id', async (req) => {
    const me = staff(req, 'legal');
    const b = z.object({ status: z.enum(['open', 'reported', 'closed']), reported_to: z.string().max(200).optional(), reported_ref: z.string().max(200).optional() }).parse(req.body);
    if (b.status === 'reported' && (!b.reported_to || !b.reported_ref)) throw badRequest('REPORT_DETAILS_REQUIRED', 'Record the hotline/agency and reference number.');
    await q('UPDATE legal_holds SET status=$2, reported_to=COALESCE($3,reported_to), reported_ref=COALESCE($4,reported_ref), reported_at=CASE WHEN $2=\'reported\' THEN now() ELSE reported_at END WHERE id=$1',
      [(req.params as any).id, b.status, b.reported_to ?? null, b.reported_ref ?? null]);
    await audit(me.id, 'legal.update_hold', `hold:${(req.params as any).id}`, b, clientIp(req));
    return { ok: true };
  });

  // Blocklist
  app.get('/admin/blocklist', async (req) => { staff(req, 'blocklist'); return { items: await q('SELECT * FROM blocklist_terms ORDER BY category, term') }; });
  app.post('/admin/blocklist', async (req) => {
    const me = staff(req, 'blocklist');
    const b = z.object({ term: z.string().min(1).max(200), lang: z.string().default('any'), category: z.enum(['minor', 'real_person', 'non_consensual', 'illegal', 'violence', 'bestiality', 'incest', 'other']), match_mode: z.enum(['contains', 'word', 'regex']).default('contains') }).parse(req.body);
    if (b.match_mode === 'regex') { try { new RegExp(b.term, 'iu'); } catch { throw badRequest('BAD_REGEX'); } }
    const r = await one('INSERT INTO blocklist_terms(term, lang, category, match_mode) VALUES ($1,$2,$3,$4) ON CONFLICT (term, category) DO UPDATE SET enabled=true, match_mode=CASE WHEN EXCLUDED.category=\'minor\' THEN blocklist_terms.match_mode ELSE EXCLUDED.match_mode END RETURNING *', [b.term, b.lang, b.category, b.match_mode]);
    invalidateTerms();
    await audit(me.id, 'blocklist.add', `term:${r.id}`, b, clientIp(req));
    return r;
  });
  app.patch('/admin/blocklist/:id', async (req) => {
    const me = staff(req, 'blocklist');
    const b = z.object({ enabled: z.boolean() }).parse(req.body);
    const t = await one('SELECT category FROM blocklist_terms WHERE id=$1', [(req.params as any).id]);
    // Minor-safety terms can be added but never disabled from the console (hard line R1).
    if (t?.category === 'minor' && !b.enabled) throw badRequest('HARD_LINE', 'Minor-safety terms cannot be disabled.');
    await q('UPDATE blocklist_terms SET enabled=$2 WHERE id=$1', [(req.params as any).id, b.enabled]);
    invalidateTerms();
    await audit(me.id, 'blocklist.toggle', `term:${(req.params as any).id}`, b, clientIp(req));
    return { ok: true };
  });
  app.post('/admin/blocklist/test', async (req) => {
    staff(req, 'blocklist');
    const { text } = z.object({ text: z.string().max(2000) }).parse(req.body);
    return { hits: matchTerms(text, await loadTerms(true)), underage_numbers: findUnderageNumbers(text) };
  });
}
