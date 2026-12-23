/**
 * Money, job and permission rules checked against a real database.
 * Skipped unless TEST_DATABASE_URL (an EMPTY throw-away database) and a throw-away REDIS_URL are given:
 *   TEST_DATABASE_URL=postgres://muse:muse@localhost:5432/muse_test REDIS_URL=redis://localhost:6379/9 npm test
 */
import crypto from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const mails: string[] = [];
vi.mock('../src/lib/mailer.js', () => ({ sendMail: async (_to: string, subject: string) => { mails.push(subject); } }));

const url = process.env.TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;

describe.skipIf(!url)('with a database', () => {
  let app: FastifyInstance;
  let db: typeof import('../src/lib/db.js');
  let ledger: typeof import('../src/domain/ledger.js');
  let pay: typeof import('../src/payments/service.js');
  let npm: typeof import('../src/payments/nowpayments.js');
  let gen: typeof import('../src/domain/generation.js');
  let worker: typeof import('../src/worker.js');
  let registry: typeof import('../src/providers/registry.js');
  let mock: typeof import('../src/providers/mock.js');
  let png: typeof import('../src/storage/png.js');
  let sha256: (s: string) => string;
  let pkg: any;

  const user = async (over: Record<string, unknown> = {}) => {
    const u = { status: 'active', role: 'user', ...over };
    return (await db.one("INSERT INTO users(email, password_hash, birth_year, country_code, email_verified_at, age_gate_confirmed_at, status, role, totp_enabled) VALUES ($1,'x',1990,'BR',now(),now(),$2,$3,$4) RETURNING *",
      [`${crypto.randomUUID()}@example.com`, u.status, u.role, u.role !== 'user']))!;
  };
  const cookieFor = async (id: string) => {
    const token = crypto.randomUUID();
    await db.q("INSERT INTO sessions(token_hash, user_id, mfa_passed, expires_at) VALUES ($1,$2,true, now() + interval '1 hour')", [sha256(token), id]);
    return `ms_sess=${token}`;
  };
  const call = async (method: any, path: string, cookie?: string, payload?: any) =>
    app.inject({ method, url: `/api/v1${path}`, headers: { 'x-ms-csrf': '1', 'x-dev-country': 'BR', ...(cookie ? { cookie } : {}) }, ...(payload === undefined ? {} : { payload }) });
  const available = async (id: string) => (await ledger.balances(id)).available;

  const recipe = (count = 1) => ({
    identity: { ethnicity: ['south_asian'], age: 27 },
    appearance: { body: 'athletic', skin_tone: 'medium_brown', hair: { style: 'long_wavy', color: 'black' }, eyes: 'brown', makeup: 'natural' },
    outfit: { system: 'modern', items: ['outfit_t'] }, pose: { asset_id: 'pose_t', view: 'front' },
    scene: { background: 'scene_t', lighting: 'golden_hour', lens: '85mm' }, style: 'photoreal', rating: 'sfw',
    output: { count, aspect: '2:3', resolution: 'standard', seed: 1 }, extra_text: '',
  });
  const access: any = { allowed: ['sfw'], policy: { force_censor: false } };
  const image = async (label: Record<string, string> = {}) => ({
    mime: 'image/png',
    bytes: png.writePngText(await mock.renderPlaceholder({ width: 64, height: 96, prompt: 't', rating: 'sfw' } as any, 1, 't'),
      { 'musestudio:mock': '1', 'musestudio:mock-rating': 'sfw', 'musestudio:mock-age': '30', 'musestudio:mock-facematch': '0', 'musestudio:mock-csam': '0', ...label }),
  });
  let generate: (req: any) => Promise<any>;
  let calls = 0;
  const funded = async (credits = 100) => { const u = await user(); await db.tx((c) => ledger.topup(c, u.id, credits, crypto.randomUUID(), 't')); return u; };
  const job = async (u: any, count = 1) => (await gen.createGeneration(u, access, { recipe: recipe(count) }, crypto.randomUUID(), 'BR')).job_id;
  const jobRow = async (id: string) => (await db.one('SELECT * FROM generation_jobs WHERE id=$1', [id]))!;

  beforeAll(async () => {
    db = await import('../src/lib/db.js');
    await (await import('../src/db/migrate.js')).migrate();
    ledger = await import('../src/domain/ledger.js'); pay = await import('../src/payments/service.js'); npm = await import('../src/payments/nowpayments.js');
    gen = await import('../src/domain/generation.js'); worker = await import('../src/worker.js'); registry = await import('../src/providers/registry.js');
    mock = await import('../src/providers/mock.js'); png = await import('../src/storage/png.js'); sha256 = (await import('../src/lib/crypto.js')).sha256;
    app = await (await import('../src/app.js')).buildApp();
    registry.ADAPTERS.test = () => ({ key: 'test', capabilities: () => ({}) as any, healthCheck: async () => true, generate: async (req: any) => { calls++; return generate(req); } });
    const caps = { allowsNsfw: true, allowsSuggestive: true, maxResolution: 4096, aspectRatios: ['2:3'], supportsSeed: true, supportsReferenceImage: true, supportsNegativePrompt: true, supportsInpaint: false, async: false, costPerImageUsd: 0 };
    await db.q("INSERT INTO providers(key, adapter, display_name, enabled, capabilities) VALUES ('test','test','Test',true,$1) ON CONFLICT DO NOTHING", [JSON.stringify(caps)]);
    for (const [kind, code] of [['outfit', 'outfit_t'], ['pose', 'pose_t'], ['scene', 'scene_t'], ['hair', 'long_wavy'], ['makeup', 'natural']]) {
      await db.q("INSERT INTO assets(kind, code, title, prompt_fragment, source, license) VALUES ($1,$2,'{\"en\":\"t\",\"zh\":\"t\"}','plain','t','t') ON CONFLICT DO NOTHING", [kind, code]);
    }
    pkg = await db.one("INSERT INTO credit_packages(name, price_usd, credits) VALUES ('T',10,1000) RETURNING *");
  }, 60_000);
  beforeEach(() => { calls = 0; mails.length = 0; vi.restoreAllMocks(); });
  afterAll(async () => { await app?.close(); });

  describe('payments', () => {
    const order = async (status = 'pending') => {
      const u = await user();
      const o = (await db.one("INSERT INTO payment_orders(user_id, package_id, credits_planned, price_amount, status, pay_currency) VALUES ($1,$2,1000,10,$3,'usdttrc20') RETURNING *", [u.id, pkg.id, status]))!;
      return { u, o };
    };
    const ipn = async (o: any, payment_id: number, payment_status: string, over: Record<string, unknown> = {}) => {
      const p = { payment_id, payment_status, order_id: o.id, price_amount: 10, pay_amount: 10, actually_paid: payment_status === 'finished' ? 10 : 0, pay_currency: 'usdttrc20', ...over };
      await npm.mockRemember(p);
      return pay.handleIpn(JSON.stringify(p), npm.signIpn(p));
    };
    const status = async (id: string) => (await db.one('SELECT status FROM payment_orders WHERE id=$1', [id]))!.status;
    let pid = Math.floor(Math.random() * 1e9);

    it('asks NOWPayments to send the notice again when it could not be processed', async () => {
      const { u, o } = await order();
      const down = vi.spyOn(npm.np, 'getPayment').mockRejectedValue(new Error('network'));
      const id = ++pid;
      expect((await ipn(o, id, 'finished')).status).toBe(500);
      expect((await db.one('SELECT processed FROM payment_events WHERE order_id=$1', [o.id]))!.processed).toBe(false);
      down.mockRestore();
      expect((await ipn(o, id, 'finished')).status).toBe(200);
      expect(await available(u.id)).toBe(1000);
    });
    it('credits a second payment attempt after the first one expired', async () => {
      const { u, o } = await order();
      await ipn(o, ++pid, 'expired');
      expect(await status(o.id)).toBe('expired');
      await ipn(o, ++pid, 'finished');
      expect(await status(o.id)).toBe('paid');
      expect(await available(u.id)).toBe(1000);
    });
    it('never turns a paid order into failed or expired', async () => {
      const { u, o } = await order();
      const id = ++pid;
      await ipn(o, id, 'finished');
      await ipn(o, id, 'expired');
      await ipn(o, id, 'failed');
      expect(await status(o.id)).toBe('paid');
      await ipn(o, id, 'refunded', { actually_paid: 10 });
      expect(await status(o.id)).toBe('refunded');
      expect(await available(u.id)).toBe(0);
    });
    it('raises an alert when a paid order is paid again', async () => {
      const { u, o } = await order();
      await ipn(o, ++pid, 'finished'); mails.length = 0;
      await ipn(o, ++pid, 'finished');
      expect(await available(u.id)).toBe(1000);
      expect(mails.some((m) => /paid again/i.test(m))).toBe(true);
    });
    it('returns one order for the same request sent twice at once', async () => {
      const u = await user();
      const r = await Promise.all([1, 2, 3].map(() => pay.createOrder(u.id, { package_id: pkg.id, mode: 'invoice' }, 'same-key')));
      expect(new Set(r.map((x) => x!.id)).size).toBe(1);
      expect(r.every((x) => x!.invoice_url)).toBe(true);
    });
    it('waits for the payment page when the same order is still being created', async () => {
      const u = await user();
      const o = await db.one(`INSERT INTO payment_orders(user_id, package_id, credits_planned, price_amount, mode, idempotency_key, expires_at)
        VALUES ($1,$2,1,1,'invoice','busy-key', now() + interval '1 hour') RETURNING id, status`, [u.id, pkg.id]);
      expect(o!.status).toBe('created');
      const second = pay.createOrder(u.id, { package_id: pkg.id, mode: 'invoice' }, 'busy-key');
      await new Promise((r) => setTimeout(r, 100));
      await db.q("UPDATE payment_orders SET status='pending', invoice_url='https://pay.example/1' WHERE id=$1", [o!.id]);
      expect((await second)!.invoice_url).toBe('https://pay.example/1');
    });
    it('sends one alert, not one per request, for forged notices', async () => {
      for (let i = 0; i < 4; i++) expect((await pay.handleIpn(JSON.stringify({ order_id: 'x', pad: 'a'.repeat(9000) }), 'bad')).status).toBe(401);
      expect(mails.length).toBeLessThanOrEqual(1);
      const last = await db.one('SELECT payload FROM payment_events ORDER BY id DESC LIMIT 1');
      expect(JSON.stringify(last!.payload).length).toBeLessThan(3000);
    });
  });

  describe('generation', () => {
    it('charges for the pictures that worked when one cannot be processed', async () => {
      const u = await funded();
      const good = await image();
      generate = async () => ({ status: 'succeeded', images: [good, { bytes: Buffer.from('broken'), mime: 'image/png' }] });
      const { moderation } = await import('../src/safety/moderation.js');
      const real = moderation.analyzeImage.bind(moderation);
      vi.spyOn(moderation, 'analyzeImage').mockImplementation(async (b: Buffer, m: string) => real(b.length < 10 ? good.bytes : b, m));
      const id = await job(u, 2);
      await worker.runGeneration(id, 0, 3);
      const j = await jobRow(id);
      expect(j.status).toBe('partial');
      expect(j.safety_report.charged).toBe(j.credits_per_image);
      expect(await available(u.id)).toBe(100 - j.credits_per_image);
    });
    it('does not generate again when a crashed worker already delivered', async () => {
      const u = await funded();
      const good = await image();
      generate = async () => ({ status: 'succeeded', images: [good] });
      const id = await job(u, 1);
      await (await import('../src/domain/imagePipeline.js')).processOutput(good.bytes, 'image/png', { userId: u.id, jobId: id, requested: 'sfw', allowed: ['sfw'], provider: 'test', recipe: recipe() });
      await db.q("UPDATE generation_jobs SET status='running' WHERE id=$1", [id]);
      await worker.runGeneration(id, 0, 3);
      expect(calls).toBe(0);
      const j = await jobRow(id);
      expect([j.status, j.safety_report.charged]).toEqual(['succeeded', j.credits_per_image]);
      expect((await db.q('SELECT 1 FROM images WHERE job_id=$1', [id])).length).toBe(1);
    });
    it('refunds the queued jobs of a suspended account instead of running them', async () => {
      const u = await funded();
      const id = await job(u);
      await db.q("UPDATE users SET status='suspended' WHERE id=$1", [u.id]);
      await worker.runGeneration(id, 0, 3);
      expect(calls).toBe(0);
      expect((await jobRow(id)).status).toBe('failed');
      expect(await available(u.id)).toBe(100);
    });
    it('does not retry an error that cannot succeed', async () => {
      const u = await funded();
      generate = async () => ({ status: 'failed', error: { code: 'HTTP_400', message: 'bad', retryable: false } });
      const id = await job(u);
      await worker.runGeneration(id, 0, 3);
      expect((await jobRow(id)).status).toBe('failed');
      expect(await available(u.id)).toBe(100);
    });
    it('quarantines the whole job when one picture is suspected illegal', async () => {
      const u = await funded();
      const good = await image(); const bad = await image({ 'musestudio:mock-csam': '1' });
      generate = async () => ({ status: 'succeeded', images: [good, bad, good] });
      const id = await job(u, 3);
      await worker.runGeneration(id, 0, 3);
      expect((await db.q("SELECT 1 FROM images WHERE job_id=$1 AND status='visible'", [id])).length).toBe(0);
    });
    it('returns one job for the same request sent twice at once', async () => {
      const u = await funded();
      const r = await Promise.all([1, 2, 3].map(() => gen.createGeneration(u, access, { recipe: recipe() }, 'same', 'BR')));
      expect(new Set(r.map((x) => x.job_id)).size).toBe(1);
      expect((await ledger.balances(u.id)).held).toBe((await jobRow(r[0].job_id)).credits_cost);
    });
  });

  describe('credits', () => {
    it('keeps an expired bonus SFW-only until the nightly job removes it', async () => {
      const u = await user();
      await db.tx((c) => ledger.grantPromo(c, u.id, 30, crypto.randomUUID(), 't'));
      await db.q("UPDATE credit_lots SET expires_at=now() - interval '1 hour' WHERE user_id=$1", [u.id]);
      await expect(db.tx((c) => ledger.hold(c, u.id, 10, crypto.randomUUID(), 'nsfw'))).rejects.toMatchObject({ code: 'INSUFFICIENT_CREDITS' });
    });
  });

  describe('requests', () => {
    it('answers bad input with 4xx, not 500', async () => {
      const c = await cookieFor((await user()).id);
      expect((await call('POST', '/studio/estimate', c)).statusCode).toBe(400);
      expect((await call('GET', '/generations?cursor=nonsense', c)).statusCode).toBe(400);
      expect((await call('GET', '/gallery?cursor=nonsense', c)).statusCode).toBe(400);
      expect((await call('POST', '/support/tickets', c, { subject: 'abc\u0000', body: 'x' })).statusCode).toBe(400);
      expect((await call('GET', '/files/%25?exp=9999999999&sig=x')).statusCode).toBe(403);
    });
    it('does not let the owner edit or delete a character hidden for review', async () => {
      const u = await user(); const c = await cookieFor(u.id);
      const ch = (await db.one("INSERT INTO characters(user_id, name, recipe, status) VALUES ($1,'n',$2,'hidden') RETURNING id", [u.id, JSON.stringify(recipe())]))!;
      expect((await call('PATCH', `/characters/${ch.id}`, c, { name: 'other' })).statusCode).toBe(404);
      await call('DELETE', `/characters/${ch.id}`, c);
      expect((await db.one('SELECT status FROM characters WHERE id=$1', [ch.id]))!.status).toBe('hidden');
    });
    it('drops favourites that are no longer public', async () => {
      const a = await user(); const b = await user(); const c = await cookieFor(b.id);
      const img = (await db.one("INSERT INTO images(user_id, storage_key, rating, visibility) VALUES ($1,'k','sfw','gallery') RETURNING id", [a.id]))!;
      await call('POST', '/favorites', c, { image_id: img.id });
      expect((await call('GET', '/favorites', c)).json().items.length).toBe(1);
      await db.q("UPDATE images SET visibility='private' WHERE id=$1", [img.id]);
      expect((await call('GET', '/favorites', c)).json().items.length).toBe(0);
    });
    it('gives the same picture address for a while, so browsers can cache it', async () => {
      const { storage } = await import('../src/storage/storage.js');
      vi.useFakeTimers({ toFake: ['Date'], now: 1_800_000_030_000 });
      const a = await storage.signedUrl('main', 'x.png'); vi.setSystemTime(1_800_000_090_000);
      const b = await storage.signedUrl('main', 'x.png'); vi.useRealTimers();
      expect(b).toBe(a);
      const exp = Number(new URL(a).searchParams.get('exp'));
      expect(exp - 1_800_000_090).toBeGreaterThan(200);
      expect(exp - 1_800_000_030).toBeLessThanOrEqual(600);
    });
  });

  describe('staff', () => {
    const act = (c: string, target_type: string, target_id: string, action: string) => call('POST', '/admin/moderation/actions', c, { target_type, target_id, action, reason: 'test' });
    it('a moderator or admin cannot ban staff; a superadmin can', async () => {
      const mod = await cookieFor((await user({ role: 'moderator' })).id);
      const adm = await cookieFor((await user({ role: 'admin' })).id);
      const boss = await user({ role: 'superadmin' }); const sup = await user({ role: 'support' });
      expect((await act(mod, 'user', boss.id, 'ban')).statusCode).toBe(403);
      expect((await call('PATCH', `/admin/users/${boss.id}`, adm, { status: 'banned', reason: 'test' })).statusCode).toBe(403);
      expect((await call('DELETE', `/admin/users/${boss.id}/sessions`, adm)).statusCode).toBe(403);
      expect((await db.one('SELECT status FROM users WHERE id=$1', [boss.id]))!.status).toBe('active');
      expect((await act(await cookieFor(boss.id), 'user', sup.id, 'suspend')).statusCode).toBe(200);
      expect((await act(mod, 'user', (await user()).id, 'suspend')).statusCode).toBe(200);
    });
    it('cannot restore a suspected-CSAM picture while its legal hold is open', async () => {
      const mod = await cookieFor((await user({ role: 'moderator' })).id);
      const img = (await db.one("INSERT INTO images(storage_key, rating, status, safety_scores) VALUES ('q','nsfw','quarantined','{\"blocked\":\"csam_suspect\"}') RETURNING id"))!;
      const h = (await db.one("INSERT INTO legal_holds(image_id, category, evidence) VALUES ($1,'csam_suspect','{}') RETURNING id", [img.id]))!;
      expect((await act(mod, 'image', img.id, 'restore')).statusCode).toBe(400);
      expect((await db.one('SELECT status FROM images WHERE id=$1', [img.id]))!.status).toBe('quarantined');
      await db.q("UPDATE legal_holds SET status='closed' WHERE id=$1", [h.id]);
      expect((await act(mod, 'image', img.id, 'restore')).statusCode).toBe(200);
    });
    it('refuses settings that would switch a safety limit off or break prices', async () => {
      const c = await cookieFor((await user({ role: 'admin' })).id);
      const put = async (k: string, value: unknown) => (await call('PUT', `/admin/settings/${k}`, c, { value })).statusCode;
      expect(await put('risk_thresholds', {})).toBe(400);
      expect(await put('risk_thresholds', { minor_blocks_24h_suspend: '3', any_blocks_24h_limit: 8 })).toBe(400);
      expect(await put('pricing', { standard: 'x' })).toBe(400);
      expect(await put('signup_bonus_credits', -5)).toBe(400);
      expect(await put('risk_thresholds', { minor_blocks_24h_suspend: 3, any_blocks_24h_limit: 8 })).toBe(200);
      expect(await put('site_name', 'MuseStudio')).toBe(200);
    });
    it('reports a payment provider failure as such, and unknown references as 400', async () => {
      const c = await cookieFor((await user({ role: 'admin' })).id); const u = await user();
      const o = (await db.one("INSERT INTO payment_orders(user_id, package_id, credits_planned, price_amount, np_payment_id) VALUES ($1,$2,1,1,$3) RETURNING id", [u.id, pkg.id, crypto.randomUUID()]))!;
      expect((await call('POST', `/admin/orders/${o.id}/sync`, c)).statusCode).toBe(502);
      expect((await call('POST', '/admin/credit-adjustments', c, { user_id: crypto.randomUUID(), amount: 5, reason: 'nobody' })).statusCode).toBe(400);
      expect((await call('GET', '/admin/orders?page=0', c)).statusCode).toBe(400);
    });
    it('exports names that look like formulas as plain text', async () => {
      const c = await cookieFor((await user({ role: 'admin' })).id); const u = await user();
      await db.q("UPDATE users SET display_name='=HYPERLINK(1)' WHERE id=$1", [u.id]);
      expect((await call('GET', '/admin/users?format=csv', c)).body).toContain(`"'=HYPERLINK(1)"`);
    });
  });
});
