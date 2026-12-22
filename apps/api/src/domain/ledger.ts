import type pg from 'pg';
import { one, q } from '../lib/db.js';
import { ApiError } from '../lib/errors.js';
import { config } from '../lib/config.js';

type C = pg.PoolClient;
export type SysKind = 'issuance' | 'revenue' | 'promo' | 'expired' | 'adjustment';

async function sysAccount(c: C, kind: SysKind) {
  const r = await one<{ id: string }>("SELECT id FROM credit_accounts WHERE owner_type='system' AND kind=$1", [kind], c);
  if (r) return r.id;
  return (await one<{ id: string }>("INSERT INTO credit_accounts(owner_type, kind) VALUES ('system',$1) ON CONFLICT DO NOTHING RETURNING id", [kind], c))?.id
    ?? (await one<{ id: string }>("SELECT id FROM credit_accounts WHERE owner_type='system' AND kind=$1", [kind], c))!.id;
}
export async function userAccount(c: C, userId: string, kind: 'available' | 'held') {
  await q("INSERT INTO credit_accounts(owner_type, owner_id, kind) VALUES ('user',$1,$2) ON CONFLICT DO NOTHING", [userId, kind], c);
  return (await one<{ id: string }>("SELECT id FROM credit_accounts WHERE owner_type='user' AND owner_id=$1 AND kind=$2", [userId, kind], c))!.id;
}

/** Post a balanced transaction. Returns txn id, or null if (ref_type, ref_id, type) already exists (idempotent). */
export async function post(c: C, t: { type: string; refType: string; refId: string; memo?: string; createdBy?: string | null },
  entries: { account: string; amount: number }[]): Promise<string | null> {
  const nonzero = entries.filter((e) => e.amount !== 0);
  if (nonzero.reduce((s, e) => s + e.amount, 0) !== 0) throw new Error('unbalanced transaction');
  const ins = await one<{ id: string }>(
    'INSERT INTO credit_transactions(type, ref_type, ref_id, memo, created_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (ref_type, ref_id, type) DO NOTHING RETURNING id',
    [t.type, t.refType, t.refId, t.memo ?? null, t.createdBy ?? null], c);
  if (!ins) return null;
  // stable lock order prevents deadlocks
  for (const e of [...nonzero].sort((a, b) => a.account.localeCompare(b.account))) {
    try {
      await q('UPDATE credit_accounts SET balance = balance + $2, updated_at=now() WHERE id=$1', [e.account, e.amount], c);
    } catch (err: any) {
      if (err.code === '23514') throw new ApiError(402, 'INSUFFICIENT_CREDITS', 'Not enough credits');
      throw err;
    }
    await q('INSERT INTO credit_entries(txn_id, account_id, amount) VALUES ($1,$2,$3)', [ins.id, e.account, e.amount], c);
  }
  return ins.id;
}

export async function balances(userId: string, db?: any) {
  const rows = await q<{ kind: string; balance: number }>("SELECT kind, balance FROM credit_accounts WHERE owner_type='user' AND owner_id=$1", [userId], db);
  const m = Object.fromEntries(rows.map((r) => [r.kind, r.balance]));
  // Expired bonus lots count until the nightly job removes them; otherwise their credits would pass as paid ones.
  const promo = await one<{ s: number }>("SELECT COALESCE(SUM(remaining),0)::bigint AS s FROM credit_lots WHERE user_id=$1 AND source_kind='promo' AND remaining>0", [userId], db);
  return { available: m.available ?? 0, held: m.held ?? 0, promo_available: Math.min(promo?.s ?? 0, m.available ?? 0) };
}

const expiryDate = () => { const d = new Date(); d.setMonth(d.getMonth() + config.CREDIT_EXPIRY_MONTHS); return d; };

export async function topup(c: C, userId: string, credits: number, orderId: string, memo: string) {
  const txn = await post(c, { type: 'topup', refType: 'payment_order', refId: orderId, memo },
    [{ account: await sysAccount(c, 'issuance'), amount: -credits }, { account: await userAccount(c, userId, 'available'), amount: credits }]);
  if (txn) await q("INSERT INTO credit_lots(user_id, source_txn, source_kind, amount, remaining, expires_at) VALUES ($1,$2,'paid',$3,$3,$4)", [userId, txn, credits, expiryDate()], c);
  return txn;
}

export async function grantPromo(c: C, userId: string, credits: number, ref: string, memo: string) {
  if (credits <= 0) return null;
  const txn = await post(c, { type: 'promo', refType: 'promo', refId: ref, memo },
    [{ account: await sysAccount(c, 'promo'), amount: -credits }, { account: await userAccount(c, userId, 'available'), amount: credits }]);
  if (txn) await q("INSERT INTO credit_lots(user_id, source_txn, source_kind, amount, remaining, expires_at) VALUES ($1,$2,'promo',$3,$3,$4)", [userId, txn, credits, expiryDate()], c);
  return txn;
}

