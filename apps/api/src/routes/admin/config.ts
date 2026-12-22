import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../../lib/db.js';
import { staff } from './guard.js';
import { audit } from '../../lib/audit.js';
import { clientIp } from '../../http/context.js';
import { invalidatePolicies } from '../../domain/policy.js';
import { allSettings, DEFAULT_SETTINGS } from '../../lib/settings.js';
import { badRequest, notFound } from '../../lib/errors.js';

const credits = z.number().int().min(1).max(100_000);
/** A wrong value here breaks prices or switches a safety limit off for everyone, so check the shape too. */
const SETTING: Record<string, z.ZodTypeAny> = {
  pricing: z.object({ standard: credits, hd: credits, multiview: credits, inpaint: credits, upscale2x: credits, upscale4x: credits, consistency: credits.or(z.literal(0)) }).strict(),
  risk_thresholds: z.object({ minor_blocks_24h_suspend: z.number().int().min(1).max(5), any_blocks_24h_limit: z.number().int().min(1).max(1000) }).strict(),
  signup_bonus_credits: z.number().int().min(0).max(100_000),
  legal_pages_draft: z.boolean(),
};
const TEXT = z.string().max(500);

export async function adminConfig(app: FastifyInstance) {
  // Region policies
  app.get('/admin/regions', async (req) => { staff(req, 'regions'); return { items: await q('SELECT * FROM region_policies ORDER BY country_code, subdivision') }; });
  const Region = z.object({
    country_code: z.string().length(2).toUpperCase(), subdivision: z.string().max(10).toUpperCase().default(''),
    mode: z.enum(['blocked', 'sfw_only', 'nsfw_with_av', 'nsfw_self_declared']), min_age: z.number().int().min(18).max(21).default(18),
    av_required: z.boolean().default(false), nsfw_min_level: z.enum(['L2', 'L3']).default('L2'), force_censor: z.boolean().default(false),
    warning_label: z.string().max(300).nullable().optional(), note: z.string().max(500).nullable().optional(),
  });
  app.put('/admin/regions', async (req) => {
    const me = staff(req, 'regions');
    const b = Region.parse(req.body);
    if (b.country_code === 'CN' && !b.subdivision && b.mode !== 'blocked') throw badRequest('HARD_LINE', 'Mainland China must remain blocked.');
    const before = await one('SELECT * FROM region_policies WHERE country_code=$1 AND subdivision=$2', [b.country_code, b.subdivision]);
    await q(`INSERT INTO region_policies(country_code, subdivision, mode, min_age, av_required, nsfw_min_level, force_censor, warning_label, note)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (country_code, subdivision) DO UPDATE SET mode=$3, min_age=$4, av_required=$5, nsfw_min_level=$6, force_censor=$7, warning_label=$8, note=$9`,
      [b.country_code, b.subdivision, b.mode, b.min_age, b.av_required, b.nsfw_min_level, b.force_censor, b.warning_label ?? null, b.note ?? null]);
    invalidatePolicies();
    await audit(me.id, 'regions.upsert', `region:${b.country_code}${b.subdivision ? '-' + b.subdivision : ''}`, { before, after: b }, clientIp(req));
    return { ok: true };
  });
  app.delete('/admin/regions/:id', async (req) => {
    const me = staff(req, 'regions');
    const r = await one('DELETE FROM region_policies WHERE id=$1 AND NOT (country_code=\'CN\' AND subdivision=\'\') RETURNING *', [(req.params as any).id]);
    if (!r) throw notFound();
    invalidatePolicies();
    await audit(me.id, 'regions.delete', `region:${r.country_code}`, r, clientIp(req));
    return { ok: true };
  });

  // Site settings (legal entity text is configurable: offshore company location still undecided)
  app.get('/admin/settings', async (req) => { staff(req, 'settings'); return { values: await allSettings(), keys: Object.keys(DEFAULT_SETTINGS) }; });
  app.put('/admin/settings/:key', async (req) => {
    const me = staff(req, 'settings');
    const key = (req.params as any).key;
    if (!Object.hasOwn(DEFAULT_SETTINGS, key)) throw badRequest('UNKNOWN_KEY');
    const { value } = z.object({ value: z.any() }).parse(req.body);
    const ok = (SETTING[key] ?? TEXT).safeParse(value);
    if (!ok.success) {
      const i = ok.error.issues[0];
      throw badRequest('OUT_OF_RANGE', `${[key, ...i.path].join('.')}: ${i.message}`);
    }
    await q('INSERT INTO site_settings(key, value, updated_by) VALUES ($1,$2,$3) ON CONFLICT (key) DO UPDATE SET value=$2, updated_by=$3, updated_at=now()', [key, JSON.stringify(value), me.id]);
    await audit(me.id, 'settings.update', `setting:${key}`, { value }, clientIp(req));
    return { ok: true };
  });

  // Assets (pose / outfit / hair / makeup / scene) — licence source is mandatory
  app.get('/admin/assets', async (req) => { staff(req, 'catalog'); return { items: await q('SELECT * FROM assets ORDER BY kind, code') }; });
  const Asset = z.object({
    kind: z.enum(['pose', 'outfit', 'hair', 'makeup', 'scene']), code: z.string().regex(/^[a-z0-9_]{1,64}$/), title: z.object({ en: z.string(), zh: z.string() }).passthrough(),
    tags: z.array(z.string()).default([]), ethnicity_hint: z.array(z.string()).default([]), outfit_system: z.string().nullable().optional(),
    prompt_fragment: z.string().min(2).max(300), rating: z.enum(['sfw', 'suggestive', 'nsfw']).default('sfw'),
    source: z.string().min(2), license: z.string().min(2), status: z.enum(['active', 'hidden', 'retired']).default('active'),
  });
  const BANNED_ASSET_WORDS = /school\s*uniform|schoolgirl|child|kid|teen|loli|童|校服|萝莉|学生/i;
  app.post('/admin/assets', async (req) => {
    const me = staff(req, 'catalog');
    const b = Asset.parse(req.body);
    if (BANNED_ASSET_WORDS.test(b.prompt_fragment + JSON.stringify(b.title) + b.tags.join(' '))) throw badRequest('HARD_LINE', 'Items suggesting minors (e.g. school uniforms) are not allowed.');
    const r = await one(`INSERT INTO assets(kind, code, title, tags, ethnicity_hint, outfit_system, prompt_fragment, rating, source, license, status)
                         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
                         ON CONFLICT (code) DO UPDATE SET kind=$1, title=$3, tags=$4, ethnicity_hint=$5, outfit_system=$6, prompt_fragment=$7, rating=$8, source=$9, license=$10, status=$11 RETURNING *`,
      [b.kind, b.code, JSON.stringify(b.title), b.tags, b.ethnicity_hint, b.outfit_system ?? null, b.prompt_fragment, b.rating, b.source, b.license, b.status]);
    await audit(me.id, 'catalog.asset_upsert', `asset:${b.code}`, b, clientIp(req));
    return r;
  });

  app.get('/admin/audit-logs', async (req) => {
    staff(req, 'audit');
    const f = z.object({ actor: z.string().optional(), action: z.string().optional(), target: z.string().optional(), before: z.coerce.number().optional() }).parse(req.query);
    const params: unknown[] = [];
    const where = ['TRUE'];
    if (f.actor) { params.push(f.actor); where.push(`(l.actor_id::text=$${params.length} OR u.email=$${params.length})`); }
    if (f.action) { params.push(`${f.action}%`); where.push(`l.action LIKE $${params.length}`); }
    if (f.target) { params.push(`%${f.target}%`); where.push(`l.target LIKE $${params.length}`); }
    if (f.before) { params.push(f.before); where.push(`l.id < $${params.length}`); }
    return { items: await q(`SELECT l.*, u.email actor_email FROM audit_logs l LEFT JOIN users u ON u.id=l.actor_id WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT 200`, params) };
  });
}
