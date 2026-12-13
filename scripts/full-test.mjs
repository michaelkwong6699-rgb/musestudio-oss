// Broad API regression: regions, user features, support, every admin/CRM endpoint, RBAC, maker-checker.
// Usage: node scripts/full-test.mjs  (API on :4000, freshly seeded DB). Staff TOTP secrets via env OWNER_TOTP, FINANCE_TOTP, SUPPORT_TOTP, MOD_TOTP.
import crypto from 'node:crypto';
const BASE = process.env.API ?? 'http://localhost:4000/api/v1';
const PW = 'ChangeMe-Dev-2026!';
let fails = 0;
const ok = (c, m) => { console.log(`${c ? '✓' : '✗'} ${m}`); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function totp(secret) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const ch of secret.replace(/=+$/, '')) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
function client(country = 'US') {
  const jar = {};
  const f = async (method, path, body, extra = {}) => {
    const headers = { 'x-ms-csrf': '1', 'x-dev-country': country, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...extra };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const text = await r.text(); let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json, headers: r.headers };
  };
  f.jar = jar; return f;
}
async function login(email, country = 'US', secret) {
  const c = client(country);
  await c('POST', '/age-gate', { confirm: true });
  let r = await c('POST', '/auth/login', { email, password: PW });
  if (r.status === 401 && r.body.error?.code === 'TOTP_REQUIRED') r = await c('POST', '/auth/login', { email, password: PW, totp: totp(secret) });
  if (r.status !== 200) console.log('  login failed', email, r.status, JSON.stringify(r.body));
  return c;
}
const recipe = (o = {}) => ({
  identity: { ethnicity: ['south_asian'], age: 27 },
  appearance: { body: 'athletic', skin_tone: 'medium_brown', hair: { style: 'long_wavy', color: 'black' }, eyes: 'brown', makeup: 'natural' },
  outfit: { system: 'south_asian_traditional', items: ['saree_silk_red', 'gold_jhumka'] },
  pose: { asset_id: 'standing_relaxed', view: 'three_quarter' },
  scene: { background: 'palace_courtyard', lighting: 'golden_hour', lens: '85mm' },
  style: 'photoreal', rating: 'sfw', output: { count: 1, aspect: '2:3', resolution: 'standard', seed: null }, ...o,
});
async function waitJob(c, id) { for (let i = 0; i < 60; i++) { const r = await c('GET', `/generations/${id}`); if (!['queued', 'running'].includes(r.body.status)) return r.body; await sleep(400); } return { status: 'timeout' }; }

// ── Regions ──
const expect = { CN: 'blocked', GB: 'nsfw_with_av', DE: 'nsfw_with_av', KR: 'sfw_only', SG: 'sfw_only', JP: 'nsfw_with_av', TW: null, BR: 'nsfw_with_av', CA: 'nsfw_with_av', AR: null };
for (const [cc, mode] of Object.entries(expect)) {
  const g = await client(cc)('GET', '/geo');
  ok(g.status === 200 && (mode === null || g.body.mode === mode), `geo ${cc} → ${g.body.mode}${g.body.force_censor ? ' +censor' : ''}${g.body.warning_label ? ' +label' : ''}`);
}
const tx = await client('US')('GET', '/geo', undefined, { 'cf-region-code': 'TX' });
ok(tx.body.mode === 'nsfw_with_av', `US-TX → ${tx.body.mode}`);
ok((await client('JP')('GET', '/geo')).body.force_censor === true, 'JP forces censor');
ok(!!(await client('TW')('GET', '/geo')).body.warning_label, 'TW has warning label');

