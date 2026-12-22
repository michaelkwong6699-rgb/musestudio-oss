import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../lib/db.js';
import { config, isProd } from '../lib/config.js';
import { idemKey, requireUser } from '../http/context.js';
import { balances } from '../domain/ledger.js';
import { createOrder, handleIpn, listCurrencies } from '../payments/service.js';
import { mockRemember, signIpn, np } from '../payments/nowpayments.js';
import { forbidden, notFound } from '../lib/errors.js';

const orderView = (o: any) => ({
  id: o.id, status: o.status, mode: o.mode, price_amount: Number(o.price_amount), price_currency: o.price_currency, pay_currency: o.pay_currency,
  invoice_url: o.invoice_url, pay_address: o.pay_address, pay_amount: o.pay_amount ? Number(o.pay_amount) : null,
  actually_paid: o.actually_paid ? Number(o.actually_paid) : null, credits_planned: o.credits_planned, credits_granted: o.credits_granted,
  np_status: o.np_status, expires_at: o.expires_at, created_at: o.created_at, paid_at: o.paid_at,
});

export async function paymentRoutes(app: FastifyInstance) {
  app.get('/credits/balance', async (req) => {
    const u = requireUser(req);
    const b = await balances(u.id);
    const expiring = await q("SELECT remaining, expires_at FROM credit_lots WHERE user_id=$1 AND remaining>0 AND expires_at < now() + interval '30 days' ORDER BY expires_at", [u.id]);
    return { ...b, expiring_soon: expiring };
  });

  app.get('/credits/ledger', async (req) => {
    const u = requireUser(req);
    const { cursor } = z.object({ cursor: z.coerce.number().optional() }).parse(req.query);
    const rows = await q(
      `SELECT e.id, e.amount, a.kind AS account, t.type, t.memo, t.ref_type, t.ref_id, e.created_at
       FROM credit_entries e JOIN credit_accounts a ON a.id=e.account_id JOIN credit_transactions t ON t.id=e.txn_id
       WHERE a.owner_type='user' AND a.owner_id=$1 AND a.kind='available' ${cursor ? 'AND e.id < $2' : ''}
       ORDER BY e.id DESC LIMIT 50`, cursor ? [u.id, cursor] : [u.id]);
    return { items: rows, next_cursor: rows.length === 50 ? rows[49].id : null };
  });

  app.get('/payments/packages', async () => ({
    items: (await q('SELECT id, name, price_usd, credits, bonus FROM credit_packages WHERE active ORDER BY sort, price_usd')).map((p) => ({ ...p, price_usd: Number(p.price_usd) })),
  }));
  app.get('/payments/currencies', async () => ({ items: await listCurrencies(), mode: np.mode() }));

  app.post('/payments/orders', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    if (!u.email_verified_at) throw forbidden('EMAIL_NOT_VERIFIED', 'Please verify your email first.');
    const b = z.object({ package_id: z.string().uuid(), pay_currency: z.string().max(20).optional(), mode: z.enum(['invoice', 'direct']).optional() }).parse(req.body);
    return orderView(await createOrder(u.id, b, idemKey(req)));
  });
  app.get('/payments/orders', async (req) => {
    const u = requireUser(req);
    return { items: (await q('SELECT * FROM payment_orders WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [u.id])).map(orderView) };
  });
  app.get('/payments/orders/:id', async (req) => {
    const u = requireUser(req);
    const o = await one('SELECT * FROM payment_orders WHERE id=$1 AND user_id=$2', [(req.params as any).id, u.id]);
    if (!o) throw notFound();
    return orderView(o);
  });

  /** NOWPayments IPN. No session; signature is mandatory. Respond fast. */
  app.post('/webhooks/nowpayments', { config: { rateLimit: { max: 600, timeWindow: '1 minute' } } }, async (req, reply) => {
    const r = await handleIpn(req.rawBody ?? '', req.headers['x-nowpayments-sig'] as string | undefined);
    return reply.code(r.status).send(r.status === 200 ? { ok: true } : { error: { code: r.status === 401 ? 'BAD_SIGNATURE' : 'NOT_PROCESSED' } });
  });

  /**
   * MOCK MODE ONLY: simulates the customer paying on the hosted invoice. Builds a NOWPayments-shaped IPN,
   * signs it with the IPN secret and feeds it through the exact same verification + state machine path.
   */
  app.post('/payments/mock/:id/simulate', async (req) => {
    if (config.NOWPAYMENTS_MODE !== 'mock' || isProd) throw forbidden();
    const u = requireUser(req);
    const b = z.object({ status: z.enum(['waiting', 'confirming', 'finished', 'partially_paid', 'expired', 'failed', 'refunded']), pay_currency: z.string().default('usdttrc20'), paid_ratio: z.number().min(0).max(3).optional() }).parse(req.body);
    const o = await one('SELECT * FROM payment_orders WHERE id=$1 AND user_id=$2', [(req.params as any).id, u.id]);
    if (!o) throw notFound();
    const payment_id = o.np_payment_id ?? String(Date.now());
    const pay_amount = o.pay_amount ? Number(o.pay_amount) : Number((Number(o.price_amount) * 1.003).toFixed(6));
    const ratio = b.paid_ratio ?? (b.status === 'partially_paid' ? 0.5 : ['finished', 'confirming', 'refunded'].includes(b.status) ? 1 : 0);
    const payload = {
      payment_id: Number(payment_id), invoice_id: o.np_invoice_id, payment_status: b.status, pay_address: o.pay_address ?? 'TMockAddress000000000000000000000',
      price_amount: Number(o.price_amount), price_currency: 'usd', pay_amount, actually_paid: Number((pay_amount * ratio).toFixed(6)),
      pay_currency: o.pay_currency ?? b.pay_currency, order_id: o.id, order_description: 'mock', outcome_amount: Number((pay_amount * ratio * 0.995).toFixed(6)), outcome_currency: 'usdttrc20',
      updated_at: Date.now(),
    };
    await mockRemember(payload);
    const raw = JSON.stringify(payload);
    return handleIpn(raw, signIpn(payload), 'mock');
  });
}
