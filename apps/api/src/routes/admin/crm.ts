import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q, tx } from '../../lib/db.js';
import { assertManageable, staff } from './guard.js';
import { audit } from '../../lib/audit.js';
import { clientIp } from '../../http/context.js';
import { balances, adjust } from '../../domain/ledger.js';
import { ageVerificationLevel } from '../../domain/policy.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { sendMail } from '../../lib/mailer.js';

const SEGMENTS: Record<string, string> = {
  paying: "EXISTS (SELECT 1 FROM payment_orders o WHERE o.user_id=u.id AND o.status IN ('paid','partial'))",
  never_paid: "NOT EXISTS (SELECT 1 FROM payment_orders o WHERE o.user_id=u.id AND o.status IN ('paid','partial'))",
  whales: "(SELECT COALESCE(SUM(price_amount),0) FROM payment_orders o WHERE o.user_id=u.id AND o.status IN ('paid','partial')) >= 200",
  dormant_payers: "EXISTS (SELECT 1 FROM payment_orders o WHERE o.user_id=u.id AND o.status='paid') AND (u.last_login_at IS NULL OR u.last_login_at < now() - interval '30 days')",
  unverified_email: 'u.email_verified_at IS NULL',
  age_verified: "EXISTS (SELECT 1 FROM age_verifications a WHERE a.user_id=u.id AND a.result='passed')",
  high_risk: 'u.risk_score >= 25',
  new_7d: "u.created_at > now() - interval '7 days'",
};

const USER_COLS = `u.id, u.email, u.display_name, u.status, u.role, u.country_code, u.last_ip_country, u.locale, u.risk_score, u.nsfw_enabled,
  u.email_verified_at, u.created_at, u.last_login_at, u.totp_enabled,
  (SELECT COALESCE(SUM(price_amount),0)::float FROM payment_orders o WHERE o.user_id=u.id AND o.status IN ('paid','partial')) AS ltv_usd,
  (SELECT COUNT(*)::int FROM generation_jobs j WHERE j.user_id=u.id) AS generations,
  (SELECT balance FROM credit_accounts c WHERE c.owner_type='user' AND c.owner_id=u.id AND c.kind='available') AS credits,
  (SELECT array_agg(tag ORDER BY tag) FROM crm_tags t WHERE t.user_id=u.id) AS tags`;

