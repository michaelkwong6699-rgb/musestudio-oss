import { one, q } from '../lib/db.js';
import { config } from '../lib/config.js';
import { hmacHex, safeEqualHex } from '../lib/crypto.js';
import { ApiError, badRequest } from '../lib/errors.js';
import { audit } from '../lib/audit.js';

/**
 * Third-party age verification hook (T&S §2). We never receive or store documents, selfies or DOB:
 * only result + method + level + vendor reference.
 *
 * Generic vendor contract (adapt to Yoti / Persona / Veriff / etc. via a thin bridge):
 *   POST {AGE_VERIFICATION_API_URL}/sessions {reference, level, method, callback_url, return_url}  → {session_id, redirect_url}
 *   Webhook → POST /api/v1/webhooks/age-verification/generic, header x-signature = hex HMAC-SHA256(secret, raw body)
 *     body {reference, session_id, result: "passed"|"failed", method, level}
 */
export async function startVerification(userId: string, level: 'L2' | 'L3') {
  const method = level === 'L3' ? 'id_doc_liveness' : 'age_estimation';
  const row = await one<{ id: string }>("INSERT INTO age_verifications(user_id, vendor, method, level, result) VALUES ($1,$2,$3,$4,'pending') RETURNING id",
    [userId, config.AGE_VERIFICATION_VENDOR, method, level]);
  const ret = `${config.PUBLIC_BASE_URL}/account?av=returned`;
  if (config.AGE_VERIFICATION_VENDOR === 'mock') {
    await q('UPDATE age_verifications SET vendor_ref=$2 WHERE id=$1', [row!.id, `mock_${row!.id}`]);
    return { id: row!.id, redirect_url: `${config.PUBLIC_BASE_URL}/verify-age/mock/${row!.id}` };
  }
  const res = await fetch(`${config.AGE_VERIFICATION_API_URL!.replace(/\/$/, '')}/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${config.AGE_VERIFICATION_API_KEY}` },
    body: JSON.stringify({ reference: row!.id, level, method, callback_url: `${config.API_PUBLIC_URL}/webhooks/age-verification/generic`, return_url: ret }),
    signal: AbortSignal.timeout(15_000),
  }).catch((e) => { console.warn('[age-verification]', (e as Error).message); return null; });
  if (!res?.ok) throw new ApiError(502, 'AV_VENDOR_ERROR', 'Age verification provider unavailable');
  const b: any = await res.json();
  await q('UPDATE age_verifications SET vendor_ref=$2 WHERE id=$1', [row!.id, String(b.session_id)]);
  return { id: row!.id, redirect_url: b.redirect_url };
}

export const signAvWebhook = (raw: string) => hmacHex('sha256', config.AGE_VERIFICATION_WEBHOOK_SECRET, raw);

export async function handleAvWebhook(vendor: string, raw: string, signature: string | undefined) {
  if (!signature || !safeEqualHex(signAvWebhook(raw), signature.toLowerCase())) throw new ApiError(401, 'BAD_SIGNATURE');
  const b = JSON.parse(raw);
  if (!['passed', 'failed'].includes(b.result)) throw badRequest('BAD_RESULT');
  const row = await one("SELECT * FROM age_verifications WHERE id=$1 AND vendor=$2", [b.reference, vendor]);
  if (!row) throw badRequest('UNKNOWN_REFERENCE');
  if (row.result !== 'pending') return { ok: true, idempotent: true };
  const passed = b.result === 'passed';
  await q(`UPDATE age_verifications SET result=$2, verified_at=CASE WHEN $2='passed' THEN now() END,
           expires_at=CASE WHEN $2='passed' THEN now() + ($3 || ' days')::interval END, method=COALESCE($4, method) WHERE id=$1`,
    [row.id, b.result, String(config.AGE_VERIFICATION_VALID_DAYS), ['age_estimation', 'id_doc_liveness', 'credit_check', 'other'].includes(b.method) ? b.method : null]);
  await audit(null, 'age_verification.' + b.result, `user:${row.user_id}`, { level: row.level, vendor });
  if (!passed) {
    // A failed verification also turns NSFW off.
    await q('UPDATE users SET nsfw_enabled=false WHERE id=$1', [row.user_id]);
  }
  return { ok: true };
}