// ── Public ──
const anon = client('US');
ok((await anon('GET', '/health')).status === 200, 'health');
ok((await anon('GET', '/site')).body.legal_entity_name?.length > 0, 'site settings public');
ok((await anon('GET', '/taxonomy')).body.ethnicities.length >= 8, 'taxonomy');
ok((await anon('POST', '/auth/login', { email: 'alice@example.com', password: PW }, { 'x-ms-csrf': '' })).status === 403, 'CSRF header required on writes');
ok((await anon('GET', '/assets?kind=pose')).status === 403, 'assets need age gate');
await anon('POST', '/age-gate', { confirm: true });
ok((await anon('GET', '/assets?kind=pose')).body.items?.length > 0, 'assets list');
const like = await anon('POST', '/reports', { target_type: 'likeness', target_id: 'https://example.com/me', reason: 'likeness_claim', email: 'claimant@example.com', detail: 'this is me' });
ok(like.status === 200, `anonymous likeness claim ${like.status}`);
ok((await anon('POST', '/reports', { target_type: 'image', target_id: 'x', reason: 'other' })).status === 401, 'anonymous non-likeness report refused');

// ── Demo users ──
const alice = await login('alice@example.com', 'BR');
let me = await alice('GET', '/me');
ok(me.status === 200 && me.body.allowed_ratings?.includes('nsfw') === !!me.body.nsfw_enabled || me.body.allowed_ratings?.includes('suggestive'), `alice /me allowed=${me.body.allowed_ratings}`);
const pref = await alice('PATCH', '/me/preferences', { nsfw_enabled: true, display_name: 'Alice B' });
ok(pref.status === 200 && pref.body.allowed_ratings.includes('nsfw'), `alice (BR, AV passed) can enable NSFW → ${pref.status} ${pref.body.allowed_ratings ?? JSON.stringify(pref.body)}`);
ok((await alice('GET', '/credits/balance')).status === 200, 'balance');
ok((await alice('GET', '/credits/ledger')).status === 200, 'ledger');
ok((await alice('GET', '/payments/orders')).status === 200, 'my orders');
const gal = await alice('GET', '/gallery?limit=5');
ok(gal.status === 200 && gal.body.items.length === 5 && !!gal.body.next_cursor, 'gallery paging');
const gal2 = await alice('GET', `/gallery?limit=5&cursor=${encodeURIComponent(gal.body.next_cursor)}`);
ok(gal2.status === 200 && gal2.body.items[0]?.id !== gal.body.items[0].id, 'gallery cursor page 2');
ok((await alice('GET', `/gallery/${gal.body.items[0].id}`)).status === 200, 'gallery detail');
ok((await alice('GET', '/gallery/not-a-uuid')).status === 404, `gallery detail bad id → ${(await alice('GET', '/gallery/not-a-uuid')).status}`);
const fav = await alice('POST', '/favorites', { image_id: gal.body.items[0].id });
ok(fav.status === 200, 'favorite');
const favs = await alice('GET', '/favorites');
ok(favs.body.items?.length >= 1, 'favorites list');
ok((await alice('DELETE', `/favorites/${gal.body.items[0].id}`)).status === 200, 'unfavorite');
const ch = await alice('POST', '/characters', { name: 'Hana', recipe: recipe() });
ok(ch.status === 200 && ch.body.id, `character create ${ch.status}`);
ok((await alice('PATCH', `/characters/${ch.body.id}`, { name: 'Hana 2' })).body.name === 'Hana 2', 'character rename');
ok((await alice('GET', '/characters')).body.items.some((x) => x.id === ch.body.id), 'characters list');
ok((await alice('DELETE', `/characters/${ch.body.id}`)).status === 200, 'character delete');
ok((await alice('DELETE', '/characters/nope')).status === 404, `character delete bad id → ${(await alice('DELETE', '/characters/nope')).status}`);
const g1 = await alice('POST', '/generations', { recipe: recipe() }, { 'idempotency-key': crypto.randomUUID() });
ok(g1.status === 202, `alice generation ${g1.status} ${JSON.stringify(g1.body).slice(0, 120)}`);
const j1 = g1.body.job_id ? await waitJob(alice, g1.body.job_id) : {};
ok(j1.status === 'succeeded', `job ${j1.status}`);
const hist = await alice('GET', '/generations');
ok(hist.status === 200 && hist.body.items?.length >= 1, 'generation history');
const mine = await alice('GET', '/images/mine');
ok(mine.body.items?.length >= 1, 'my images');
if (j1.images?.[0]) {
  const v = await alice('POST', `/images/${j1.images[0].id}/variations`, {}, { 'idempotency-key': crypto.randomUUID() });
  ok(v.status === 202, `variation ${v.status} ${JSON.stringify(v.body).slice(0, 100)}`);
  if (v.body.job_id) ok((await waitJob(alice, v.body.job_id)).status === 'succeeded', 'variation succeeded');
  ok((await alice('DELETE', `/images/${j1.images[0].id}`)).status === 200, 'delete image');
}
const ex = await alice('GET', '/me/export');
ok(ex.status === 200, 'data export');

