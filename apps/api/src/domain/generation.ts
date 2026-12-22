import { ZodError } from 'zod';
import { one, q, tx } from '../lib/db.js';
import { ApiError, badRequest, contentPolicy, forbidden, notFound } from '../lib/errors.js';
import { RecipeSchema, compileRecipe, type Recipe } from './recipe.js';
import { estimateCredits } from './pricing.js';
import { ratingRank, RESOLUTIONS, type Rating } from './taxonomy.js';
import { inputGate, recordEvent, applyRisk } from '../safety/gates.js';
import { route } from '../providers/router.js';
import { hold } from './ledger.js';
import { enqueueGeneration } from '../lib/queue.js';
import type { Access } from './policy.js';

export interface Actor { id: string; status: string; email_verified_at: string | null }

/** Shared by /studio/estimate and /generations: validate + policy + compile + route + price. */
export async function prepare(user: Actor, access: Access, body: any) {
  let recipe: Recipe;
  body ??= {};
  try {
    let raw = body.recipe;
    if (body.character_id) {
      const ch = await one<{ recipe: Recipe }>("SELECT recipe FROM characters WHERE id=$1 AND user_id=$2 AND status='active'", [body.character_id, user.id]);
      if (!ch) throw notFound('Character not found');
      // Character locks identity + appearance; caller may change outfit/pose/scene/style/output.
      raw = { ...raw, identity: ch.recipe.identity, appearance: ch.recipe.appearance };
    }
    recipe = RecipeSchema.parse(raw);
  } catch (e) {
    if (e instanceof ZodError) throw badRequest('INVALID_RECIPE', 'Recipe is invalid', { issues: e.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message })) });
    throw e;
  }
  if (!access.allowed.includes(recipe.rating)) {
    throw forbidden('RATING_NOT_ALLOWED', 'This content rating is not available for your account or region.');
  }
  if (recipe.pose.upload_id) {
    const up = await one("SELECT id FROM uploads WHERE id=$1 AND user_id=$2 AND kind='pose_skeleton'", [recipe.pose.upload_id, user.id]);
    if (!up) throw badRequest('INVALID_UPLOAD', 'Pose reference not found');
  }
  const warnings: string[] = [];
  const gate = await inputGate({ extra: recipe.extra_text ?? '' });
  let compiled;
  try {
    compiled = await compileRecipe(recipe, gate.ok ? gate.sanitized : '');
  } catch (e) {
    if (String((e as Error).message).startsWith('UNKNOWN_ASSET')) throw badRequest('UNKNOWN_ASSET', (e as Error).message);
    throw e;
  }
  if (compiled.assetRatings.some((r) => ratingRank(r) > ratingRank(recipe.rating))) {
    throw badRequest('ASSET_RATING_MISMATCH', 'One of the selected items requires a higher content rating.');
  }
  const gate2 = gate.ok ? await inputGate({ extra: '', compiled: compiled.prompt }) : gate;
  const decision = await route({ ethnicity: recipe.identity.ethnicity, style: recipe.style, rating: recipe.rating, resolution: RESOLUTIONS[recipe.output.resolution], aspect: recipe.output.aspect });
  if (!decision.candidates.length) warnings.push('NO_PROVIDER_AVAILABLE');
  const markup = decision.candidates[0] ? Number(decision.candidates[0].markup) : 1;
  const price = await estimateCredits(recipe, { providerMarkup: markup });
  return { recipe, compiled, gate: gate2, decision, price, warnings };
}

export async function createGeneration(user: Actor, access: Access, body: any, idemKey: string | null, country: string) {
  body ??= {};
  if (!user.email_verified_at) throw forbidden('EMAIL_NOT_VERIFIED', 'Please verify your email first.');
  if (user.status !== 'active' && user.status !== 'limited') throw forbidden('ACCOUNT_RESTRICTED');
  if (idemKey) {
    const prev = await one('SELECT id, status FROM generation_jobs WHERE user_id=$1 AND idempotency_key=$2', [user.id, idemKey]);
    if (prev) return { job_id: prev.id, status: prev.status, idempotent: true };
  }
  if (user.status === 'limited') {
    const recent = await one<{ n: number }>("SELECT COUNT(*)::int n FROM generation_jobs WHERE user_id=$1 AND created_at > now() - interval '1 hour'", [user.id]);
    if ((recent?.n ?? 0) >= 5) throw new ApiError(429, 'RATE_LIMITED', 'Your account is temporarily rate-limited.');
  }
  const p = await prepare(user, access, body);
  if (!p.gate.ok) {
    const job = await one<{ id: string }>(
      `INSERT INTO generation_jobs(user_id, recipe, rating, status, credits_cost, credits_per_image, image_count, safety_report, idempotency_key, region_country)
       VALUES ($1,$2,$3,'blocked_input',0,0,$4,$5,$6,$7) RETURNING id`,
      [user.id, JSON.stringify(p.recipe), p.recipe.rating, p.recipe.output.count, JSON.stringify({ input: { category: p.gate.category, ...p.gate.detail } }), idemKey, country]);
    await recordEvent({ userId: user.id, jobId: job!.id, gate: 'input', category: p.gate.category, detail: p.gate.detail });
    await applyRisk(user.id, p.gate.category);
    throw contentPolicy();
  }
  if (!p.decision.candidates.length) throw new ApiError(503, 'NO_PROVIDER_AVAILABLE', 'No generation provider is available for this combination right now.');
  let jobId: string;
  try {
    jobId = await tx(async (c) => {
      const job = await one<{ id: string }>(
        `INSERT INTO generation_jobs(user_id, character_id, recipe, compiled_prompt, negative_prompt, rating, status, credits_cost, credits_per_image, image_count, safety_report, idempotency_key, region_country)
         VALUES ($1,$2,$3,$4,$5,$6,'queued',$7,$8,$9,$10,$11,$12) RETURNING id`,
        [user.id, body.character_id ?? null, JSON.stringify(p.recipe), p.compiled.prompt, p.compiled.negativePrompt, p.recipe.rating, p.price.total, p.price.perImage,
          p.recipe.output.count, JSON.stringify({ allowed: access.allowed, route_rule: p.decision.rule }), idemKey, country], c);
      const txn = await hold(c, user.id, p.price.total, job!.id, p.recipe.rating);
      await q('UPDATE generation_jobs SET hold_txn_id=$2 WHERE id=$1', [job!.id, txn], c);
      return job!.id;
    });
  } catch (e: any) {
    // The same request arrived twice at once: the unique key let one through, return that job.
    const same = idemKey && e.code === '23505' ? await one('SELECT id, status FROM generation_jobs WHERE user_id=$1 AND idempotency_key=$2', [user.id, idemKey]) : null;
    if (!same) throw e;
    return { job_id: same.id, status: same.status, idempotent: true };
  }
  await enqueueGeneration(jobId);
  return { job_id: jobId, status: 'queued', credits: p.price.total };
}

/** Variation = same recipe, new seed. Goes through the full pipeline again (policy re-checked with current access). */
export async function createVariation(user: Actor, access: Access, imageId: string, country: string, idemKey: string | null) {
  const img = await one<{ recipe: Recipe; rating: Rating }>("SELECT recipe, rating FROM images WHERE id=$1 AND user_id=$2 AND status='visible'", [imageId, user.id]);
  if (!img?.recipe) throw notFound();
  const recipe = { ...img.recipe, output: { ...img.recipe.output, seed: null, count: 1 } };
  return createGeneration(user, access, { recipe }, idemKey, country);
}
