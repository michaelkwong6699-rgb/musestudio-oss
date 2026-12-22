import crypto from 'node:crypto';
import sharp from 'sharp';
import { one, q } from '../lib/db.js';
import { storage } from '../storage/storage.js';
import { attachProvenance, censor, embedWatermark } from '../storage/provenance.js';
import { outputGate, recordEvent, applyRisk, handleCsamSuspect, openSafetyReport } from '../safety/gates.js';
import { getSetting } from '../lib/settings.js';
import type { Rating } from './taxonomy.js';

export interface ProcessCtx {
  userId: string | null; jobId: string | null; requested: Rating; allowed: Rating[]; provider: string;
  recipe: any; visibility?: 'private' | 'gallery'; meta?: Record<string, any>;
}

/** Gate 3 + watermark + C2PA + censored variant + store. Returns {imageId, passed, category}. */
export async function processOutput(raw: Buffer, mime: string, ctx: ProcessCtx) {
  const imageId = crypto.randomUUID();
  const decision = await outputGate(raw, mime, ctx.requested, ctx.allowed);
  const day = new Date().toISOString().slice(0, 10);
  const key = `${day}/${imageId}.png`;
  const rating = decision.analysis.rating;
  const scores = { engine: decision.analysis.engine, rating, face_match: decision.analysis.faceMatchScore, faces: decision.analysis.faces.length, csam: decision.analysis.csamHashMatch };
  const r = ctx.recipe ?? {};

  if (!decision.pass) {
    // Quarantine: stored only in the isolated bucket, never served by URL, visible to T&S only.
    await storage.put('quarantine', key, raw, mime);
    await q(`INSERT INTO images(id, job_id, user_id, storage_key, rating, recipe, age_estimate_min, face_match_flag, safety_scores, status, visibility)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'quarantined','private')`,
      [imageId, ctx.jobId, ctx.userId, key, rating, JSON.stringify(ctx.recipe ?? null), decision.ageMin, decision.analysis.faceMatchScore >= 0.85, JSON.stringify({ ...scores, blocked: decision.category })]);
    await recordEvent({ userId: ctx.userId, jobId: ctx.jobId, imageId, gate: 'output', category: decision.category!, detail: scores });
    if (ctx.userId) {
      if (decision.category === 'csam_suspect') await handleCsamSuspect(ctx.userId, { jobId: ctx.jobId ?? undefined, imageId });
      else if (decision.category !== 'moderation_unavailable') { // our outage, not the user's doing
        await applyRisk(ctx.userId, decision.category!);
        if (decision.category === 'minor' || decision.category === 'real_person') await openSafetyReport('image', imageId, decision.category, `AUTO output gate: ${decision.category}`);
      }
    }
    return { imageId, passed: false, category: decision.category };
  }

  const site = await getSetting<string>('site_name');
  const normalized = await sharp(raw).png().toBuffer();
  const wmId = crypto.randomUUID();
  const watermarked = await embedWatermark(normalized, wmId);
  const prov = await attachProvenance(watermarked, { imageId, provider: ctx.provider, generatedAt: new Date().toISOString(), siteName: site });
  const meta = await sharp(prov.png).metadata();
  await storage.put('main', key, prov.png, 'image/png');
  const thumbKey = `${day}/${imageId}_t.webp`;
  await storage.put('main', thumbKey, await sharp(prov.png).resize({ width: 480 }).webp({ quality: 78 }).toBuffer(), 'image/webp');
  let censoredKey: string | null = null;
  if (rating === 'nsfw') {
    censoredKey = `${day}/${imageId}_c.png`;
    await storage.put('main', censoredKey, await censor(prov.png, decision.analysis.explicitBoxes), 'image/png');
  }
  await q(`INSERT INTO images(id, job_id, user_id, storage_key, thumb_key, censored_key, width, height, rating, recipe, age_estimate_min, safety_scores,
             c2pa_manifest_id, watermark_id, visibility, status, view, style, ethnicity, outfit_system, pose_code, scene_code)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'visible',$16,$17,$18,$19,$20,$21)`,
    [imageId, ctx.jobId, ctx.userId, key, thumbKey, censoredKey, meta.width, meta.height, rating, JSON.stringify(ctx.recipe ?? null), decision.ageMin,
      JSON.stringify({ ...scores, c2pa_signed: prov.signed }), prov.manifestId, wmId, ctx.visibility ?? 'private',
      r.pose?.view ?? null, r.style ?? null, r.identity?.ethnicity ?? null, r.outfit?.system ?? null, r.pose?.asset_id ?? null, r.scene?.background ?? null]);
  return { imageId, passed: true };
}

export async function imageUrls(img: { storage_key: string; thumb_key: string | null; censored_key: string | null; rating: Rating }, forceCensor: boolean) {
  const useCensored = img.rating === 'nsfw' && forceCensor;
  const fullKey = useCensored && img.censored_key ? img.censored_key : img.storage_key;
  return {
    url: await storage.signedUrl('main', fullKey),
    thumb_url: useCensored ? await storage.signedUrl('main', img.censored_key ?? img.storage_key) : await storage.signedUrl('main', img.thumb_key ?? img.storage_key),
    censored: useCensored,
  };
}

export const getImage = (id: string) => one('SELECT * FROM images WHERE id=$1', [id]);