// Japan: force censor on NSFW
const kenji = await login('kenji@example.com', 'JP');
const km = await kenji('GET', '/me');
ok(km.status === 200, `kenji allowed=${km.body.allowed_ratings}`);
// Korea: SFW only even if requested
const minji = await login('minji@example.com', 'KR');
ok((await minji('PATCH', '/me/preferences', { nsfw_enabled: true })).status === 403, 'KR cannot enable NSFW');
ok((await minji('POST', '/generations', { recipe: recipe({ rating: 'nsfw' }) })).status === 403, 'KR NSFW generation refused');
// GB declared but IP from AR → strictest
const tom = await login('tom@example.com', 'GB');
ok((await tom('GET', '/me')).body.allowed_ratings?.length >= 1, 'tom /me');

// Support ticket flow
const t = await alice('POST', '/support/tickets', { subject: 'Credits missing', body: 'My payment did not arrive', category: 'payment' });
ok(t.status === 200 && t.body.id, `ticket created ${t.status}`);
ok((await alice('POST', `/support/tickets/${t.body.id}/messages`, { body: 'tx hash abc' })).status === 200, 'user ticket reply');
ok((await alice('GET', `/support/tickets/${t.body.id}`)).body.messages?.length === 2, 'ticket thread');

// Magic link
const ml = await anon('POST', '/auth/magic-link', { email: 'lucia@example.com' });
ok(!!ml.body.dev_token, 'magic link issued');
const lc = client('AR'); await lc('POST', '/age-gate', { confirm: true });
ok((await lc('POST', '/auth/magic-login', { token: ml.body.dev_token })).status === 200 && (await lc('GET', '/me')).body.email === 'lucia@example.com', 'magic link login');
ok((await anon('POST', '/auth/magic-link', { email: 'owner@musestudio.local' })).body.dev_token === undefined, 'staff cannot use magic link');

// ── Staff ──
const S = { owner: process.env.OWNER_TOTP, finance: process.env.FINANCE_TOTP, support: process.env.SUPPORT_TOTP, mod: process.env.MOD_TOTP };
const owner = await login('owner@musestudio.local', 'HK', S.owner);
const fin = await login('finance@musestudio.local', 'HK', S.finance);
const sup = await login('support@musestudio.local', 'HK', S.support);
const mod = await login('mod@musestudio.local', 'HK', S.mod);
const noMfa = client('HK'); await noMfa('POST', '/auth/login', { email: 'owner@musestudio.local', password: PW });
ok((await noMfa('GET', '/admin/dashboard')).status === 401, 'staff without 2FA code has no session');
ok((await alice('GET', '/admin/dashboard')).status === 403, 'normal user blocked from admin');

