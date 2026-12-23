import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { q } from '../lib/db.js';
import { access, AGE_COOKIE } from '../http/context.js';
import { taxonomyPayload } from '../domain/taxonomy.js';
import { allSettings } from '../lib/settings.js';
import { config, isProd } from '../lib/config.js';

export async function publicRoutes(app: FastifyInstance) {
  app.get('/health', async () => ({ ok: true }));

  /** Used by the web middleware before rendering anything. */
  app.get('/geo', { config: { rateLimit: false } }, async (req) => {
    const a = await access(req);
    return {
      country: req.geo.country, subdivision: req.geo.subdivision, mode: a.policy.mode, blocked: a.policy.mode === 'blocked',
      min_age: a.policy.min_age, av_required: a.policy.av_required, force_censor: a.policy.force_censor, warning_label: a.policy.warning_label,
    };
  });

  app.post('/age-gate', async (req, reply) => {
    const body = z.object({ confirm: z.literal(true) }).parse(req.body);
    reply.setCookie(AGE_COOKIE, '1', { path: '/', maxAge: 30 * 86400, sameSite: 'lax', secure: isProd, httpOnly: false });
    if (req.user) await q('UPDATE users SET age_gate_confirmed_at=COALESCE(age_gate_confirmed_at, now()) WHERE id=$1', [req.user.id]);
    return { ok: body.confirm };
  });

  app.get('/taxonomy', async () => taxonomyPayload());

  app.get('/site', async () => {
    const s = await allSettings();
    const pick = ['site_name', 'legal_entity_name', 'legal_entity_jurisdiction', 'legal_entity_address', 'legal_entity_reg_no', 'support_email', 'legal_email', 'dmca_agent', 'legal_pages_draft'];
    return { ...Object.fromEntries(pick.map((k) => [k, s[k]])), demo: config.DEMO_MODE };
  });
}
