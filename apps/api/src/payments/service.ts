import { one, q, tx } from '../lib/db.js';
import { config } from '../lib/config.js';
import { ApiError, badRequest, notFound } from '../lib/errors.js';
import { audit } from '../lib/audit.js';
import { sendMail } from '../lib/mailer.js';
import { np, verifyIpn } from './nowpayments.js';
import { topup, clawback } from '../domain/ledger.js';
import { redis } from '../lib/redis.js';

const LOCAL_FROM_NP: Record<string, string> = {
  waiting: 'pending', confirming: 'pending', confirmed: 'pending', sending: 'pending',
  partially_paid: 'partial', finished: 'paid', failed: 'failed', expired: 'expired', refunded: 'refunded',
};
const RANK: Record<string, number> = { created: 0, pending: 1, partial: 2, paid: 3, failed: 3, expired: 3, refunded: 4 };
const CREDITED = new Set(['paid', 'review', 'refunded']);

export async function listCurrencies() {
  const coins = new Set(await np.merchantCoins().catch(() => [] as string[]));
  const rows = await q('SELECT code, label, network, address_hint, featured FROM pay_currencies WHERE enabled ORDER BY sort, code');
  return rows.filter((r) => coins.has(r.code));
}

export async function createOrder(userId: string, body: { package_id: string; pay_currency?: string; mode?: 'invoice' | 'direct' }, idemKey: string | null) {
  if (idemKey) {
    const prev = await one('SELECT * FROM payment_orders WHERE user_id=$1 AND idempotency_key=$2', [userId, idemKey]);
    // still being created by a request that came in a moment ago: it has no payment page yet
    if (prev) return prev.status === 'created' ? waitForOrder(userId, idemKey) : prev;
  }
  const pkg = await one('SELECT * FROM credit_packages WHERE id=$1 AND active', [body.package_id]);
  if (!pkg) throw notFound('Package not found');
  const mode = body.mode ?? 'invoice';
  const currencies = await listCurrencies();
  if (body.pay_currency && !currencies.find((c) => c.code === body.pay_currency)) throw badRequest('CURRENCY_UNAVAILABLE');
  if (mode === 'direct' && !body.pay_currency) throw badRequest('CURRENCY_REQUIRED');
  // AML: daily top-up limit (T&S §7, dev guide §7.5)
  const today = await one<{ s: string }>("SELECT COALESCE(SUM(price_amount),0) s FROM payment_orders WHERE user_id=$1 AND status IN ('pending','paid','partial','created') AND created_at > now() - interval '24 hours'", [userId]);
  if (Number(today?.s ?? 0) + Number(pkg.price_usd) > config.PAYMENT_DAILY_LIMIT_USD) {
    throw new ApiError(429, 'DAILY_LIMIT', `Daily top-up limit of $${config.PAYMENT_DAILY_LIMIT_USD} reached. Contact support for higher limits.`);
  }
  if (body.pay_currency) {
    const min = await np.minAmount(body.pay_currency).catch(() => 0);
    if (min && Number(pkg.price_usd) < min) throw badRequest('BELOW_MINIMUM', `Minimum for this network is about $${min.toFixed(2)}`);
  }
  const order = await one(`INSERT INTO payment_orders(user_id, package_id, credits_planned, price_amount, pay_currency, mode, idempotency_key, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now() + interval '1 hour') ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING *`,
    [userId, pkg.id, Number(pkg.credits) + Number(pkg.bonus), pkg.price_usd, body.pay_currency ?? null, mode, idemKey]);
  // The same request arrived twice at once and the other one was first: wait for its payment page and return that order.
  if (!order) return waitForOrder(userId, idemKey!);
  const ipn = config.NOWPAYMENTS_IPN_CALLBACK_URL ?? `${config.API_PUBLIC_URL}/webhooks/nowpayments`;
  const desc = `${pkg.name} – ${Number(pkg.credits) + Number(pkg.bonus)} credits`;
  try {
    if (mode === 'invoice') {
      const inv = await np.createInvoice({
        price_amount: Number(pkg.price_usd), price_currency: 'usd', pay_currency: body.pay_currency, order_id: order.id, order_description: desc,
        ipn_callback_url: ipn, success_url: `${config.PUBLIC_BASE_URL}/credits/orders/${order.id}?r=success`, cancel_url: `${config.PUBLIC_BASE_URL}/credits/orders/${order.id}?r=cancel`,
      });
      return one("UPDATE payment_orders SET np_invoice_id=$2, invoice_url=$3, status='pending' WHERE id=$1 RETURNING *", [order.id, inv.id, inv.invoice_url]);
    }
    const p = await np.createPayment({ price_amount: Number(pkg.price_usd), price_currency: 'usd', pay_currency: body.pay_currency!, order_id: order.id, order_description: desc, ipn_callback_url: ipn });
    return one(`UPDATE payment_orders SET np_payment_id=$2, pay_address=$3, pay_amount=$4, np_status=$5, status='pending', expires_at=COALESCE($6, expires_at) WHERE id=$1 RETURNING *`,
      [order.id, String(p.payment_id), p.pay_address, p.pay_amount, p.payment_status, p.expiration_estimate_date ?? null]);
  } catch (e) {
    await q("UPDATE payment_orders SET status='failed' WHERE id=$1", [order.id]);
    console.error('[payments] create failed', e);
    throw new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'Payment provider unavailable, please retry.');
  }
}