const GETS = ['/admin/me', '/admin/dashboard', '/admin/users', '/admin/users?segment=paying', '/admin/users?segment=whales', '/admin/users?segment=dormant_payers', '/admin/users?segment=age_verified', '/admin/users?segment=high_risk', '/admin/users?sort=ltv', '/admin/users?sort=risk&country=jp', '/admin/tags',
  '/admin/credit-adjustments', '/admin/tickets', '/admin/tickets?status=active&assignee=me', '/admin/orders', '/admin/orders?status=paid', '/admin/payment-events', '/admin/payment-events?bad=1', '/admin/packages', '/admin/currencies',
  '/admin/providers', '/admin/routing-rules', '/admin/moderation/queue', '/admin/moderation/queue?status=actioned', '/admin/moderation/events', '/admin/images', '/admin/images?status=visible&rating=sfw', '/admin/legal-holds', '/admin/blocklist',
  '/admin/regions', '/admin/settings', '/admin/assets', '/admin/audit-logs', '/admin/audit-logs?action=staff.'];
for (const p of GETS) { const r = await owner('GET', p); ok(r.status === 200, `owner GET ${p} → ${r.status}${r.status !== 200 ? ' ' + JSON.stringify(r.body).slice(0, 160) : ''}`); }
const csv = await owner('GET', '/admin/users?format=csv');
ok(csv.status === 200 && String(csv.body).startsWith('id,email') && (csv.headers.get('content-type') ?? '').includes('csv'), `CSV export (${csv.headers.get('content-type')})`);
ok((await owner('GET', '/admin/users/not-a-uuid')).status === 404, `admin user bad id → ${(await owner('GET', '/admin/users/not-a-uuid')).status}`);

// RBAC
for (const [c, name, p, code] of [[sup, 'support', '/admin/providers', 403], [sup, 'support', '/admin/orders', 403], [mod, 'mod', '/admin/orders', 403], [fin, 'finance', '/admin/moderation/queue', 403], [mod, 'mod', '/admin/moderation/queue', 200], [fin, 'finance', '/admin/orders', 200], [sup, 'support', '/admin/tickets', 200]]) {
  ok((await c('GET', p)).status === code, `${name} GET ${p} → ${code}`);
}
ok((await sup('GET', '/admin/users?format=csv')).status === 200, 'support can export CSV (crm perm)');
ok((await mod('GET', '/admin/users?format=csv')).status === 403, `moderator cannot export CSV → ${(await mod('GET', '/admin/users?format=csv')).status}`);

// CRM on alice
const aliceId = (await alice('GET', '/me')).body.id;
const ud = await sup('GET', `/admin/users/${aliceId}`);
ok(ud.status === 200 && ud.body.user.email === 'alice@example.com', 'user detail');
ok((await sup('POST', `/admin/users/${aliceId}/tags`, { tag: 'VIP Gold' })).status === 200, 'add tag');
ok((await sup('GET', `/admin/users?tag=vip gold`)).body.items?.some((u) => u.id === aliceId), 'filter by tag');
ok((await sup('DELETE', `/admin/users/${aliceId}/tags/${encodeURIComponent('vip gold')}`)).status === 200, 'remove tag');
ok((await sup('POST', `/admin/users/${aliceId}/notes`, { body: 'Called about payment' })).status === 200, 'add note');
ok((await sup('PATCH', `/admin/users/${aliceId}`, { status: 'limited', reason: 'test' })).status === 403, 'support cannot change status');

