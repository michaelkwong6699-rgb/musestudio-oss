import { quarantineImages } from '../storage/quarantine.js';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q, tx } from '../lib/db.js';
import { requireUser } from '../http/context.js';
import { badRequest, notFound, unauthorized } from '../lib/errors.js';
import { SEVERITY, slaFor } from '../safety/gates.js';
import { sendMail } from '../lib/mailer.js';
import { config } from '../lib/config.js';

export async function supportRoutes(app: FastifyInstance) {
  /** TS-5: report any image / character / user; likeness claims ("my face is being used") may be filed without an account. */
  app.post('/reports', { config: { rateLimit: { max: 20, timeWindow: '10 minutes' } } }, async (req) => {
    const b = z.object({
      target_type: z.enum(['image', 'character', 'user', 'likeness']), target_id: z.string().max(100),
      reason: z.enum(['minor', 'real_person', 'non_consensual', 'illegal', 'likeness_claim', 'other']),
      detail: z.string().max(2000).optional(), email: z.string().email().optional(),
    }).parse(req.body);
    if (!req.user && b.reason !== 'likeness_claim') throw unauthorized('Please sign in to report, or use the likeness claim form.');
    if (!req.user && !b.email) throw badRequest('EMAIL_REQUIRED');
    const report = await tx(async (c) => {
      const r = await one(`INSERT INTO reports(reporter_id, reporter_email, target_type, target_id, reason, detail, severity, sla_due_at)
                           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, sla_due_at`,
        [req.user?.id ?? null, b.email ?? req.user?.email ?? null, b.target_type, b.target_id, b.reason, b.detail ?? null, SEVERITY[b.reason] ?? 4, slaFor(b.reason)], c);
      // T&S §6.1 first response: minor → immediate quarantine; real person / non-consensual / likeness → auto-hide pending review.
      if (b.target_type === 'image') {
        if (b.reason === 'minor') {
          await quarantineImages(c, "id::text=$1 AND status='visible'", [b.target_id]);
          await q("INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason, report_id) VALUES (NULL,'image',$1,'quarantine','auto: report minor',$2)", [b.target_id, r!.id], c);
        } else if (['real_person', 'non_consensual', 'likeness_claim'].includes(b.reason)) {
          await q("UPDATE images SET status='hidden' WHERE id::text=$1 AND status='visible'", [b.target_id], c);
          await q("INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason, report_id) VALUES (NULL,'image',$1,'hide','auto: report',$2)", [b.target_id, r!.id], c);
        }
      }
      if (b.target_type === 'character' && b.reason !== 'other') await q("UPDATE characters SET status='hidden' WHERE id::text=$1 AND status='active'", [b.target_id], c);
      return r;
    });
    if (b.reason === 'minor') await sendMail(config.SAFETY_ALERT_EMAIL, '[URGENT] Minor-safety report', `Report ${report!.id} on ${b.target_type} ${b.target_id}. SLA 1h.`);
    return { id: report!.id, status: 'open' };
  });

  app.get('/support/tickets', async (req) => {
    const u = requireUser(req);
    return { items: await q('SELECT id, number, subject, category, status, last_message_at, created_at FROM support_tickets WHERE user_id=$1 ORDER BY last_message_at DESC', [u.id]) };
  });
  app.post('/support/tickets', { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const u = requireUser(req);
    const b = z.object({
      subject: z.string().min(3).max(150), body: z.string().min(1).max(5000),
      category: z.enum(['general', 'payment', 'credits', 'account', 'age_verification', 'content', 'privacy', 'likeness']).default('general'),
      related_order_id: z.string().uuid().optional(),
    }).parse(req.body);
    return tx(async (c) => {
      const t = await one(`INSERT INTO support_tickets(user_id, email, subject, category, related_order_id, priority) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, number`,
        [u.id, u.email, b.subject, b.category, b.related_order_id ?? null, b.category === 'payment' || b.category === 'likeness' ? 'high' : 'normal'], c);
      await q("INSERT INTO support_messages(ticket_id, author_id, author_kind, body) VALUES ($1,$2,'user',$3)", [t!.id, u.id, b.body], c);
      return t;
    });
  });
  app.get('/support/tickets/:id', async (req) => {
    const u = requireUser(req);
    const t = await one('SELECT id, number, subject, category, status, created_at FROM support_tickets WHERE id=$1 AND user_id=$2', [(req.params as any).id, u.id]);
    if (!t) throw notFound();
    const messages = await q('SELECT id, author_kind, body, created_at FROM support_messages WHERE ticket_id=$1 AND NOT internal ORDER BY created_at', [t.id]);
    return { ...t, messages };
  });
  app.post('/support/tickets/:id/messages', async (req) => {
    const u = requireUser(req);
    const { body } = z.object({ body: z.string().min(1).max(5000) }).parse(req.body);
    const t = await one("SELECT id FROM support_tickets WHERE id=$1 AND user_id=$2 AND status <> 'closed'", [(req.params as any).id, u.id]);
    if (!t) throw notFound();
    await q("INSERT INTO support_messages(ticket_id, author_id, author_kind, body) VALUES ($1,$2,'user',$3)", [t.id, u.id, body]);
    await q("UPDATE support_tickets SET status='open', last_message_at=now() WHERE id=$1", [t.id]);
    return { ok: true };
  });
}
