import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, q } from '../../lib/db.js';
import { staff } from './guard.js';
import { audit } from '../../lib/audit.js';
import { clientIp } from '../../http/context.js';
import { encrypt } from '../../lib/crypto.js';
import { ADAPTERS, SFW_ONLY_ADAPTERS, effectiveCaps, instantiate, getProviderRow } from '../../providers/registry.js';
import { route } from '../../providers/router.js';
import { RESOLUTIONS } from '../../domain/taxonomy.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { config, isProd } from '../../lib/config.js';

const Caps = z.object({
  allowsNsfw: z.boolean(), allowsSuggestive: z.boolean(), maxResolution: z.number().int(), aspectRatios: z.array(z.string()),
  supportsSeed: z.boolean(), supportsReferenceImage: z.boolean(), supportsNegativePrompt: z.boolean(), supportsInpaint: z.boolean(),
  async: z.boolean(), costPerImageUsd: z.number(),
});

const view = (r: any) => ({ ...r, secret_enc: undefined, has_secrets: !!r.secret_enc, effective_capabilities: effectiveCaps(r), sfw_locked: SFW_ONLY_ADAPTERS.has(r.adapter) });

export async function adminProviders(app: FastifyInstance) {
  app.get('/admin/providers', async (req) => {
    staff(req, 'providers');
    return { items: (await q('SELECT * FROM providers ORDER BY priority, key')).map(view), adapters: Object.keys(ADAPTERS), sfw_only_adapters: [...SFW_ONLY_ADAPTERS] };
  });
  app.post('/admin/providers', async (req) => {
    const me = staff(req, 'providers');
    const b = z.object({ key: z.string().regex(/^[a-z0-9-]{2,40}$/), adapter: z.string(), display_name: z.string(), capabilities: Caps, config: z.record(z.string(), z.any()).default({}), priority: z.number().int().default(100), markup: z.number().min(0.1).max(20).default(1) }).parse(req.body);
    if (!ADAPTERS[b.adapter]) throw badRequest('UNKNOWN_ADAPTER');
    if (b.adapter === 'mock' && isProd) throw badRequest('MOCK_IN_PROD');
    const r = await one('INSERT INTO providers(key, adapter, display_name, capabilities, config, priority, markup, cost_per_image_usd, enabled) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false) RETURNING *',
      [b.key, b.adapter, b.display_name, JSON.stringify(b.capabilities), JSON.stringify(b.config), b.priority, b.markup, b.capabilities.costPerImageUsd]);
    await audit(me.id, 'providers.create', `provider:${b.key}`, { ...b }, clientIp(req));
    return view(r);
  });
  app.patch('/admin/providers/:key', async (req) => {
    const me = staff(req, 'providers');
    const key = (req.params as any).key;
    const b = z.object({
      enabled: z.boolean().optional(), display_name: z.string().optional(), capabilities: Caps.optional(), config: z.record(z.string(), z.any()).optional(),
      priority: z.number().int().optional(), markup: z.number().min(0.1).max(20).optional(), secrets: z.record(z.string(), z.string()).optional(),
      aup_reviewed: z.boolean().optional(), aup_note: z.string().max(2000).optional(),
    }).parse(req.body);
    const row = await getProviderRow(key);
    if (!row) throw notFound();
    if (b.secrets) staff(req, 'providers.secrets');
    if (b.enabled && row.adapter !== 'mock' && !row.aup_reviewed_at && !b.aup_reviewed) throw badRequest('AUP_REVIEW_REQUIRED', 'Record the AUP / terms review before enabling (T&S §9).');
    if (b.enabled && row.adapter !== 'mock' && config.MODERATION_DRIVER === 'mock') throw badRequest('MODERATION_REQUIRED', 'Real providers need a real output moderation service (MODERATION_DRIVER=http).');
    if (b.capabilities?.allowsNsfw && SFW_ONLY_ADAPTERS.has(row.adapter)) throw badRequest('SFW_ONLY_ADAPTER', 'This provider’s policy forbids sexual content.');
    await q(`UPDATE providers SET enabled=COALESCE($2,enabled), display_name=COALESCE($3,display_name), capabilities=COALESCE($4,capabilities), config=COALESCE($5,config),
             priority=COALESCE($6,priority), markup=COALESCE($7,markup), secret_enc=COALESCE($8,secret_enc), cost_per_image_usd=COALESCE($9,cost_per_image_usd),
             aup_reviewed_at=CASE WHEN $10 THEN now() ELSE aup_reviewed_at END, aup_note=COALESCE($11,aup_note) WHERE key=$1`,
      [key, b.enabled ?? null, b.display_name ?? null, b.capabilities ? JSON.stringify(b.capabilities) : null, b.config ? JSON.stringify(b.config) : null,
        b.priority ?? null, b.markup ?? null, b.secrets ? encrypt(JSON.stringify(b.secrets)) : null, b.capabilities?.costPerImageUsd ?? null, !!b.aup_reviewed, b.aup_note ?? null]);
    await audit(me.id, 'providers.update', `provider:${key}`, { ...b, secrets: b.secrets ? Object.keys(b.secrets) : undefined }, clientIp(req));
    return view(await getProviderRow(key));
  });
  app.post('/admin/providers/:key/test', async (req) => {
    staff(req, 'providers');
    const row = await getProviderRow((req.params as any).key);
    if (!row) throw notFound();
    const ok = await instantiate(row).healthCheck().catch(() => false);
    await q('UPDATE providers SET health_ok=$2, health_checked_at=now() WHERE key=$1', [row.key, ok]);
    return { ok };
  });

  // Routing rules
  app.get('/admin/routing-rules', async (req) => { staff(req, 'providers'); return { items: await q('SELECT * FROM routing_rules ORDER BY priority, created_at') }; });
  const Rule = z.object({
    name: z.string().min(1), priority: z.number().int(), provider_key: z.string(), fallback_keys: z.array(z.string()).default([]), enabled: z.boolean().default(true),
    match: z.object({ ethnicity_any: z.array(z.string()).optional(), style: z.array(z.string()).optional(), rating: z.array(z.enum(['sfw', 'suggestive', 'nsfw'])).optional(), min_resolution: z.number().optional() }).strict(),
  });
  app.post('/admin/routing-rules', async (req) => {
    const me = staff(req, 'providers');
    const b = Rule.parse(req.body);
    const r = await one('INSERT INTO routing_rules(name, priority, match, provider_key, fallback_keys, enabled) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *', [b.name, b.priority, JSON.stringify(b.match), b.provider_key, b.fallback_keys, b.enabled]);
    await audit(me.id, 'routing.create', `rule:${r.id}`, b, clientIp(req));
    return r;
  });
  app.put('/admin/routing-rules/:id', async (req) => {
    const me = staff(req, 'providers');
    const b = Rule.parse(req.body);
    await q('UPDATE routing_rules SET name=$2, priority=$3, match=$4, provider_key=$5, fallback_keys=$6, enabled=$7, updated_at=now() WHERE id=$1', [(req.params as any).id, b.name, b.priority, JSON.stringify(b.match), b.provider_key, b.fallback_keys, b.enabled]);
    await audit(me.id, 'routing.update', `rule:${(req.params as any).id}`, b, clientIp(req));
    return { ok: true };
  });
  app.delete('/admin/routing-rules/:id', async (req) => {
    const me = staff(req, 'providers');
    await q('DELETE FROM routing_rules WHERE id=$1', [(req.params as any).id]);
    await audit(me.id, 'routing.delete', `rule:${(req.params as any).id}`, null, clientIp(req));
    return { ok: true };
  });
  /** Routing simulator: enter recipe facets, see which provider would be used and why others were skipped. */
  app.post('/admin/routing/simulate', async (req) => {
    staff(req, 'providers');
    const b = z.object({ ethnicity: z.array(z.string()).min(1), style: z.string(), rating: z.enum(['sfw', 'suggestive', 'nsfw']), resolution: z.enum(['standard', 'hd']), aspect: z.string().default('2:3') }).parse(req.body);
    const d = await route({ ...b, resolution: RESOLUTIONS[b.resolution] });
    return { rule: d.rule, candidates: d.candidates.map((c) => c.key), skipped: d.skipped };
  });
}