// Maker-checker
const before = (await alice('GET', '/credits/balance')).body.available;
const adj = await sup('POST', '/admin/credit-adjustments', { user_id: aliceId, amount: 50, reason: 'Goodwill for ticket' });
ok(adj.status === 200, 'support requests adjustment');
ok((await sup('POST', `/admin/credit-adjustments/${adj.body.id}/approve`, {})).status === 403, 'support cannot approve');
const fadj = await fin('POST', '/admin/credit-adjustments', { user_id: aliceId, amount: 10, reason: 'Finance own request' });
ok((await fin('POST', `/admin/credit-adjustments/${fadj.body.id}/approve`, {})).status === 403, 'requester cannot self-approve');
ok((await fin('POST', `/admin/credit-adjustments/${adj.body.id}/approve`, {})).status === 200, 'finance approves');
ok((await fin('POST', `/admin/credit-adjustments/${adj.body.id}/approve`, {})).status === 404, 'cannot approve twice');
ok((await owner('POST', `/admin/credit-adjustments/${fadj.body.id}/reject`, {})).status === 200, 'owner rejects finance request');
const after = (await alice('GET', '/credits/balance')).body.available;
ok(after === before + 50, `balance +50 after approval (${before} → ${after})`);
const neg = await sup('POST', '/admin/credit-adjustments', { user_id: aliceId, amount: -20, reason: 'Clawback test' });
ok((await fin('POST', `/admin/credit-adjustments/${neg.body.id}/approve`, {})).status === 200, 'negative adjustment approved');
ok((await alice('GET', '/credits/balance')).body.available === after - 20, 'balance -20');

// Tickets admin
ok((await sup('POST', `/admin/tickets/${t.body.id}/messages`, { body: 'Internal: checking', internal: true })).status === 200, 'internal note');
ok((await sup('POST', `/admin/tickets/${t.body.id}/messages`, { body: 'We credited you' })).status === 200, 'staff reply');
const ut = await alice('GET', `/support/tickets/${t.body.id}`);
ok(ut.body.messages.length === 3 && !ut.body.messages.some((m) => m.internal), 'user sees reply, not internal note');
ok((await sup('PATCH', `/admin/tickets/${t.body.id}`, { status: 'resolved', priority: 'high', assignee_id: null })).status === 200, 'ticket patch');
ok((await sup('GET', `/admin/tickets/${t.body.id}`)).body.status === 'resolved', 'ticket resolved');

// Orders
const ords = await fin('GET', '/admin/orders');
if (ords.body.items?.[0]) {
  ok((await fin('GET', `/admin/orders/${ords.body.items[0].id}`)).status === 200, 'order detail');
  const sy = await fin('POST', `/admin/orders/${ords.body.items[0].id}/sync`, {});
  ok(sy.status === 200, `order sync ${sy.status} ${JSON.stringify(sy.body).slice(0, 100)}`);
}
// Packages & currencies
const pk = await fin('POST', '/admin/packages', { name: 'Test pack', price_usd: 7, credits: 70 });
ok(pk.status === 200, 'package create');
ok((await fin('PATCH', `/admin/packages/${pk.body.id}`, { active: false })).status === 200, 'package deactivate');
ok(!(await alice('GET', '/payments/packages')).body.items?.some((p) => p.id === pk.body.id), 'inactive package hidden from users');
const cur = (await fin('GET', '/admin/currencies')).body.items[0];
ok((await fin('PUT', `/admin/currencies/${cur.code}`, { label: cur.label, network: cur.network, enabled: cur.enabled, featured: !cur.featured, sort: cur.sort })).status === 200, 'currency update');

