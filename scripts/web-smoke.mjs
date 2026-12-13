// Browser smoke test: public pages + every admin page render without console/page errors.
// Usage: node scripts/web-smoke.mjs [baseUrl] [adminEmail] [totpSecret]   (needs API + web running, seeded DB)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { execFileSync } from 'node:child_process';

const BASE = process.argv[2] ?? 'http://localhost:3000';
const EMAIL = process.argv[3] ?? 'owner@musestudio.local';
const SECRET = process.argv[4];
const PASSWORD = process.env.SEED_PASSWORD ?? 'ChangeMe-Dev-2026!';
const SHOTS = process.env.SHOTS;
// 2FA codes are single-use: wait for a fresh 30 s window so an earlier suite's login cannot have used this code.
const freshTotpWindow = () => new Promise((r) => setTimeout(r, 30_000 - (Date.now() % 30_000) + 300));
const totp = () => execFileSync('npx', ['tsx', 'src/totp-cli.ts', SECRET], { cwd: new URL('../apps/api/', import.meta.url).pathname }).toString().trim().split(/\s+/).pop();

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${page.url()} console ${m.text()}`); });
let fail = 0;
const apiErrors = [];
page.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/') && r.status() >= 500) apiErrors.push(`${r.status()} ${r.request().method()} ${u.pathname}${u.search}`); });
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fail++; };

await page.goto(BASE + '/');
check(page.url().includes('/age-gate'), 'homepage redirects to 18+ gate');
await page.locator('button.btn-primary').first().click();
await page.waitForURL((u) => !u.pathname.startsWith('/age-gate'));
check(true, 'passed age gate → ' + new URL(page.url()).pathname);

const cn = await ctx.request.get(BASE + '/', { maxRedirects: 0, headers: { 'cf-ipcountry': 'CN' } });
check(cn.status() === 451, `mainland China gets 451 (got ${cn.status()})`);

for (const p of ['/', '/gallery', '/legal/terms', '/legal/privacy', '/report-likeness', '/login', '/register']) {
  const r = await page.goto(BASE + p); await page.waitForLoadState('networkidle');
  check(r.ok(), `public ${p} ${r.status()}`);
  if (SHOTS && ['/', '/gallery'].includes(p)) await page.screenshot({ path: `${SHOTS}/public${p.replace(/\//g, '_') || '_home'}.png` });
}

if (SECRET) {
  await page.goto(BASE + '/login');
  await page.fill('input[type=email]', EMAIL); await page.fill('input[type=password]', PASSWORD);
  await page.click('form button.btn-primary');
  await page.waitForSelector('input[inputmode=numeric]');
  await freshTotpWindow();
  await page.fill('input[inputmode=numeric]', totp());
  await page.click('form button.btn-primary');
  await page.waitForTimeout(1500);
  const ADMIN = ['', '/users', '/tickets', '/adjustments', '/orders', '/pricing', '/moderation', '/images', '/events', '/legal', '/blocklist', '/providers', '/assets', '/regions', '/settings', '/audit'];
  for (const p of ADMIN) {
    await page.goto(`${BASE}/admin${p}`); await page.waitForLoadState('networkidle');
    const bad = await page.locator('text=/无权访问|加载中…|Unauthorized|加载失败/').count();
    check(bad === 0, `admin${p || '/'} renders`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin${p.replace(/\//g, '_') || '_dashboard'}.png` });
  }
  // drill into first user + first report
  await page.goto(`${BASE}/admin/users`); await page.waitForLoadState('networkidle');
  await page.locator('table.data tbody a').first().click(); await page.waitForURL(/\/admin\/users\/[0-9a-f-]{36}/); await page.waitForSelector('text=标签 & 备注', { timeout: 10000 }).catch(() => {});
  check(await page.locator('text=标签 & 备注').count() > 0, 'user detail renders');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/admin_user_detail.png` });
}
check(apiErrors.length === 0, `no API 5xx${apiErrors.length ? ':\n  ' + apiErrors.join('\n  ') : ''}`);
check(errors.length === 0, `no page/console errors${errors.length ? ':\n  ' + errors.join('\n  ') : ''}`);
await browser.close();
process.exit(fail ? 1 : 0);