async function waitForOrder(userId: string, idemKey: string) {
  for (let i = 0; ; i++) {
    const o = await one('SELECT * FROM payment_orders WHERE user_id=$1 AND idempotency_key=$2', [userId, idemKey]);
    if (o?.status !== 'created' || i >= 50) return o;
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** IPN entrypoint (dev guide §7.3). Always log first, verify, then process idempotently. */
export async function handleIpn(rawBody: string, signature: string | undefined, source = 'ipn') {
  const { ok, payload: parsed } = verifyIpn(rawBody, signature);
  // Anyone can post here, so an unverified body is stored only in part.
  const payload = ok || rawBody.length <= 2000 ? parsed : { raw: rawBody.slice(0, 2000) };
  const ev = await one<{ id: number }>('INSERT INTO payment_events(order_id, source, payload, signature_ok, np_status, np_payment_id) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [isUuid(payload?.order_id) ? payload.order_id : null, source, JSON.stringify(payload), ok, payload?.payment_status ?? null, payload?.payment_id ? String(payload.payment_id) : null]);
  if (!ok) {
    console.warn('[ipn] signature verification FAILED', ev?.id);
    // At most one mail per 10 minutes; otherwise forged requests could flood the safety inbox.
    if ((await redis.set('alert:ipn-signature', '1', 'EX', 600, 'NX')) === 'OK') {
      await sendMail(config.SAFETY_ALERT_EMAIL, '[ALERT] NOWPayments IPN signature failure', `payment_events.id=${ev?.id}`);
    }
    return { status: 401 as const };
  }
  try {
    const note = await applyNpState(payload, source);
    await q('UPDATE payment_events SET processed=true, process_note=$2 WHERE id=$1', [ev!.id, note]);
    return { status: 200 as const, note };
  } catch (e) {
    // Not a 200: NOWPayments must send this notice again, or a paid order would never be credited.
    const note = `error: ${(e as Error).message}`;
    console.error('[ipn] processing failed', ev!.id, note);
    await q('UPDATE payment_events SET process_note=$2 WHERE id=$1', [ev!.id, note]);
    return { status: 500 as const, note };
  }
}

const isUuid = (s: unknown) => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

export async function applyNpState(p: any, source: string): Promise<string> {
  if (!isUuid(p.order_id)) return 'ignored: unknown order_id';
  const npStatus = String(p.payment_status ?? '');
  const target = LOCAL_FROM_NP[npStatus];
  if (!target) return `ignored: status ${npStatus}`;

  // Defence in depth: on the money-moving states, re-fetch the payment from NOWPayments before crediting.
  let remote = p;
  if ((npStatus === 'finished' || npStatus === 'partially_paid') && source !== 'poll') {
    remote = await np.getPayment(String(p.payment_id));
    if (String(remote.payment_status) !== npStatus) return `mismatch: ipn=${npStatus} remote=${remote.payment_status}`;
  }

  return tx(async (c) => {
    const o = await one('SELECT * FROM payment_orders WHERE id=$1 FOR UPDATE', [p.order_id], c);
    if (!o) return 'ignored: order not found';
    // An invoice may see several payment attempts. Once one is credited, another only matters if it brought money too.
    const money = target === 'paid' || target === 'partial';
    const credited = CREDITED.has(o.status);
    if (credited && o.np_payment_id && p.payment_id && String(o.np_payment_id) !== String(p.payment_id)) {
      if (money) {
        await audit(null, 'payments.extra_payment', `order:${o.id}`, { payment: String(p.payment_id), np_status: npStatus, actually_paid: remote.actually_paid }, undefined, c);
        void sendMail(config.SAFETY_ALERT_EMAIL, '[ALERT] Order paid again', `Order ${o.id} is already ${o.status}; payment ${p.payment_id} also arrived (${npStatus}). Refund it or credit it by hand.`);
      }
      return 'ignored: other payment on settled order';
    }
    if (o.pay_currency && remote.pay_currency && String(remote.pay_currency).toLowerCase() !== o.pay_currency) return 'rejected: pay_currency mismatch';
    if (remote.price_amount && Math.abs(Number(remote.price_amount) - Number(o.price_amount)) > 0.009) return 'rejected: price mismatch';
    if (remote.order_id && remote.order_id !== o.id) return 'rejected: order mismatch';

    const fields = {
      np_payment_id: p.payment_id ? String(p.payment_id) : o.np_payment_id,
      np_status: npStatus,
      pay_currency: o.pay_currency ?? (remote.pay_currency ? String(remote.pay_currency).toLowerCase() : null),
      pay_amount: remote.pay_amount ?? o.pay_amount,
      actually_paid: remote.actually_paid ?? o.actually_paid,
      pay_address: remote.pay_address ?? o.pay_address,
    };
    await q('UPDATE payment_orders SET np_payment_id=$2, np_status=$3, pay_currency=$4, pay_amount=$5, actually_paid=$6, pay_address=$7 WHERE id=$1',
      [o.id, fields.np_payment_id, fields.np_status, fields.pay_currency, fields.pay_amount, fields.actually_paid, fields.pay_address], c);

    // State only moves forward. A credited order can only be refunded; an expired or failed one still accepts money.
    const forward = credited ? target === 'refunded' && o.status !== 'refunded'
      : o.status === 'expired' || o.status === 'failed' ? money || target === 'refunded'
      : RANK[target] > RANK[o.status];
    if (!forward) return `noop: ${o.status} → ${target}`;

    const ratio = Number(fields.pay_amount) > 0 ? Number(fields.actually_paid ?? 0) / Number(fields.pay_amount) : 1;
    if (target === 'paid') {
      let credits = o.credits_planned;
      let status = 'paid';
      if (ratio > 1.01) { credits = Math.floor(o.credits_planned * Math.min(ratio, 1.5)); if (ratio > 1.5) status = 'review'; }
      const toGrant = credits - o.credits_granted;
      let txn = o.credited_txn_id;
      if (toGrant > 0) txn = await topup(c, o.user_id, toGrant, o.id, `Top-up ${o.price_amount} USD (${fields.pay_currency})`);
      await q("UPDATE payment_orders SET status=$2, credits_granted=credits_granted+$3, credited_txn_id=COALESCE($4, credited_txn_id), paid_at=now() WHERE id=$1",
        [o.id, status, Math.max(0, toGrant), txn], c);
      notifyUser(o.user_id, `Your top-up is complete: +${Math.max(0, toGrant)} credits.`);
      return `paid: +${toGrant}`;
    }
    if (target === 'partial') {
      if (config.PAYMENT_PARTIAL_POLICY === 'prorata') {
        const credits = Math.floor(o.credits_planned * Math.min(ratio, 1));
        const toGrant = credits - o.credits_granted;
        if (toGrant > 0) await topup(c, o.user_id, toGrant, `${o.id}:partial`, `Partial payment ${Math.round(ratio * 100)}%`);
        await q("UPDATE payment_orders SET status='partial', credits_granted=credits_granted+$2 WHERE id=$1", [o.id, Math.max(0, toGrant)], c);
        return `partial: +${toGrant}`;
      }
      await q("UPDATE payment_orders SET status='partial' WHERE id=$1", [o.id], c);
      return 'partial: waiting for top-up';
    }
    if (target === 'refunded') {
      const short = o.credits_granted > 0 ? await clawback(c, o.user_id, o.id, o.credits_granted) : 0;
      await q("UPDATE payment_orders SET status='refunded' WHERE id=$1", [o.id], c);
      if (short > 0) {
        await q("UPDATE users SET status='limited' WHERE id=$1 AND status='active'", [o.user_id], c);
        await audit(null, 'payments.refund_shortfall', `user:${o.user_id}`, { order: o.id, shortfall: short }, undefined, c);
      }
      return `refunded: shortfall ${short}`;
    }
    await q('UPDATE payment_orders SET status=$2 WHERE id=$1', [o.id, target], c);
    return `status: ${target}`;
  });
}

async function notifyUser(userId: string, text: string) {
  const u = await one('SELECT email FROM users WHERE id=$1', [userId]);
  if (u) sendMail(u.email, 'MuseStudio credits', text);
}

/** Compensation job: re-sync pending orders not updated for 30 min (dev guide §7.4). */
export async function syncStalePayments() {
  const rows = await q("SELECT id, np_payment_id FROM payment_orders WHERE status IN ('pending','partial') AND np_payment_id IS NOT NULL AND updated_at < now() - interval '30 minutes' LIMIT 100");
  let n = 0;
  for (const r of rows) {
    try {
      const remote = await np.getPayment(r.np_payment_id);
      await q('INSERT INTO payment_events(order_id, source, payload, signature_ok, np_status, np_payment_id) VALUES ($1,$2,$3,true,$4,$5)',
        [r.id, 'poll', JSON.stringify(remote), remote.payment_status, r.np_payment_id]);
      await applyNpState({ ...remote, order_id: r.id }, 'poll');
      n++;
    } catch (e) { console.warn('[payments.sync]', r.id, (e as Error).message); }
  }
  // expire created/pending invoices with no payment after 24h
  await q("UPDATE payment_orders SET status='expired' WHERE status IN ('created','pending') AND np_payment_id IS NULL AND created_at < now() - interval '24 hours'");
  return n;
}

export async function syncOne(orderId: string) {
  const o = await one('SELECT id, np_payment_id FROM payment_orders WHERE id=$1', [orderId]);
  if (!o?.np_payment_id) throw badRequest('NO_PAYMENT_ID', 'Order has no NOWPayments payment yet');
  const remote = await np.getPayment(o.np_payment_id).catch((e) => {
    console.warn('[payments.sync]', orderId, (e as Error).message);
    throw new ApiError(502, 'PAYMENT_PROVIDER_ERROR', 'NOWPayments did not return this payment. Try again later.');
  });
  await q('INSERT INTO payment_events(order_id, source, payload, signature_ok, np_status, np_payment_id) VALUES ($1,$2,$3,true,$4,$5)', [o.id, 'manual', JSON.stringify(remote), remote.payment_status, o.np_payment_id]);
  return { remote, note: await applyNpState({ ...remote, order_id: o.id }, 'poll') };
}