/** Lock the balance before reading it, so a hold or refund at the same moment cannot make it stale. */
async function lockAvailable(c: C, userId: string) {
  const id = await userAccount(c, userId, 'available');
  await q('SELECT id FROM credit_accounts WHERE id=$1 FOR UPDATE', [id], c);
  return id;
}

/** Hold credits for a job. Promo credits may only pay for SFW jobs (PRD CRD-6). */
export async function hold(c: C, userId: string, amount: number, jobId: string, rating: string) {
  const avail = await lockAvailable(c, userId);
  if (rating !== 'sfw') {
    const b = await balances(userId, c);
    if (b.available - b.promo_available < amount) throw new ApiError(402, 'INSUFFICIENT_CREDITS', 'Not enough paid credits (bonus credits are SFW-only)');
  }
  return post(c, { type: 'hold', refType: 'generation_job', refId: jobId },
    [{ account: avail, amount: -amount }, { account: await userAccount(c, userId, 'held'), amount }]);
}

/** Settle a held job: charge `charged`, refund the rest of `held`. */
export async function settle(c: C, userId: string, jobId: string, held: number, charged: number, rating: string) {
  const refund = held - charged;
  const txn = await post(c, { type: 'settle', refType: 'generation_job', refId: jobId, memo: `charged ${charged}, refunded ${refund}` }, [
    { account: await userAccount(c, userId, 'held'), amount: -held },
    { account: await sysAccount(c, 'revenue'), amount: charged },
    { account: await userAccount(c, userId, 'available'), amount: refund },
  ]);
  if (txn && charged > 0) await consumeLots(c, userId, charged, rating === 'sfw');
  return txn;
}

async function consumeLots(c: C, userId: string, amount: number, allowPromo: boolean) {
  const lots = await q<{ id: string; remaining: number }>(
    `SELECT id, remaining FROM credit_lots WHERE user_id=$1 AND remaining>0 ${allowPromo ? '' : "AND source_kind<>'promo'"}
     ORDER BY (source_kind='promo') DESC, expires_at NULLS LAST, created_at FOR UPDATE`, [userId], c);
  let left = amount;
  for (const l of lots) {
    if (left <= 0) break;
    const take = Math.min(l.remaining, left);
    await q('UPDATE credit_lots SET remaining = remaining - $2 WHERE id=$1', [l.id, take], c);
    left -= take;
  }
}

export async function adjust(c: C, userId: string, amount: number, adjustmentId: string, by: string, reason: string) {
  const txn = await post(c, { type: 'adjust', refType: 'credit_adjustment', refId: adjustmentId, memo: reason, createdBy: by },
    [{ account: await sysAccount(c, 'adjustment'), amount: -amount }, { account: await userAccount(c, userId, 'available'), amount }]);
  if (txn && amount > 0) await q("INSERT INTO credit_lots(user_id, source_txn, source_kind, amount, remaining, expires_at) VALUES ($1,$2,'adjust',$3,$3,$4)", [userId, txn, amount, expiryDate()], c);
  if (txn && amount < 0) await consumeLots(c, userId, -amount, true);
  return txn;
}

/** Refunded payment: claw back up to what is still available; returns shortfall (account → limited if > 0). */
export async function clawback(c: C, userId: string, orderId: string, credits: number) {
  await lockAvailable(c, userId);
  const b = await balances(userId, c);
  const take = Math.min(b.available, credits);
  if (take > 0) {
    await post(c, { type: 'refund_clawback', refType: 'payment_order', refId: orderId, memo: 'payment refunded' },
      [{ account: await userAccount(c, userId, 'available'), amount: -take }, { account: await sysAccount(c, 'issuance'), amount: take }]);
    await consumeLots(c, userId, take, true);
  }
  return credits - take;
}

/** Expire lots past expires_at (FIFO bookkeeping). */
export async function expireLots(c: C) {
  const lots = await q<{ id: string; user_id: string; remaining: number }>('SELECT id, user_id, remaining FROM credit_lots WHERE remaining>0 AND expires_at < now() FOR UPDATE SKIP LOCKED', [], c);
  for (const l of lots) {
    await lockAvailable(c, l.user_id);
    const b = await balances(l.user_id, c);
    const amt = Math.min(l.remaining, b.available);
    if (amt > 0) {
      await post(c, { type: 'expire', refType: 'credit_lot', refId: l.id },
        [{ account: await userAccount(c, l.user_id, 'available'), amount: -amt }, { account: await sysAccount(c, 'expired'), amount: amt }]);
    }
    await q('UPDATE credit_lots SET remaining=0 WHERE id=$1', [l.id], c);
  }
  return lots.length;
}

/** Nightly reconciliation: cached balances must equal SUM(entries). */
export async function reconcile() {
  return q<{ id: string; balance: number; computed: number }>(
    `SELECT a.id, a.balance, COALESCE(SUM(e.amount),0)::bigint AS computed FROM credit_accounts a
     LEFT JOIN credit_entries e ON e.account_id=a.id GROUP BY a.id HAVING a.balance <> COALESCE(SUM(e.amount),0)`);
}
