/** DEMO_MODE: the public demo site. Placeholder drawings only, no payments, no personal data, no adult content. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const saved = { ...process.env };
const SECRETS = {
  SESSION_SECRET: 's'.repeat(40), DATA_ENCRYPTION_KEY: 'k'.repeat(40), NOWPAYMENTS_IPN_SECRET: 'i'.repeat(40), AGE_VERIFICATION_WEBHOOK_SECRET: 'a'.repeat(40),
};
const DEMO = { ...SECRETS, NODE_ENV: 'production', DEMO_MODE: '1', GEO_DEV_OVERRIDE: 'false', GEO_COUNTRY_HEADER: 'x-vercel-ip-country', CLIENT_IP_HEADER: 'x-vercel-forwarded-for' };
const load = async (env: Record<string, string>) => {
  process.env = { ...saved, ...env };
  vi.resetModules();
  return import('../src/lib/config.js');
};

describe('demo mode: start-up rules', () => {
  afterEach(() => { process.env = { ...saved }; vi.resetModules(); });

  it('may run with the mock services in production', async () => {
    const { assertProductionSafety } = await load(DEMO);
    expect(() => assertProductionSafety()).not.toThrow();
  });
  it('still needs its own secrets', async () => {
    const { assertProductionSafety } = await load({ ...DEMO, SESSION_SECRET: '' });
    expect(() => assertProductionSafety()).toThrow(/SESSION_SECRET must be set/);
  });
  it.each([
    [{ NOWPAYMENTS_MODE: 'live' }, /NOWPAYMENTS_MODE/],
    [{ NOWPAYMENTS_MODE: 'sandbox' }, /NOWPAYMENTS_MODE/],
    [{ AGE_VERIFICATION_VENDOR: 'generic' }, /AGE_VERIFICATION_VENDOR/],
    [{ MODERATION_DRIVER: 'http' }, /MODERATION_DRIVER/],
  ])('refuses real services: %o', async (env, msg) => {
    const { assertProductionSafety } = await load({ ...DEMO, ...env });
    expect(() => assertProductionSafety()).toThrow(msg);
  });
  it('without demo mode production still refuses the mocks', async () => {
    const { assertProductionSafety } = await load({ ...DEMO, DEMO_MODE: '' });
    expect(() => assertProductionSafety()).toThrow(/NOWPAYMENTS_MODE=mock/);
  });
  it('believes platform headers only from the web server in the same container', async () => {
    await load(DEMO);
    const ctx = await import('../src/http/context.js');
    const req = (remoteAddress: string) => ({ headers: { 'x-vercel-ip-country': 'JP', 'x-vercel-forwarded-for': '1.2.3.4', 'cf-connecting-ip': '9.9.9.9' }, query: {}, cookies: {}, socket: { remoteAddress } }) as any;
    expect(ctx.resolveGeo(req('127.0.0.1')).country).toBe('JP');
    expect(ctx.clientIp(req('127.0.0.1'))).toBe('1.2.3.4');
    expect(ctx.resolveGeo(req('10.0.0.5')).country).toBe('XX');
    expect(ctx.clientIp(req('10.0.0.5'))).toBe('10.0.0.5');
  });
});

const base = process.env.TEST_DATABASE_URL;
describe.skipIf(!base)('demo mode: a seeded site', () => {
  const name = `demo_${process.pid}`;
  let app: FastifyInstance, db: typeof import('../src/lib/db.js');
  const call = (method: any, path: string, o: { cookie?: string; payload?: any; country?: string } = {}) => app.inject({
    method, url: `/api/v1${path}`, headers: { 'x-ms-csrf': '1', 'x-vercel-ip-country': o.country ?? 'HK', ...(o.cookie ? { cookie: o.cookie } : {}) }, ...(o.payload === undefined ? {} : { payload: o.payload }),
  });
  const seed = (extra: Record<string, string> = {}) => execFileSync('npx', ['tsx', 'src/db/seed.ts'], { env: { ...process.env, ...extra }, encoding: 'utf8' });
  const demoUser = async () => { const r = await call('POST', '/auth/demo', { payload: {} }); return { r, cookie: `age_gate=1; ms_sess=${r.cookies.find((c) => c.name === 'ms_sess')?.value}` }; };

  beforeAll(async () => {
    const pg = (await import('pg')).default;
    const c = new pg.Client(base); await c.connect(); await c.query(`CREATE DATABASE ${name}`); await c.end();
    const url = new URL(base!); url.pathname = `/${name}`;
    await load({ ...DEMO, DATABASE_URL: url.toString(), STORAGE_LOCAL_DIR: mkdtempSync(join(tmpdir(), 'demo-')) });
    seed();
    db = await import('../src/lib/db.js');
    app = await (await import('../src/app.js')).buildApp();
  }, 120_000);
  afterAll(async () => { await app?.close(); await db?.pool.end(); process.env = { ...saved }; });

  it('seeds no accounts, no orders and only SFW pictures', async () => {
    expect((await db.one('SELECT COUNT(*)::int n FROM users'))!.n).toBe(0);
    expect((await db.one('SELECT COUNT(*)::int n FROM payment_orders'))!.n).toBe(0);
    const ratings = await db.q('SELECT rating, COUNT(*)::int n FROM images GROUP BY rating');
    expect(ratings).toEqual([{ rating: 'sfw', n: 40 }]);
  });
  it('a visitor gets a throw-away account with credits and without giving an email address', async () => {
    const { r, cookie } = await demoUser();
    expect(r.statusCode, r.body).toBe(200);
    const me = (await call('GET', '/me', { cookie })).json();
    expect(me.email).toMatch(/@demo\.invalid$/);
    expect(me).toMatchObject({ role: 'user', email_verified: true, allowed_ratings: ['sfw'], nsfw_eligible: false });
    expect(me.credits.available).toBeGreaterThanOrEqual(300);
  });
  // Vercel runs several copies of the site, each with its own database; a visitor's next request may reach any of them.
  it('recognises a visitor who signed in on another copy of the site', async () => {
    const { newDemoToken } = await import('../src/domain/demo.js');
    const cookie = `age_gate=1; ms_sess=${newDemoToken()}`;
    const all = await Promise.all(Array.from({ length: 8 }, () => call('GET', '/me', { cookie })));
    expect(all.map((r) => r.statusCode)).toEqual(Array(8).fill(200));
    expect(new Set(all.map((r) => r.json().id)).size).toBe(1);
    expect((await call('GET', '/me', { cookie })).json().credits.available).toBe((await call('GET', '/me', { cookie: (await demoUser()).cookie })).json().credits.available);
  });
  it('refuses a changed or expired visitor token', async () => {
    const { newDemoToken } = await import('../src/domain/demo.js');
    const [kind, , exp, sig] = newDemoToken().split('.');
    for (const t of [[kind, '11111111-1111-4111-8111-111111111111', exp, sig].join('.'), newDemoToken(-1), `${kind}.x`]) {
      expect((await call('GET', '/me', { cookie: `age_gate=1; ms_sess=${t}` })).statusCode).toBe(401);
    }
  });
  it('is SFW only in every region and still blocks blocked regions', async () => {
    const { cookie } = await demoUser();
    for (const country of ['HK', 'TW', 'AR', 'US']) expect((await call('GET', '/me', { cookie, country })).json().allowed_ratings).toEqual(['sfw']);
    expect((await call('GET', '/gallery', { country: 'CN' })).statusCode).toBe(451);
  });
  it.each([
    ['POST', '/auth/register', { email: 'a@example.com', password: 'long-enough-1', birth_year: 1990, country_code: 'HK', accept_terms: true }],
    ['POST', '/auth/magic-link', { email: 'a@example.com' }],
    ['POST', '/payments/orders', { package_id: '00000000-0000-4000-8000-000000000000' }],
    ['POST', '/uploads/pose', {}],
    ['POST', '/me/age-verification', {}],
    ['POST', '/reports', { target_type: 'image', target_id: 'x', reason: 'minor' }],
  ])('%s %s is switched off', async (method, path, payload) => {
    const { cookie } = await demoUser();
    const r = await call(method, path, { cookie, payload });
    expect(r.statusCode, r.body).toBe(403);
    expect(r.json().error.code).toBe('DEMO_DISABLED');
  });
  it('makes a placeholder picture from start to finish', async () => {
    const { cookie } = await demoUser();
    const recipe = {
      identity: { ethnicity: ['european'], age: 30 }, appearance: { body: 'athletic', skin_tone: 'medium', hair: { style: 'long_wavy', color: 'black' }, eyes: 'brown', makeup: 'natural' },
      outfit: { system: 'modern', items: ['evening_gown'] }, pose: { asset_id: 'walking', view: 'front' }, scene: { background: 'garden', lighting: 'golden_hour', lens: '85mm' },
      style: 'photoreal', rating: 'sfw', output: { count: 1, aspect: '2:3', resolution: 'standard', seed: 1 }, extra_text: '',
    };
    // the answer carries the finished pictures, because a later question about the job may reach another copy
    const sent = call('POST', '/generations', { cookie, payload: { recipe } });
    let queued: any;
    while (!(queued = await db.one("SELECT id FROM generation_jobs WHERE status='queued'"))) await new Promise((r) => setTimeout(r, 20));
    await (await import('../src/worker.js')).runGeneration(queued.id, 0, 1);
    const r = await sent;
    expect(r.statusCode, r.body).toBe(202);
    expect(r.json()).toMatchObject({ job_id: queued.id, status: 'succeeded' });
    expect(r.json().job.images).toHaveLength(1);
    expect(r.json().job.images[0].thumb_url).toMatch(/^data:image\//);
    expect((await call('GET', `/generations/${r.json().job_id}`, { cookie })).json().status).toBe('succeeded');
    expect((await call('POST', '/generations', { cookie, payload: { recipe: { ...recipe, rating: 'nsfw' } } })).statusCode).toBeGreaterThanOrEqual(400);
  });
  it('creates the owner account only when an address and a strong password are given', async () => {
    seed({ SEED_ADMIN_EMAIL: 'owner@example.com', SEED_PASSWORD: 'correct-horse-battery-9' });
    const u = await db.one("SELECT role, totp_enabled FROM users WHERE email='owner@example.com'");
    expect(u).toEqual({ role: 'superadmin', totp_enabled: false }); // sets up 2FA at first sign-in; the console stays closed until then
    const login = await call('POST', '/auth/login', { payload: { email: 'owner@example.com', password: 'correct-horse-battery-9' } });
    expect(login.json()).toMatchObject({ ok: true, needs_2fa_enrollment: true });
    const cookie = `ms_sess=${login.cookies.find((c) => c.name === 'ms_sess')!.value}`;
    expect((await call('GET', '/admin/users', { cookie })).statusCode).toBe(403);
    expect(() => seed({ SEED_ADMIN_EMAIL: 'x@example.com', SEED_PASSWORD: 'ChangeMe-Dev-2026!' })).toThrow();
  });
});