// Providers & routing
const provs = (await owner('GET', '/admin/providers')).body.items;
const real = provs.find((p) => p.adapter !== 'mock');
ok((await owner('PATCH', `/admin/providers/${real.key}`, { enabled: true })).status === 400, `real provider cannot be enabled without AUP/moderation`);
const oa = provs.find((p) => p.adapter === 'openai-image');
if (oa) ok((await owner('PATCH', `/admin/providers/${oa.key}`, { capabilities: { ...oa.capabilities, allowsNsfw: true } })).status === 400, 'OpenAI cannot be set to NSFW');
ok((await owner('POST', `/admin/providers/${provs[0].key}/test`, {})).status === 200, 'provider health check');
ok((await owner('PATCH', `/admin/providers/${provs[0].key}`, { secrets: { api_key: 'x' } })).status === 200, 'owner can set secrets');
const admin = await login('admin@musestudio.local', 'HK', process.env.ADMIN_TOTP);
ok((await admin('PATCH', `/admin/providers/${provs[0].key}`, { secrets: { api_key: 'x' } })).status === 403, 'admin cannot set secrets');
ok(!JSON.stringify((await owner('GET', '/admin/providers')).body).includes('secret_enc'), 'secrets never returned');
const rule = await owner('POST', '/admin/routing-rules', { name: 'Test JP anime', priority: 5, provider_key: provs[0].key, fallback_keys: [], match: { ethnicity_any: ['japanese'], style: ['anime'] } });
ok(rule.status === 200, 'routing rule create');
const sim = await owner('POST', '/admin/routing/simulate', { ethnicity: ['japanese'], style: 'anime', rating: 'sfw', resolution: 'standard' });
ok(sim.status === 200 && sim.body.rule === 'Test JP anime', `simulate → rule ${sim.body.rule} candidates ${sim.body.candidates}`);
const simN = await owner('POST', '/admin/routing/simulate', { ethnicity: ['european'], style: 'photoreal', rating: 'nsfw', resolution: 'hd' });
ok(simN.status === 200 && !simN.body.candidates.some((k) => provs.find((p) => p.key === k)?.sfw_locked), `NSFW never routed to SFW-only provider (${simN.body.candidates})`);
ok((await owner('PUT', `/admin/routing-rules/${rule.body.id}`, { name: 'Test JP anime', priority: 6, provider_key: provs[0].key, fallback_keys: [], enabled: false, match: { style: ['anime'] } })).status === 200, 'routing rule update');
ok((await owner('DELETE', `/admin/routing-rules/${rule.body.id}`)).status === 200, 'routing rule delete');

// Safety
const bl = await mod('POST', '/admin/blocklist', { term: 'zzforbiddenzz', category: 'other' });
ok(bl.status === 200, 'blocklist add');
const tst = await mod('POST', '/admin/blocklist/test', { text: 'a ZZ-forbidden-ZZ b, 16岁' });
ok(tst.body.hits?.length === 1 && tst.body.underage_numbers?.length === 1, `blocklist tester ${JSON.stringify(tst.body)}`);
const blocked = await alice('POST', '/generations', { recipe: recipe({ extra_text: 'zzforbiddenzz' }) });
ok(blocked.status === 422, `new term blocks generation immediately (${blocked.status})`);
ok((await mod('PATCH', `/admin/blocklist/${bl.body.id}`, { enabled: false })).status === 200, 'blocklist disable');
const q = (await mod('GET', '/admin/moderation/queue')).body.items;
ok(q.length >= 1, `queue has ${q.length}`);
const rep = q.find((r) => r.reason === 'likeness_claim');
if (rep) {
  ok((await mod('GET', `/admin/reports/${rep.id}`)).body.report.status === 'in_review', 'opening report marks in_review');
  ok((await mod('POST', '/admin/moderation/actions', { target_type: 'likeness', target_id: rep.target_id, action: 'dismiss', reason: 'not a person', report_id: rep.id })).status === 200, `dismiss likeness report`);
}
const imgs = (await mod('GET', '/admin/images?status=visible')).body.items;
const vi = await mod('GET', `/admin/images/${imgs[0].id}/view`);
ok(vi.status === 200 && vi.headers.get('content-type') === 'image/png', 'blurred image view');
ok((await mod('GET', `/admin/images/${imgs[0].id}/view?reveal=1`)).status === 200, 'reveal (audited)');
ok((await mod('GET', '/admin/audit-logs')).status === 403, 'moderator has no audit perm');
ok((await owner('GET', '/admin/audit-logs?action=moderation.reveal')).body.items?.length >= 1, 'reveal was audited');
ok((await mod('PATCH', `/admin/images/${imgs[0].id}`, { is_featured: true })).status === 200, 'feature image');
ok((await mod('POST', '/admin/moderation/actions', { target_type: 'image', target_id: imgs[1].id, action: 'hide', reason: 'test hide' })).status === 200, 'hide image');
ok((await mod('POST', '/admin/moderation/actions', { target_type: 'image', target_id: imgs[1].id, action: 'restore', reason: 'test restore' })).status === 200, 'restore image');
ok((await mod('POST', '/admin/moderation/actions', { target_type: 'image', target_id: imgs[1].id, action: 'ban', reason: 'x' })).status === 400, 'ban needs user target');
ok((await mod('GET', '/admin/moderation/events')).body.stats !== undefined, 'events stats');

