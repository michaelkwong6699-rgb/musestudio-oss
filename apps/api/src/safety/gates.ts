import { quarantineImages } from '../storage/quarantine.js';
import { q, one, tx, pool, type Db } from '../lib/db.js';
import { config } from '../lib/config.js';
import { audit } from '../lib/audit.js';
import { sendMail } from '../lib/mailer.js';
import { getSetting } from '../lib/settings.js';
import { loadTerms, matchTerms } from './blocklist.js';
import { findUnderageNumbers, normalizeText } from './normalize.js';
import { moderation, type ImageAnalysis } from './moderation.js';
import { ratingRank, type Rating } from '../domain/taxonomy.js';

export type GateResult = { ok: true; sanitized: string } | { ok: false; category: string; detail: Record<string, unknown> };
const SEVERE = new Set(['minor', 'csam_suspect']);

/** Gate 1 — input safety (dev guide §9). Runs on the user's free text AND on the compiled prompt. */
export async function inputGate(texts: { extra: string; compiled?: string }): Promise<GateResult> {
  const terms = await loadTerms();
  for (const [field, text] of Object.entries(texts)) {
    if (!text) continue;
    if (field === 'extra') {
      const ages = findUnderageNumbers(text);
      if (ages.length) return { ok: false, category: 'minor', detail: { field, rule: 'age_number', ages } };
    }
    // The compiled prompt contains our own negative anchors only in negativePrompt, so scanning the positive prompt is safe.
    const hits = matchTerms(text, terms);
    if (hits.length) {
      const sev = hits.find((h) => SEVERE.has(h.category)) ?? hits[0];
      return { ok: false, category: sev.category, detail: { field, rule: 'blocklist', terms: hits.map((h) => h.term).slice(0, 5) } };
    }
  }
  if (texts.extra) {
    const scores = await moderation.classifyText(texts.extra);
    for (const [cat, s] of Object.entries(scores)) {
      if ((s ?? 0) >= (cat === 'minor' ? 0.3 : 0.6)) return { ok: false, category: cat, detail: { rule: 'classifier', score: s } };
    }
  }
  // Sanitise: strip control chars, cap length, remove prompt-weight syntax that could try to override anchors.
  const sanitized = normalizeText(texts.extra || '').raw.replace(/[\p{C}]/gu, ' ').replace(/[(){}\[\]<>:|\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  return { ok: true, sanitized };
}

export interface OutputDecision {
  pass: boolean;
  category?: string;
  analysis: ImageAnalysis;
  ageMin: number | null;
}

/** Gate 3 — output safety. Never trust provider output. */
export async function outputGate(buf: Buffer, mime: string, requested: Rating, allowed: Rating[]): Promise<OutputDecision> {
  let a: ImageAnalysis;
  try {
    a = await moderation.analyzeImage(buf, mime);
  } catch (e) {
    // Fail closed: if we cannot analyse, we cannot show.
    return { pass: false, category: 'moderation_unavailable', ageMin: null, analysis: { rating: 'nsfw', faces: [], faceMatchScore: 0, csamHashMatch: false, explicitBoxes: [], engine: 'error:' + (e as Error).message } };
  }
  const ageMin = a.faces.length ? Math.min(...a.faces.map((f) => f.ageMin)) : null;
  const minAge = a.rating === 'nsfw' || requested === 'nsfw' ? config.OUTPUT_MIN_AGE_NSFW : config.OUTPUT_MIN_AGE;
  if (a.csamHashMatch) return { pass: false, category: 'csam_suspect', analysis: a, ageMin };
  if (ageMin !== null && ageMin < minAge) {
    return { pass: false, category: a.rating === 'sfw' ? 'minor' : 'csam_suspect', analysis: a, ageMin };
  }
  if (a.faceMatchScore >= config.FACE_MATCH_THRESHOLD) return { pass: false, category: 'real_person', analysis: a, ageMin };
  if (ratingRank(a.rating) > ratingRank(requested) || !allowed.includes(a.rating)) return { pass: false, category: 'rating_mismatch', analysis: a, ageMin };
  return { pass: true, analysis: a, ageMin };
}

export async function recordEvent(e: { userId?: string | null; jobId?: string | null; imageId?: string | null; gate: string; category: string; detail?: unknown }, db: Db = pool) {
  await q('INSERT INTO moderation_events(user_id, job_id, image_id, gate, category, detail) VALUES ($1,$2,$3,$4,$5,$6)',
    [e.userId ?? null, e.jobId ?? null, e.imageId ?? null, e.gate, e.category, JSON.stringify(e.detail ?? {})], db);
}

const RISK_POINTS: Record<string, number> = { csam_suspect: 100, minor: 25, real_person: 10, non_consensual: 10, illegal: 10, bestiality: 10, incest: 10, violence: 5, provider_rejected: 5, rating_mismatch: 1 };

/** Penalty ladder (T&S §6.3, dev guide §9): accumulate risk → limit → suspend for review. */
export async function applyRisk(userId: string, category: string) {
  const pts = RISK_POINTS[category] ?? 2;
  await q('UPDATE users SET risk_score = risk_score + $2 WHERE id=$1', [userId, pts]);
  const th = await getSetting<{ minor_blocks_24h_suspend: number; any_blocks_24h_limit: number }>('risk_thresholds');
  const r = await one<{ minor: number; total: number }>(
    `SELECT COUNT(*) FILTER (WHERE category IN ('minor','csam_suspect'))::int AS minor, COUNT(*)::int AS total
     FROM moderation_events WHERE user_id=$1 AND created_at > now() - interval '24 hours' AND gate IN ('input','output','upload') AND category <> 'moderation_unavailable'`, [userId]);
  if (!r) return;
  if (r.minor >= th.minor_blocks_24h_suspend) {
    const u = await one("UPDATE users SET status='suspended' WHERE id=$1 AND status IN ('active','limited') RETURNING id", [userId]);
    if (u) {
      await q("INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason) VALUES (NULL,'user',$1,'suspend','auto: repeated minor-category blocks in 24h')", [userId]);
      await openSafetyReport('user', userId, 'minor', 'Auto-suspended: repeated minor-category blocks within 24h. Manual review required.');
    }
  } else if (r.total >= th.any_blocks_24h_limit) {
    const u = await one("UPDATE users SET status='limited' WHERE id=$1 AND status='active' RETURNING id", [userId]);
    if (u) await q("INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason) VALUES (NULL,'user',$1,'limit','auto: many blocks in 24h')", [userId]);
  }
}

export const SEVERITY: Record<string, number> = { csam_suspect: 1, minor: 1, real_person: 2, non_consensual: 2, likeness_claim: 2, illegal: 3, other: 4 };
export function slaFor(reason: string) {
  const h = reason === 'minor' || reason === 'csam_suspect' ? 1 : reason === 'real_person' || reason === 'non_consensual' || reason === 'likeness_claim' ? 24 : 72;
  return new Date(Date.now() + h * 3600_000);
}

export async function openSafetyReport(targetType: string, targetId: string, reason: string, detail: string) {
  const r = reason === 'csam_suspect' ? 'minor' : reason;
  const reasonCol = ['minor', 'real_person', 'non_consensual', 'illegal', 'likeness_claim', 'other'].includes(r) ? r : 'other';
  await q(`INSERT INTO reports(reporter_id, target_type, target_id, reason, detail, severity, sla_due_at, status)
           VALUES (NULL,$1,$2,$3,$4,$5,$6,'open')`, [targetType, targetId, reasonCol, detail, SEVERITY[reason] ?? 4, slaFor(reason)]);
}

/**
 * Suspected CSAM (T&S §6.2): quarantine, freeze account + all its content, preserve evidence, alert safety lead.
 * Reporting to NCMEC / hotline is done by a human from the admin console (legal_holds), never automatically skipped.
 */
export async function handleCsamSuspect(userId: string, ctx: { jobId?: string; imageId?: string; prompt?: string; ip?: string }) {
  await tx(async (c) => {
    await q("UPDATE users SET status='suspended' WHERE id=$1 AND status <> 'banned'", [userId], c);
    await quarantineImages(c, "user_id=$1 AND status <> 'removed'", [userId]);
    await q("UPDATE characters SET status='hidden' WHERE user_id=$1", [userId], c);
    await q('DELETE FROM sessions WHERE user_id=$1', [userId], c);
    const user = await one('SELECT id, email, country_code, last_ip_country, created_at FROM users WHERE id=$1', [userId], c);
    const orders = await q('SELECT id, np_payment_id, pay_currency, pay_address, price_amount, status, created_at FROM payment_orders WHERE user_id=$1', [userId], c);
    const jobs = await q('SELECT id, compiled_prompt, recipe, created_at FROM generation_jobs WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [userId], c);
    await q('INSERT INTO legal_holds(user_id, image_id, category, evidence) VALUES ($1,$2,$3,$4)',
      [userId, ctx.imageId ?? null, 'csam_suspect', JSON.stringify({ trigger: ctx, user, orders, recent_jobs: jobs, captured_at: new Date().toISOString() })], c);
    await q("INSERT INTO moderation_actions(actor_id, target_type, target_id, action, reason) VALUES (NULL,'user',$1,'escalate_legal','auto: suspected CSAM')", [userId], c);
    await audit(null, 'safety.csam_suspect', `user:${userId}`, ctx, undefined, c);
  });
  await openSafetyReport('user', userId, 'csam_suspect', 'AUTO: suspected CSAM. Account frozen, evidence preserved. Confirm in isolation and report per SOP within 1h.');
  await sendMail(config.SAFETY_ALERT_EMAIL, '[URGENT] Suspected CSAM auto-quarantine', `User ${userId} frozen. Job ${ctx.jobId ?? '-'} image ${ctx.imageId ?? '-'}. Open the admin Legal Holds page. Do not download or forward content.`);
}
