// Browser user journeys: register → verify → studio generate → buy credits (mock NOWPayments) → my images → support ticket → account;
// and admin: open a user, add a note, answer the ticket.  Usage: node scripts/web-flows.mjs [base] [ownerTotpSecret]
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
const { chromium } = createRequire(import.meta.url)('playwright');
const BASE = process.argv[2] ?? 'http://localhost:3000';
const SECRET = process.argv[3];
const SHOTS = process.env.SHOTS;
let fail = 0;
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fail++; };
// 2FA codes are single-use: wait for a fresh 30 s window so an earlier suite's login cannot have used this code.
const freshTotpWindow = () => new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 300));
function totp(secret) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = '';
  for (const ch of secret) bits += A.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const ctr = Buffer.alloc(8); ctr.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = crypto.createHmac('sha1', key).update(ctr).digest(); const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const browser = await chromium.launch();
async function session(country) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  await ctx.addCookies([{ name: 'dev_country', value: country, url: BASE }]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(`pageerror ${e.message}`));
  page.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.status() >= 500) errs.push(`${r.status()} ${u.pathname}`); });
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'checked by test' : undefined));
  return { page, errs };
}
const shot = (page, n) => SHOTS && page.screenshot({ path: `${SHOTS}/flow_${n}.png` });

// ── User journey ──
const { page, errs } = await session('BR');
await page.goto(BASE + '/register');
check(page.url().includes('/age-gate'), 'register redirects to age gate first');
await page.locator('button.btn-primary').first().click();
await page.waitForURL(/\/register/);
const email = `flow${Date.now()}@example.com`;
await page.fill('input[type=email]', email);
await page.fill('input[type=password]', 'Flow-test-pass-1');
await page.selectOption('form select >> nth=0', '1990');
await page.selectOption('form select >> nth=1', 'BR').catch(() => {});
await page.check('input[type=checkbox]');
await page.click('form button.btn-primary');
await page.waitForSelector('text=[dev] Verify now', { timeout: 10000 }).catch(() => {});
check(await page.locator('text=[dev] Verify now').count() === 1, 'registered, verification link shown');
await page.click('text=[dev] Verify now');
await page.waitForLoadState('networkidle');
await shot(page, '1_verified');
const meAfter = await page.evaluate(() => fetch('/api/v1/me').then((r) => r.json()));
check(meAfter.email_verified === true && meAfter.credits?.available === 30, `email verified, 30 welcome credits (${meAfter.credits?.available})`);

await page.goto(BASE + '/studio'); await page.waitForLoadState('networkidle');
await page.waitForTimeout(1200);
await shot(page, '2_studio');
const genBtn = page.locator('button.btn-primary.w-full.py-3');
check(await genBtn.isEnabled(), 'studio generate button enabled');
await genBtn.click();
let imgs = 0;
for (let i = 0; i < 40 && !imgs; i++) { await page.waitForTimeout(500); imgs = await page.locator('main img[src*="/files/"], main img[src*="files"]').count(); }
await shot(page, '3_generated');
check(imgs > 0, `studio generated image(s) shown (${imgs})`);

