import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../../lib/db.js';
import { staff } from './guard.js';
import { audit } from '../../lib/audit.js';
import { clientIp } from '../../http/context.js';
import { syncOne } from '../../payments/service.js';
import { notFound } from '../../lib/errors.js';
import { flag } from '../../lib/flag.js';
import { np } from '../../payments/nowpayments.js';

export async function adminFinance(app: FastifyInstance) {
  app.get('/admin/orders', async (req) => {
    staff(req, 'orders');
    const f = z.object({ status: z.string().optional(), q: z.string().optional(), currency: z.string().optional(), page: z.coerce.number().int().min(1).max(100_000).default(1) }).parse(req.query);
    const params: unknown[] = [];
    const where = ['TRUE'];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replaceAll('$?', `$${params.length}`)); };
    if (f.status) add('o.status=$?', f.status);
    if (f.currency) add('o.pay_currency=$?', f.currency);
    if (f.q) add('(u.email ILIKE $? OR o.id::text=$? OR o.np_payment_id=$? OR o.np_invoice_id=$?)', f.q.includes('@') ? `%${f.q}%` : f.q);
    const rows = await q(`SELECT o.*, o.price_amount::float price_amount, u.email user_email, p.name package_name,
                          (o.status='pending' AND o.updated_at < now() - interval '2 hours') AS stale
                          FROM payment_orders o JOIN users u ON u.id=o.user_id JOIN credit_packages p ON p.id=o.package_id
                          WHERE ${where.join(' AND ')} ORDER BY o.created_at DESC LIMIT 50 OFFSET ${(f.page - 1) * 50}`, params);
    const sums = await one(`SELECT COUNT(*)::int n, COALESCE(SUM(o.price_amount) FILTER (WHERE o.status IN ('paid','partial')),0)::float paid_usd FROM payment_orders o JOIN users u ON u.id=o.user_id WHERE ${where.join(' AND ')}`, params);
    return { items: rows, ...sums, np_mode: np.mode() };
  });
  app.get('/admin/orders/:id', async (req) => {
    staff(req, 'orders');
    const o = await one('SELECT o.*, u.email user_email FROM payment_orders o JOIN users u ON u.id=o.user_id WHERE o.id=$1', [(req.params as any).id]);
    if (!o) throw notFound();
    const events = await q('SELECT id, source, np_status, signature_ok, processed, process_note, payload, received_at FROM payment_events WHERE order_id=$1 ORDER BY id', [o.id]);
    const ledger = await q("SELECT t.id, t.type, t.memo, t.created_at FROM credit_transactions t WHERE t.ref_type='payment_order' AND (t.ref_id=$1 OR t.ref_id=$1 || ':partial')", [o.id]);
    return { order: o, events, ledger };
  });
  /** Compare local vs NOWPayments state and apply (one-click sync). */
  app.post('/admin/orders/:id/sync', async (req) => {
    const me = staff(req, 'orders');
    const r = await syncOne((req.params as any).id);
    await audit(me.id, 'orders.sync', `order:${(req.params as any).id}`, { note: r.note }, clientIp(req));
    return r;
  });
  app.get('/admin/payment-events', async (req) => {
    staff(req, 'orders');
    const { bad } = z.object({ bad: flag.optional() }).parse(req.query);
    return { items: await q(`SELECT id, order_id, source, np_status, signature_ok, processed, process_note, received_at FROM payment_events ${bad ? 'WHERE NOT signature_ok' : ''} ORDER BY id DESC LIMIT 200`) };
  });

  // Packages & pricing
  app.get('/admin/packages', async (req) => { staff(req, 'pricing'); return { items: await q('SELECT id, name, price_usd::float AS price_usd, credits, bonus, active, sort, created_at, updated_at FROM credit_packages ORDER BY sort, 3') }; });
  const Pkg = z.object({ name: z.string().min(1).max(60), price_usd: z.number().positive().max(10000), credits: z.number().int().positive(), bonus: z.number().int().min(0).default(0), active: z.boolean().default(true), sort: z.number().int().default(0) });
  app.post('/admin/packages', async (req) => {
    const me = staff(req, 'pricing');
    const b = Pkg.parse(req.body);
    const r = await one('INSERT INTO credit_packages(name, price_usd, credits, bonus, active, sort) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [b.name, b.price_usd, b.credits, b.bonus, b.active, b.sort]);
    await audit(me.id, 'pricing.package_create', `package:${r.id}`, b, clientIp(req));
    return r;
  });
  app.patch('/admin/packages/:id', async (req) => {
    const me = staff(req, 'pricing');
    const b = Pkg.partial().parse(req.body);
    const before = await one('SELECT * FROM credit_packages WHERE id=$1', [(req.params as any).id]);
    if (!before) throw notFound();
    const m = { ...before, ...b };
    await q('UPDATE credit_packages SET name=$2, price_usd=$3, credits=$4, bonus=$5, active=$6, sort=$7, updated_at=now() WHERE id=$1', [before.id, m.name, m.price_usd, m.credits, m.bonus, m.active, m.sort]);
    await audit(me.id, 'pricing.package_update', `package:${before.id}`, { before, after: b }, clientIp(req));
    return { ok: true };
  });
  app.get('/admin/currencies', async (req) => {
    staff(req, 'pricing');
    const coins = new Set(await np.merchantCoins().catch(() => [] as string[]));
    return { items: (await q('SELECT * FROM pay_currencies ORDER BY sort, code')).map((c) => ({ ...c, available_at_nowpayments: coins.has(c.code) })) };
  });
  app.put('/admin/currencies/:code', async (req) => {
    const me = staff(req, 'pricing');
    const b = z.object({ label: z.string(), network: z.string(), address_hint: z.string().optional(), enabled: z.boolean(), featured: z.boolean().default(false), sort: z.number().int().default(0) }).parse(req.body);
    await q(`INSERT INTO pay_currencies(code, label, network, address_hint, enabled, featured, sort) VALUES ($1,$2,$3,$4,$5,$6,$7)
             ON CONFLICT (code) DO UPDATE SET label=$2, network=$3, address_hint=$4, enabled=$5, featured=$6, sort=$7`,
      [(req.params as any).code.toLowerCase(), b.label, b.network, b.address_hint ?? null, b.enabled, b.featured, b.sort]);
    await audit(me.id, 'pricing.currency_upsert', `currency:${(req.params as any).code}`, b, clientIp(req));
    return { ok: true };
  });
}
