import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../lib/db.js';
import { access, requireAgeGate, requireUser } from '../http/context.js';
import { imageUrls } from '../domain/imagePipeline.js';
import { storage, verifyLocalSignature } from '../storage/storage.js';
import { badRequest, notFound, forbidden } from '../lib/errors.js';
import { config } from '../lib/config.js';
import { flag } from '../lib/flag.js';

export async function serializeImage(img: any, forceCensor: boolean, extra: Record<string, unknown> = {}) {
  return {
    id: img.id, rating: img.rating, width: img.width, height: img.height, style: img.style, view: img.view, ethnicity: img.ethnicity,
    outfit_system: img.outfit_system, pose_code: img.pose_code, scene_code: img.scene_code, visibility: img.visibility, status: img.status,
    created_at: img.created_at, ai_generated: true, c2pa_manifest_id: img.c2pa_manifest_id, ...(await imageUrls(img, forceCensor)), ...extra,
  };
}

export async function catalogRoutes(app: FastifyInstance) {
  app.get('/gallery', async (req) => {
    requireAgeGate(req);
    const a = await access(req);
    const f = z.object({
      ethnicity: z.string().optional(), outfit: z.string().optional(), pose: z.string().optional(), view: z.string().optional(),
      style: z.string().optional(), scene: z.string().optional(), rating: z.enum(['sfw', 'suggestive', 'nsfw']).optional(),
      featured: flag.optional(), cursor: z.string().optional(), limit: z.coerce.number().min(1).max(60).default(24),
    }).parse(req.query);
    // Server always clips ratings to what the viewer is allowed to see (dev guide §4.2).
    const ratings = f.rating ? a.allowed.filter((r) => r === f.rating) : a.allowed;
    if (!ratings.length) return { items: [], next_cursor: null };
    const params: unknown[] = [ratings];
    const where = ["i.visibility IN ('gallery','public')", "i.status='visible'", 'i.rating = ANY($1)'];
    const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('$?', `$${params.length}`)); };
    if (f.ethnicity) add('$? = ANY(i.ethnicity)', f.ethnicity);
    if (f.outfit) add('i.outfit_system = $?', f.outfit);
    if (f.pose) add('i.pose_code = $?', f.pose);
    if (f.view) add('i.view = $?', f.view);
    if (f.style) add('i.style = $?', f.style);
    if (f.scene) add('i.scene_code = $?', f.scene);
    if (f.featured) where.push('i.is_featured');
    if (f.cursor) add('i.created_at < $?', new Date(f.cursor));
    params.push(f.limit + 1);
    const rows = await q(`SELECT i.* FROM images i WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC LIMIT $${params.length}`, params);
    const more = rows.length > f.limit;
    const items = await Promise.all(rows.slice(0, f.limit).map((r) => serializeImage(r, a.policy.force_censor)));
    return { items, next_cursor: more ? rows[f.limit - 1].created_at.toISOString() : null, warning_label: a.policy.warning_label };
  });

  app.get('/gallery/:id', async (req) => {
    requireAgeGate(req);
    const a = await access(req);
    const img = await one("SELECT * FROM images WHERE id=$1 AND visibility IN ('gallery','public') AND status='visible'", [(req.params as any).id]);
    if (!img || !a.allowed.includes(img.rating)) throw notFound();
    const fav = req.user ? !!(await one('SELECT 1 FROM favorites WHERE user_id=$1 AND image_id=$2', [req.user.id, img.id])) : false;
    return serializeImage(img, a.policy.force_censor, { recipe: img.recipe, favorited: fav, warning_label: a.policy.warning_label });
  });

  app.get('/assets', async (req) => {
    requireAgeGate(req);
    const a = await access(req);
    const f = z.object({ kind: z.enum(['pose', 'outfit', 'hair', 'makeup', 'scene']).optional(), system: z.string().optional(), ethnicity: z.string().optional() }).parse(req.query);
    const params: unknown[] = [a.allowed];
    let where = "status='active' AND rating = ANY($1)";
    if (f.kind) { params.push(f.kind); where += ` AND kind=$${params.length}`; }
    if (f.system) { params.push(f.system); where += ` AND outfit_system=$${params.length}`; }
    if (f.ethnicity) { params.push(f.ethnicity); where += ` AND (cardinality(ethnicity_hint)=0 OR $${params.length} = ANY(ethnicity_hint))`; }
    const rows = await q(`SELECT id, kind, code, title, tags, ethnicity_hint, outfit_system, rating, storage_key FROM assets WHERE ${where} ORDER BY kind, code`, params);
    return { items: await Promise.all(rows.map(async (r) => ({ ...r, storage_key: undefined, preview_url: r.storage_key ? await storage.signedUrl('main', r.storage_key, 3600) : null }))) };
  });

  app.get('/favorites', async (req) => {
    const u = requireUser(req);
    const a = await access(req);
    const rows = await q("SELECT i.* FROM favorites f JOIN images i ON i.id=f.image_id WHERE f.user_id=$1 AND i.status='visible' AND (i.visibility IN ('gallery','public') OR i.user_id=$1) AND i.rating = ANY($2) ORDER BY f.created_at DESC LIMIT 200", [u.id, a.allowed]);
    return { items: await Promise.all(rows.map((r) => serializeImage(r, a.policy.force_censor))) };
  });
  app.post('/favorites', async (req) => {
    const u = requireUser(req);
    const { image_id } = z.object({ image_id: z.string().uuid() }).parse(req.body);
    const img = await one("SELECT id FROM images WHERE id=$1 AND status='visible' AND (visibility IN ('gallery','public') OR user_id=$2)", [image_id, u.id]);
    if (!img) throw notFound();
    await q('INSERT INTO favorites(user_id, image_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [u.id, image_id]);
    return { ok: true };
  });
  app.delete('/favorites/:id', async (req) => {
    const u = requireUser(req);
    await q('DELETE FROM favorites WHERE user_id=$1 AND image_id=$2', [u.id, (req.params as any).id]);
    return { ok: true };
  });

  /** Local storage driver: serves only HMAC-signed, expiring URLs (NSFW never cached publicly). */
  app.get('/files/*', async (req, reply) => {
    if (config.STORAGE_DRIVER !== 'local') throw notFound();
    let key: string;
    try { key = decodeURIComponent((req.params as any)['*']); } catch { throw forbidden('BAD_SIGNATURE', 'Link expired'); }
    const { exp, sig } = req.query as any;
    if (!exp || !sig || !verifyLocalSignature(key, exp, sig)) throw forbidden('BAD_SIGNATURE', 'Link expired');
    if (key.includes('..')) throw badRequest('BAD_KEY');
    const buf = await storage.get('main', key).catch(() => null);
    if (!buf) throw notFound();
    reply.header('cache-control', 'private, max-age=600').header('x-robots-tag', 'noindex');
    reply.type(key.endsWith('.webp') ? 'image/webp' : key.endsWith('.svg') ? 'image/svg+xml' : 'image/png');
    return reply.send(buf);
  });
}
