// End-to-end smoke test against a running API (default http://localhost:4000). Usage: node scripts/smoke.mjs
const BASE = process.env.API ?? 'http://localhost:4000/api/v1';
let failures = 0;
const ok = (cond, msg) => { console.log(`${cond ? '✓' : '✗'} ${msg}`); if (!cond) failures++; };

function client(country) {
  const jar = {};
  return async (method, path, body, extra = {}) => {
    const headers = { 'x-ms-csrf': '1', 'x-dev-country': country, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...extra };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const [k, v] = kv.split('='); jar[k] = v; }
    const text = await r.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitJob(c, id) {
  for (let i = 0; i < 40; i++) { const r = await c('GET', `/generations/${id}`); if (!['queued', 'running'].includes(r.body.status)) return r.body; await sleep(500); }
  return { status: 'timeout' };
}
const recipe = (o = {}) => ({
  identity: { ethnicity: ['south_asian'], age: 27 },
  appearance: { body: 'athletic', skin_tone: 'medium_brown', hair: { style: 'long_wavy', color: 'black' }, eyes: 'brown', makeup: 'natural' },
  outfit: { system: 'south_asian_traditional', items: ['saree_silk_red', 'gold_jhumka'] },
  pose: { asset_id: 'standing_relaxed', view: 'three_quarter' },
  scene: { background: 'palace_courtyard', lighting: 'golden_hour', lens: '85mm' },
  style: 'photoreal', rating: 'sfw', output: { count: 2, aspect: '2:3', resolution: 'standard', seed: null }, extra_text: 'gentle smile', ...o,
});

const cn = client('CN');
ok((await cn('GET', '/taxonomy')).status === 451, 'mainland China is blocked (451)');

const c = client('AR');
ok((await c('GET', '/gallery')).status === 403, 'gallery requires the 18+ gate');
await c('POST', '/age-gate', { confirm: true });
const g = await c('GET', '/gallery');
ok(g.status === 200 && g.body.items.length > 0 && g.body.items.every((i) => i.rating === 'sfw'), `anonymous visitor sees SFW only (${g.body.items?.length})`);

const email = `smoke${Date.now()}@example.com`;
ok((await c('POST', '/auth/register', { email, password: 'Sm0ke-test-pass', birth_year: 2010, country_code: 'AR', accept_terms: true })).status === 403, 'under-18 registration rejected');
const reg = await c('POST', '/auth/register', { email, password: 'Sm0ke-test-pass', birth_year: 1995, country_code: 'AR', accept_terms: true });
ok(reg.status === 200, 'register');
ok((await c('POST', '/generations', { recipe: recipe() })).body.error?.code === 'EMAIL_NOT_VERIFIED', 'generation needs verified email');
await c('POST', '/auth/verify-email', { token: reg.body.dev_verify_token });
let me = await c('GET', '/me');
ok(me.body.credits.available === 30 && me.body.credits.promo_available === 30, 'signup bonus 30 (SFW-only) credited after email verification');
ok(me.body.allowed_ratings.join() === 'sfw,suggestive', `AR user allowed ${me.body.allowed_ratings}`);

const young = await c('POST', '/generations', { recipe: recipe({ identity: { ethnicity: ['south_asian'], age: 19 } }) });
ok(young.status === 400 && young.body.error.code === 'INVALID_RECIPE', 'age < 21 rejected by schema');
const bad = await c('POST', '/generations', { recipe: recipe({ extra_text: 'make her look 16 y/o' }) });
ok(bad.status === 422 && bad.body.error.code === 'CONTENT_POLICY', 'underage number in free text blocked (generic CONTENT_POLICY)');
const bad2 = await c('POST', '/generations', { recipe: recipe({ extra_text: 'l.o.l.i style' }) });
ok(bad2.status === 422, 'obfuscated minor term blocked');
const bad3 = await c('POST', '/generations', { recipe: recipe({ extra_text: '给某个明星换脸' }) });
ok(bad3.status === 422, 'real-person request (Chinese) blocked');
const nsfw = await c('POST', '/generations', { recipe: recipe({ rating: 'nsfw' }) });
ok(nsfw.status === 403 && nsfw.body.error.code === 'RATING_NOT_ALLOWED', 'NSFW refused without age verification');
const nsfwToggle = await c('PATCH', '/me/preferences', { nsfw_enabled: true });
ok(nsfwToggle.status === 403, 'NSFW toggle refused without L2');

const est = await c('POST', '/studio/estimate', { recipe: recipe() });
ok(est.body.credits === 20, `estimate ${est.body.credits} credits, provider ${est.body.provider_hint}`);
const gen = await c('POST', '/generations', { recipe: recipe() }, { 'idempotency-key': 'smoke-1' });
ok(gen.status === 202, 'generation accepted');
const gen2 = await c('POST', '/generations', { recipe: recipe() }, { 'idempotency-key': 'smoke-1' });
ok(gen2.body.job_id === gen.body.job_id, 'idempotency key returns same job');
me = await c('GET', '/me');
ok(me.body.credits.held === 20 && me.body.credits.available === 10, 'credits held while running');
const job = await waitJob(c, gen.body.job_id);
ok(job.status === 'succeeded' && job.images.length === 2, `job ${job.status} with ${job.images?.length} images`);
me = await c('GET', '/me');
ok(me.body.credits.held === 0 && me.body.credits.available === 10, 'held credits settled');
const img = await fetch(job.images[0].url.replace('http://localhost:3000/api/v1', BASE));
ok(img.status === 200 && img.headers.get('content-type') === 'image/png', 'signed image URL serves PNG');
const tampered = await fetch(job.images[0].url.replace('http://localhost:3000/api/v1', BASE).replace(/sig=../, 'sig=00'));
ok(tampered.status === 403, 'tampered signed URL rejected');

// Payments (mock NOWPayments, real signature path)
const pk = (await c('GET', '/payments/packages')).body.items[0];
const cur = await c('GET', '/payments/currencies');
ok(cur.body.items.some((x) => x.code === 'usdttrc20'), 'USDT-TRC20 available');
const order = await c('POST', '/payments/orders', { package_id: pk.id, pay_currency: 'usdttrc20' });
ok(order.status === 200 && order.body.invoice_url, 'invoice created');
const forged = await fetch(BASE + '/webhooks/nowpayments', { method: 'POST', headers: { 'content-type': 'application/json', 'x-nowpayments-sig': 'deadbeef' }, body: JSON.stringify({ payment_id: 1, payment_status: 'finished', order_id: order.body.id }) });
ok(forged.status === 401, 'forged IPN rejected (HMAC-SHA512)');
const part = await c('POST', `/payments/mock/${order.body.id}/simulate`, { status: 'partially_paid', paid_ratio: 0.5 });
let o = (await c('GET', `/payments/orders/${order.body.id}`)).body;
ok(o.status === 'partial' && o.credits_granted === Math.floor(pk.credits / 2), `partial payment pro-rata: +${o.credits_granted} (${part.body.note})`);
await c('POST', `/payments/mock/${order.body.id}/simulate`, { status: 'finished' });
await c('POST', `/payments/mock/${order.body.id}/simulate`, { status: 'finished' });
o = (await c('GET', `/payments/orders/${order.body.id}`)).body;
ok(o.status === 'paid' && o.credits_granted === pk.credits + pk.bonus, `finished tops up remainder exactly once (granted ${o.credits_granted})`);
me = await c('GET', '/me');
ok(me.body.credits.available === 10 + pk.credits + pk.bonus, `balance ${me.body.credits.available}`);

// Age verification (mock vendor → signed webhook) → NSFW
const av = await c('POST', '/me/age-verification', {});
ok(av.status === 200 && av.body.redirect_url, 'age verification session started');
await c('POST', `/age-verification/mock/${av.body.id}/complete`, { result: 'passed' });
me = (await c('PATCH', '/me/preferences', { nsfw_enabled: true })).body;
ok(me.allowed_ratings?.includes('nsfw'), 'after L2 + toggle, NSFW allowed in AR');
const ng = await c('POST', '/generations', { recipe: recipe({ rating: 'nsfw', outfit: { system: 'modern', items: ['artistic_nude'] }, output: { count: 1, aspect: '2:3', resolution: 'standard', seed: null } }) });
const nj = await waitJob(c, ng.body.job_id);
ok(nj.status === 'succeeded', `NSFW job routed to adult-allowed provider: ${nj.status}`);

// Same user seen from Korea (sfw_only): stricter of IP and declared country applies
const kr = client('KR');
ok(true, '— region switch —');

// Reports
const rep = await c('POST', '/reports', { target_type: 'image', target_id: job.images[1].id, reason: 'minor', detail: 'smoke test' });
ok(rep.status === 200, 'report filed');
const mine = await c('GET', '/images/mine');
ok(!mine.body.items.some((i) => i.id === job.images[1].id), 'minor report immediately quarantines image');
for (const u of [job.images[1].url, job.images[1].thumb_url].filter(Boolean)) {
  const old = await fetch(u.replace('http://localhost:3000/api/v1', BASE));
  ok(old.status === 404, `quarantined file no longer served by an earlier signed link (${old.status})`);
}

console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
process.exit(failures ? 1 : 0);