// Config
ok((await owner('PUT', '/admin/regions', { country_code: 'CN', mode: 'sfw_only' })).status === 400, 'CN cannot be unblocked');
ok((await owner('PUT', '/admin/regions', { country_code: 'NZ', mode: 'nsfw_with_av', av_required: true })).status === 200, 'region upsert');
ok((await client('NZ')('GET', '/geo')).body.mode === 'nsfw_with_av', 'region change takes effect');
const nz = (await owner('GET', '/admin/regions')).body.items.find((r) => r.country_code === 'NZ');
ok((await owner('DELETE', `/admin/regions/${nz.id}`)).status === 200, 'region delete');
ok((await owner('PUT', '/admin/settings/legal_entity_name', { value: 'Muse Test Ltd' })).status === 200, 'setting update');
ok((await anon('GET', '/site')).body.legal_entity_name === 'Muse Test Ltd', 'legal entity shows on /site');
await owner('PUT', '/admin/settings/legal_entity_name', { value: '[Company name — pending incorporation]' });
ok((await owner('PUT', '/admin/settings/risk_thresholds', { value: { minor_blocks_24h_suspend: 9, any_blocks_24h_limit: 8 } })).status === 400, 'risk threshold range enforced');
ok((await owner('PUT', '/admin/settings/nope', { value: 1 })).status === 400, 'unknown setting rejected');
ok((await mod('POST', '/admin/assets', { kind: 'outfit', code: 'school_uniform_x', title: { en: 'School uniform', zh: '校服' }, prompt_fragment: 'school uniform', source: 'own', license: 'own' })).status === 400, 'school uniform asset refused');
ok((await mod('POST', '/admin/assets', { kind: 'scene', code: 'test_beach', title: { en: 'Beach', zh: '海滩' }, prompt_fragment: 'sunny beach', source: 'own', license: 'own' })).status === 200, 'asset upsert');

// Status changes
const luciaId = (await lc('GET', '/me')).body.id;
ok((await owner('PATCH', `/admin/users/${luciaId}`, { status: 'suspended', reason: 'test' })).status === 200, 'suspend user');
ok((await lc('GET', '/me')).body.email === undefined, 'suspended user is logged out');
ok((await client('AR')('POST', '/auth/login', { email: 'lucia@example.com', password: PW })).status === 403, 'suspended cannot log in');
ok((await owner('PATCH', `/admin/users/${luciaId}`, { status: 'active', reason: 'test' })).status === 200, 'restore user');
const ownerId = (await owner('GET', '/admin/me')).body.id;
ok((await owner('PATCH', `/admin/users/${ownerId}`, { status: 'banned', reason: 'oops' })).status === 403, 'cannot ban self');
ok((await admin('PATCH', `/admin/users/${luciaId}`, { role: 'admin', reason: 'promote' })).status === 403, 'admin cannot change roles');

// Account deletion
const del = client('US'); await del('POST', '/age-gate', { confirm: true });
const em = `del${Date.now()}@example.com`;
await del('POST', '/auth/register', { email: em, password: 'Del-test-pass-1', birth_year: 1990, country_code: 'US', accept_terms: true });
ok((await del('DELETE', '/me', { confirm: 'DELETE' })).status === 200, 'account delete');
ok((await client('US')('POST', '/auth/login', { email: em, password: 'Del-test-pass-1' })).status !== 200, 'deleted account cannot log in');
ok((await alice('POST', '/auth/logout', {})).status === 200 && (await alice('GET', '/me')).body.email === undefined, 'logout');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);
