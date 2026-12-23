import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import multipart from '@fastify/multipart';
import { ZodError } from 'zod';
import { config, isProd } from './lib/config.js';
import { ApiError } from './lib/errors.js';
import { redis } from './lib/redis.js';
import { loadSession, resolveGeo, access, clientIp } from './http/context.js';
import { publicRoutes } from './routes/public.js';
import { authRoutes } from './routes/auth.js';
import { catalogRoutes } from './routes/catalog.js';
import { studioRoutes } from './routes/studio.js';
import { paymentRoutes } from './routes/payments.js';
import { supportRoutes } from './routes/support.js';
import { adminRoutes } from './routes/admin/index.js';

const NO_GEO_BLOCK = [/^\/api\/v1\/webhooks\//, /^\/api\/v1\/health$/, /^\/api\/v1\/admin\//, /^\/api\/v1\/geo$/];
/** Switched off on the public demo site: anything that takes money, personal data or files. */
const DEMO_OFF = [/^\/api\/v1\/auth\/(register|magic-link)$/, /^\/api\/v1\/payments\/orders$/, /^\/api\/v1\/uploads\//, /^\/api\/v1\/me\/age-verification$/, /^\/api\/v1\/reports$/, /^\/api\/v1\/webhooks\//];
const NO_CSRF = [/^\/api\/v1\/webhooks\//];

export async function buildApp(): Promise<FastifyInstance> {
  // trustProxy stays off: X-Forwarded-For is client-controlled. clientIp() only believes proxy headers on
  // requests that prove they came through our proxy (see fromTrustedProxy in http/context.ts).
  const app = Fastify({ logger: { level: isProd ? 'info' : 'warn' }, trustProxy: false, bodyLimit: 5 * 1024 * 1024 });

  // Keep the raw body for webhook signature verification.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    (req as any).rawBody = body as string;
    if (!body) return done(null, {});
    try { done(null, JSON.parse(body as string)); } catch (e) { (e as any).statusCode = 400; done(e as Error, undefined); }
  });
  await app.register(cookie, { secret: config.SESSION_SECRET });
  await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
  await app.register(rateLimit, {
    global: true, max: isProd ? 300 : 5000, timeWindow: '1 minute', redis,
    keyGenerator: (req) => clientIp(req),
    allowList: (req) => req.url.startsWith('/api/v1/webhooks/'),
  });

  app.decorateRequest('geo', null as any);
  app.decorateRequest('user', null);

  app.addHook('onRequest', async (req, reply) => {
    req.geo = resolveGeo(req);
    req.user = await loadSession(req);
    const path = req.url.split('?')[0];
    if (!NO_GEO_BLOCK.some((r) => r.test(path))) {
      const a = await access(req);
      if (a.policy.mode === 'blocked') {
        return reply.code(451).send({ error: { code: 'REGION_BLOCKED', message: 'This service is not available in your region.' } });
      }
    }
    if (config.DEMO_MODE && req.method === 'POST' && DEMO_OFF.some((r) => r.test(path))) {
      return reply.code(403).send({ error: { code: 'DEMO_DISABLED', message: 'This is switched off on the demo site.' } });
    }
    // CSRF: cookie-authenticated writes must carry our custom header (cannot be sent cross-site without CORS, which we don't enable).
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !NO_CSRF.some((r) => r.test(path))) {
      if (req.headers['x-ms-csrf'] !== '1') return reply.code(403).send({ error: { code: 'CSRF', message: 'Missing CSRF header' } });
    }
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof ApiError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if (err instanceof ZodError) return reply.code(400).send({ error: { code: 'VALIDATION', message: 'Invalid request', details: { issues: err.issues.slice(0, 10) } } });
    // Malformed ids (e.g. /images/not-a-uuid) are simply "not found", not server errors.
    if (err.code === '22P02') return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Not found' } });
    // Other values the database cannot read (bad dates, NUL characters, numbers out of range) or references that do not exist.
    if (/^22/.test(err.code ?? '')) return reply.code(400).send({ error: { code: 'VALIDATION', message: 'Invalid request' } });
    if (err.code === '23503') return reply.code(400).send({ error: { code: 'UNKNOWN_REFERENCE', message: 'The item this refers to does not exist' } });
    if (err.statusCode === 429) return reply.code(429).send({ error: { code: 'RATE_LIMITED', message: err.message } });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: { code: err.code ?? 'BAD_REQUEST', message: err.message } });
    req.log.error(err);
    return reply.code(500).send({ error: { code: 'INTERNAL', message: 'Internal error' } });
  });

  await app.register(async (api) => {
    await publicRoutes(api);
    await authRoutes(api);
    await catalogRoutes(api);
    await studioRoutes(api);
    await paymentRoutes(api);
    await supportRoutes(api);
    await adminRoutes(api);
  }, { prefix: '/api/v1' });

  return app;
}