export async function adminCrm(app: FastifyInstance) {
  app.get('/admin/users', async (req, reply) => {
    staff(req, 'users.read');
    const f = z.object({
      q: z.string().optional(), status: z.string().optional(), role: z.string().optional(), country: z.string().optional(), tag: z.string().optional(),
      segment: z.enum(Object.keys(SEGMENTS) as [string, ...string[]]).optional(), sort: z.enum(['created', 'ltv', 'last_login', 'risk']).default('created'),
      page: z.coerce.number().int().min(1).max(100_000).default(1), format: z.enum(['json', 'csv']).default('json'),
    }).parse(req.query);
    const params: unknown[] = [];
    const where: string[] = ["u.status <> 'deleted'"];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll('$?', `$${params.length}`)); };
    if (f.q) add("(u.email ILIKE $? OR u.display_name ILIKE $? OR u.id::text ILIKE $?)", `%${f.q}%`);
    if (f.status) add('u.status = $?', f.status);
    if (f.role) add('u.role = $?', f.role);
    if (f.country) add('(u.country_code = $? OR u.last_ip_country = $?)', f.country.toUpperCase());
    if (f.tag) add('EXISTS (SELECT 1 FROM crm_tags t WHERE t.user_id=u.id AND t.tag=$?)', f.tag);
    if (f.segment) where.push(SEGMENTS[f.segment]);
    const order = { created: 'u.created_at DESC', ltv: 'ltv_usd DESC', last_login: 'u.last_login_at DESC NULLS LAST', risk: 'u.risk_score DESC' }[f.sort];
    const limit = f.format === 'csv' ? 10000 : 50;
    const rows = await q(`SELECT ${USER_COLS} FROM users u WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${limit} OFFSET ${(f.page - 1) * 50}`, params);
    const total = await one<{ n: number }>(`SELECT COUNT(*)::int n FROM users u WHERE ${where.join(' AND ')}`, params);
    if (f.format === 'csv') {
      const u = staff(req, 'crm');
      await audit(u.id, 'crm.export_csv', null, { filters: f, rows: rows.length }, clientIp(req));
      const head = ['id', 'email', 'display_name', 'status', 'country_code', 'ltv_usd', 'credits', 'generations', 'created_at', 'last_login_at', 'tags'];
      // A leading ' keeps spreadsheets from running user-chosen text such as "=HYPERLINK(…)" as a formula.
      const esc = (v: any) => `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" : '') + String(v ?? '').replaceAll('"', '""')}"`;
      reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="users-${new Date().toISOString().slice(0, 10)}.csv"`);
      return '\ufeff' + [head.join(','), ...rows.map((r) => head.map((h) => esc(Array.isArray(r[h]) ? r[h].join('|') : r[h] instanceof Date ? r[h].toISOString() : r[h])).join(','))].join('\n');
    }
    return { items: rows, total: total?.n ?? 0, page: f.page, segments: Object.keys(SEGMENTS) };
  });

  app.get('/admin/users/:id', async (req) => {
    const me = staff(req, 'users.read');
    const id = (req.params as any).id;
    const user = await one(`SELECT ${USER_COLS}, u.birth_year, u.age_gate_confirmed_at, u.deleted_at FROM users u WHERE u.id=$1`, [id]);
    if (!user) throw notFound();
    const [bal, av, avs, orders, jobs, notes, tickets, events, actions, reports, sessions, adjustments] = await Promise.all([
      balances(id), ageVerificationLevel(id),
      q('SELECT vendor, method, level, result, verified_at, expires_at, created_at FROM age_verifications WHERE user_id=$1 ORDER BY created_at DESC', [id]),
      q('SELECT id, price_amount::float, pay_currency, status, credits_granted, np_status, created_at, paid_at FROM payment_orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [id]),
      q('SELECT id, status, rating, credits_cost, provider_key, created_at FROM generation_jobs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [id]),
      q('SELECT n.id, n.body, n.pinned, n.created_at, a.email AS author FROM crm_notes n JOIN users a ON a.id=n.author_id WHERE n.user_id=$1 ORDER BY n.pinned DESC, n.created_at DESC', [id]),
      q('SELECT id, number, subject, status, priority, category, last_message_at FROM support_tickets WHERE user_id=$1 ORDER BY last_message_at DESC', [id]),
      q('SELECT gate, category, detail, created_at FROM moderation_events WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [id]),
      q("SELECT action, reason, created_at, actor_id FROM moderation_actions WHERE target_type='user' AND target_id=$1 ORDER BY created_at DESC", [id]),
      q("SELECT id, reason, status, created_at FROM reports WHERE (target_type='user' AND target_id=$1) OR target_id IN (SELECT id::text FROM images WHERE user_id=$1::uuid) ORDER BY created_at DESC LIMIT 50", [id]),
      q('SELECT id, ip, user_agent, created_at, expires_at FROM sessions WHERE user_id=$1 AND expires_at > now() ORDER BY created_at DESC', [id]),
      q('SELECT a.id, a.amount, a.reason, a.status, a.created_at, r.email requested_by, v.email reviewed_by FROM credit_adjustments a JOIN users r ON r.id=a.requested_by LEFT JOIN users v ON v.id=a.reviewed_by WHERE a.user_id=$1 ORDER BY a.created_at DESC', [id]),
    ]);
    await audit(me.id, 'crm.view_user', `user:${id}`, null, clientIp(req));
    return { user, balances: bal, age_verified: av, age_verifications: avs, orders, jobs, notes, tickets, moderation_events: events, moderation_actions: actions, reports, sessions, adjustments };
  });

  app.patch('/admin/users/:id', async (req) => {
    const me = staff(req, 'users.write');
    const id = (req.params as any).id;
    const b = z.object({
      status: z.enum(['active', 'limited', 'suspended', 'banned']).optional(), role: z.enum(['user', 'moderator', 'finance', 'support', 'admin', 'superadmin']).optional(),
      nsfw_enabled: z.literal(false).optional(), reason: z.string().min(3).max(500),
    }).parse(req.body);
    if (b.role) staff(req, 'users.roles');
    if (id === me.id && (b.role || b.status)) throw forbidden('SELF_CHANGE', 'You cannot change your own role or status.');
    const before = await one('SELECT status, role, nsfw_enabled FROM users WHERE id=$1', [id]);
    if (!before || before.status === 'deleted') throw notFound();
    await assertManageable(me, id);
    await tx(async (c) => {
      await q('UPDATE users SET status=COALESCE($2,status), role=COALESCE($3,role), nsfw_enabled=COALESCE($4,nsfw_enabled) WHERE id=$1', [id, b.status ?? null, b.role ?? null, b.nsfw_enabled ?? null], c);
      if (b.status && ['suspended', 'banned'].includes(b.status)) await q('DELETE FROM sessions WHERE user_id=$1', [id], c);
      if (b.status) {
        const action = { active: 'restore', limited: 'limit', suspended: 'suspend', banned: 'ban' }[b.status];
        await q("INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason) VALUES ($1,'user',$2,$3,$4)", [me.id, id, action, b.reason], c);
      }
      await audit(me.id, 'user.update', `user:${id}`, { before, after: b }, clientIp(req), c);
    });
    return { ok: true };
  });

  app.delete('/admin/users/:id/sessions', async (req) => {
    const me = staff(req, 'users.write');
    await assertManageable(me, (req.params as any).id);
    await q('DELETE FROM sessions WHERE user_id=$1', [(req.params as any).id]);
    await audit(me.id, 'user.force_logout', `user:${(req.params as any).id}`, null, clientIp(req));
    return { ok: true };
  });

  // Tags & notes
  app.post('/admin/users/:id/tags', async (req) => {
    const me = staff(req, 'crm');
    const { tag } = z.object({ tag: z.string().min(1).max(40).regex(/^[\p{L}\p{N}_\-: ]+$/u) }).parse(req.body);
    await q('INSERT INTO crm_tags(user_id, tag, created_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [(req.params as any).id, tag.trim().toLowerCase(), me.id]);
    return { ok: true };
  });
  app.delete('/admin/users/:id/tags/:tag', async (req) => {
    staff(req, 'crm');
    await q('DELETE FROM crm_tags WHERE user_id=$1 AND tag=$2', [(req.params as any).id, (req.params as any).tag]);
    return { ok: true };
  });
  app.get('/admin/tags', async (req) => {
    staff(req, 'users.read');
    return { items: await q('SELECT tag, COUNT(*)::int n FROM crm_tags GROUP BY tag ORDER BY n DESC') };
  });
  app.post('/admin/users/:id/notes', async (req) => {
    const me = staff(req, 'crm');
    const b = z.object({ body: z.string().min(1).max(5000), pinned: z.boolean().optional() }).parse(req.body);
    return one('INSERT INTO crm_notes(user_id, author_id, body, pinned) VALUES ($1,$2,$3,$4) RETURNING id', [(req.params as any).id, me.id, b.body, b.pinned ?? false]);
  });

  // ── Credit adjustments: maker-checker (requester ≠ approver), all audited ──
  app.get('/admin/credit-adjustments', async (req) => {
    staff(req, 'credits.request');
    const { status } = z.object({ status: z.string().optional() }).parse(req.query);
    return {
      items: await q(`SELECT a.*, u.email user_email, r.email requested_by_email, v.email reviewed_by_email FROM credit_adjustments a
                      JOIN users u ON u.id=a.user_id JOIN users r ON r.id=a.requested_by LEFT JOIN users v ON v.id=a.reviewed_by
                      ${status ? 'WHERE a.status=$1' : ''} ORDER BY a.created_at DESC LIMIT 200`, status ? [status] : []),
    };
  });
  app.post('/admin/credit-adjustments', async (req) => {
    const me = staff(req, 'credits.request');
    const b = z.object({ user_id: z.string().uuid(), amount: z.number().int().refine((n) => n !== 0).refine((n) => Math.abs(n) <= 1_000_000), reason: z.string().min(5).max(500) }).parse(req.body);
    const r = await one('INSERT INTO credit_adjustments(user_id, amount, reason, requested_by) VALUES ($1,$2,$3,$4) RETURNING *', [b.user_id, b.amount, b.reason, me.id]);
    await audit(me.id, 'credits.adjust_requested', `user:${b.user_id}`, b, clientIp(req));
    return r;
  });
  app.post('/admin/credit-adjustments/:id/:decision', async (req) => {
    const me = staff(req, 'credits.approve');
    const { id, decision } = req.params as any;
    if (!['approve', 'reject'].includes(decision)) throw badRequest('BAD_DECISION');
    return tx(async (c) => {
      const a = await one("SELECT * FROM credit_adjustments WHERE id=$1 AND status='pending' FOR UPDATE", [id], c);
      if (!a) throw notFound();
      if (a.requested_by === me.id) throw forbidden('FOUR_EYES', 'The requester cannot approve their own adjustment.');
      let txn = null;
      if (decision === 'approve') txn = await adjust(c, a.user_id, Number(a.amount), a.id, me.id, a.reason);
      await q('UPDATE credit_adjustments SET status=$2, reviewed_by=$3, reviewed_at=now(), txn_id=$4 WHERE id=$1', [id, decision === 'approve' ? 'approved' : 'rejected', me.id, txn], c);
      await audit(me.id, `credits.adjust_${decision}d`, `user:${a.user_id}`, { adjustment: id, amount: a.amount }, clientIp(req), c);
      return { ok: true };
    });
  });

  // ── Support tickets (CRM inbox) ──
  app.get('/admin/tickets', async (req) => {
    staff(req, 'tickets');
    const f = z.object({ status: z.string().optional(), assignee: z.string().optional(), category: z.string().optional(), q: z.string().optional() }).parse(req.query);
    const params: unknown[] = [];
    const where = ['TRUE'];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll('$?', `$${params.length}`)); };
    if (f.status === 'active') where.push("t.status IN ('open','pending_internal')");
    else if (f.status) add('t.status=$?', f.status);
    if (f.assignee === 'me') add('t.assignee_id=$?', req.user!.id);
    else if (f.assignee === 'none') where.push('t.assignee_id IS NULL');
    if (f.category) add('t.category=$?', f.category);
    if (f.q) add('(t.subject ILIKE $? OR t.email ILIKE $?)', `%${f.q}%`);
    return {
      items: await q(`SELECT t.*, a.email assignee_email, (SELECT body FROM support_messages m WHERE m.ticket_id=t.id ORDER BY created_at DESC LIMIT 1) last_message
                      FROM support_tickets t LEFT JOIN users a ON a.id=t.assignee_id WHERE ${where.join(' AND ')}
                      ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, t.last_message_at DESC LIMIT 200`, params),
    };
  });
  app.get('/admin/tickets/:id', async (req) => {
    staff(req, 'tickets');
    const t = await one('SELECT t.*, a.email assignee_email FROM support_tickets t LEFT JOIN users a ON a.id=t.assignee_id WHERE t.id=$1', [(req.params as any).id]);
    if (!t) throw notFound();
    const messages = await q('SELECT m.*, u.email author_email FROM support_messages m LEFT JOIN users u ON u.id=m.author_id WHERE ticket_id=$1 ORDER BY created_at', [t.id]);
    const staffList = await q("SELECT id, email FROM users WHERE role IN ('support','admin','superadmin','finance','moderator') AND status='active'");
    return { ...t, messages, staff: staffList };
  });
  app.post('/admin/tickets/:id/messages', async (req) => {
    const me = staff(req, 'tickets');
    const b = z.object({ body: z.string().min(1).max(5000), internal: z.boolean().default(false) }).parse(req.body);
    const t = await one('SELECT * FROM support_tickets WHERE id=$1', [(req.params as any).id]);
    if (!t) throw notFound();
    await q("INSERT INTO support_messages(ticket_id, author_id, author_kind, body, internal) VALUES ($1,$2,'staff',$3,$4)", [t.id, me.id, b.body, b.internal]);
    if (!b.internal) {
      await q("UPDATE support_tickets SET status='pending_user', last_message_at=now(), assignee_id=COALESCE(assignee_id,$2) WHERE id=$1", [t.id, me.id]);
      await sendMail(t.email, `Re: [#${t.number}] ${t.subject}`, `${b.body}\n\nReply in your account: Support → #${t.number}`);
    }
    return { ok: true };
  });
  app.patch('/admin/tickets/:id', async (req) => {
    staff(req, 'tickets');
    const b = z.object({ status: z.enum(['open', 'pending_user', 'pending_internal', 'resolved', 'closed']).optional(), priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(), assignee_id: z.string().uuid().nullable().optional() }).parse(req.body);
    await q('UPDATE support_tickets SET status=COALESCE($2,status), priority=COALESCE($3,priority), assignee_id=CASE WHEN $5 THEN $4::uuid ELSE assignee_id END WHERE id=$1',
      [(req.params as any).id, b.status ?? null, b.priority ?? null, b.assignee_id ?? null, b.assignee_id !== undefined]);
    return { ok: true };
  });
}