await page.goto(BASE + '/credits'); await page.waitForLoadState('networkidle');
await page.waitForTimeout(800);
await shot(page, '4_credits');
await page.locator('button:has-text("NOWPayments")').click();
await page.waitForURL(/\/pay\/mock\//, { timeout: 10000 }).catch(() => {});
check(page.url().includes('/pay/mock/'), 'checkout opens (mock NOWPayments invoice)');
await page.locator('button:has-text("finished")').click();
await page.waitForTimeout(1500);
const bal = await page.evaluate(() => fetch('/api/v1/credits/balance').then((r) => r.json()));
check(bal.available > 30, `credits added after payment (${bal.available})`);
await page.goto(BASE + '/credits'); await page.waitForLoadState('networkidle');
check(await page.locator('text=/paid/i').count() > 0, 'order shows as paid on credits page');

await page.goto(BASE + '/my'); await page.waitForLoadState('networkidle'); await page.waitForTimeout(800);
await shot(page, '5_my');
check(await page.locator('main img').count() > 0, 'my images shows the generation');

await page.goto(BASE + '/support'); await page.waitForLoadState('networkidle');
const subj = `Flow ticket ${Date.now()}`;
await page.locator('form input').first().fill(subj);
await page.locator('form textarea').first().fill('Please help with my order');
await page.click('form button.btn-primary');
await page.waitForTimeout(1500);
check(await page.locator(`text=${subj}`).count() > 0 || page.url().includes('/support/'), 'support ticket created');
await shot(page, '6_support');

await page.goto(BASE + '/account'); await page.waitForLoadState('networkidle');
await shot(page, '7_account');
check(await page.locator(`text=${email}`).count() > 0, 'account page shows email');

for (const lang of ['中文', '日本語']) {
  const b = page.locator('select[aria-label=Language]');
  await b.selectOption({ label: lang }).catch(() => {});
}
await page.goto(BASE + '/gallery'); await page.waitForLoadState('networkidle');
await shot(page, '8_gallery_lang');
check(errs.length === 0, `user journey had no page errors / API 5xx${errs.length ? ': ' + errs.join(' | ') : ''}`);

// ── Admin journey ──
if (SECRET) {
  const { page: ap, errs: aerrs } = await session('HK');
  await ap.goto(BASE + '/age-gate'); await ap.locator('button.btn-primary').first().click(); await ap.waitForTimeout(500);
  await ap.goto(BASE + '/login');
  await ap.fill('input[type=email]', 'owner@musestudio.local'); await ap.fill('input[type=password]', 'ChangeMe-Dev-2026!');
  await ap.click('form button.btn-primary'); await ap.waitForSelector('input[inputmode=numeric]');
  await freshTotpWindow();
  await ap.fill('input[inputmode=numeric]', totp(SECRET)); await ap.click('form button.btn-primary'); await ap.waitForTimeout(1500);
  await ap.goto(`${BASE}/admin/users`); await ap.waitForLoadState('networkidle');
  await ap.fill('input[placeholder*="邮箱"]', email); await ap.waitForTimeout(1000);
  await ap.locator(`a:has-text("${email}")`).click(); await ap.waitForURL(/\/admin\/users\/[0-9a-f-]{36}/);
  await ap.waitForSelector('text=标签 & 备注');
  await ap.fill('textarea', 'Test note from flow'); await ap.click('button:has-text("保存备注")'); await ap.waitForTimeout(800);
  check(await ap.locator('text=Test note from flow').count() === 1, 'admin: note saved on user');
  await ap.fill('input[placeholder*="vip"]', 'flow-tag'); await ap.click('button:has-text("添加")'); await ap.waitForTimeout(800);
  check(await ap.locator('text=flow-tag').count() >= 1, 'admin: tag added');
  await ap.click('button:has-text("订单")'); await ap.waitForTimeout(300);
  check(await ap.locator('table.data tbody tr').count() >= 1, 'admin: user orders tab shows the payment');
  await shot(ap, '9_admin_user');
  await ap.goto(`${BASE}/admin/tickets`); await ap.waitForLoadState('networkidle');
  await ap.locator(`a:has-text("${subj}")`).click(); await ap.waitForURL(/\/admin\/tickets\/[0-9a-f-]{36}/); await ap.waitForLoadState('networkidle');
  await ap.click('button.chip >> nth=0'); await ap.click('button:has-text("发送回复")'); await ap.waitForTimeout(1000);
  check(await ap.locator('text=链上确认').count() >= 1, 'admin: macro reply sent on ticket');
  await shot(ap, '10_admin_ticket');
  await ap.goto(`${BASE}/admin/orders`); await ap.waitForLoadState('networkidle');
  check(await ap.locator('table.data tbody tr').count() >= 1, 'admin: orders list has rows');
  await ap.locator('table.data tbody a').first().click(); await ap.waitForURL(/\/admin\/orders\/[0-9a-f-]{36}/); await ap.waitForLoadState('networkidle');
  await ap.click('button:has-text("同步")'); await ap.waitForTimeout(1200);
  await shot(ap, '11_admin_order');
  await ap.goto(`${BASE}/admin/pricing`); await ap.waitForLoadState('networkidle');
  check(await ap.locator('table.data').first().locator('tbody tr').count() >= 3, 'admin: packages listed');
  await ap.goto(`${BASE}/admin/settings`); await ap.waitForLoadState('networkidle');
  check(await ap.locator('text=待填写').count() >= 1, 'admin: settings flag pending legal entity fields');
  await ap.goto(`${BASE}/admin/providers`); await ap.waitForLoadState('networkidle');
  await ap.click('button:has-text("模拟")'); await ap.waitForTimeout(800);
  check(await ap.locator('text=候选顺序').count() === 1, 'admin: routing simulator works');
  check(await ap.locator('[data-testid=admin-error]').count() === 0 && aerrs.length === 0, `admin journey had no errors${aerrs.length ? ': ' + aerrs.join(' | ') : ''}`);
}
await browser.close();
console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED');
process.exit(fail ? 1 : 0);
