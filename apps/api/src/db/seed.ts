import bcrypt from 'bcryptjs';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { config } from '../lib/config.js';
import { pool, q, one, tx } from '../lib/db.js';
import { migrate } from './migrate.js';
import { ASSETS, BLOCKLIST, CURRENCIES, PACKAGES, PROVIDERS, REGIONS, ROUTING } from './seedData.js';
import { DEFAULT_SETTINGS } from '../lib/settings.js';
import { renderPlaceholder } from '../providers/mock.js';
import { writePngText } from '../storage/png.js';
import { processOutput } from '../domain/imagePipeline.js';
import { compileRecipe, RecipeSchema } from '../domain/recipe.js';
import { grantPromo, topup } from '../domain/ledger.js';
import { encrypt } from '../lib/crypto.js';
import { generateSecret } from '../lib/totp.js';

const DEFAULT_DEV_PASSWORD = 'ChangeMe-Dev-2026!';
const DEV_PASSWORD = process.env.SEED_PASSWORD ?? DEFAULT_DEV_PASSWORD;
const PROD = process.env.NODE_ENV === 'production';
/** Demo site: reference data and SFW placeholder pictures, no accounts. The owner account is added only when SEED_ADMIN_EMAIL is set. */
const DEMO = config.DEMO_MODE;

/**
 * Production seeding loads reference data and creates exactly one superadmin from SEED_ADMIN_EMAIL /
 * SEED_PASSWORD. It never creates the shared-password staff accounts, demo users, fake orders,
 * mock age verifications or placeholder gallery images that development seeding does.
 */
function productionAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const pw = process.env.SEED_PASSWORD;
  const problems: string[] = [];
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) problems.push('SEED_ADMIN_EMAIL must be set to a real address');
  if (!pw || pw.length < 16 || pw === DEFAULT_DEV_PASSWORD) problems.push('SEED_PASSWORD must be set (16+ characters, not the documented dev password)');
  if (problems.length) throw new Error('Refusing to seed in production:\n - ' + problems.join('\n - '));
  return email!;
}

/**
 * Deployment-specific blocklist terms kept out of the public repo (see BLOCKLIST in seedData.ts).
 * BLOCKLIST_FILE overrides the default apps/api/private/blocklist.json. A missing default file is fine.
 */
function privateBlocklist(): [string, string, string?][] {
  const file = process.env.BLOCKLIST_FILE ?? fileURLToPath(new URL('../../private/blocklist.json', import.meta.url));
  if (!existsSync(file)) {
    if (process.env.BLOCKLIST_FILE) throw new Error(`BLOCKLIST_FILE not found: ${file}`);
    console.log('[seed] no private blocklist file; only the base terms are seeded');
    return [];
  }
  // Two accepted shapes: ["term", "category", "mode"?] or { "term", "category", "match_mode"? }.
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(raw)) throw new Error(`${file}: expected a JSON array`);
  const rows = raw.map((r: any): [string, string, string?] => (Array.isArray(r) ? [r[0], r[1], r[2]] : [r?.term, r?.category, r?.match_mode]));
  const bad = rows.find(([t, c, m]) => typeof t !== 'string' || !t || typeof c !== 'string' || !c || (m !== undefined && m !== null && !['contains', 'word', 'regex'].includes(m)));
  if (bad) throw new Error(`${file}: invalid entry ${JSON.stringify(bad)}; expected ["term", "category", "contains" | "word" | "regex"] or {term, category, match_mode}`);
  console.log(`[seed] private blocklist: ${rows.length} terms from ${file}`);
  return rows.map(([t, c, m]) => (m ? [t, c, m] : [t, c]));
}

async function main() {
  const prodAdmin = PROD && (!DEMO || process.env.SEED_ADMIN_EMAIL) ? productionAdmin() : null; // validate before touching the database
  await migrate();
  console.log('[seed] regions'); 
  for (const [cc, sub, mode, av, level, censor, label, note] of REGIONS) {
    await q(`INSERT INTO region_policies(country_code, subdivision, mode, av_required, nsfw_min_level, force_censor, warning_label, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
             ON CONFLICT (country_code, subdivision) DO NOTHING`, [cc, sub, mode, av, level, censor, label, note]);
  }
  console.log('[seed] blocklist');
  for (const [term, cat, mode] of [...BLOCKLIST, ...privateBlocklist()]) {
    await q('INSERT INTO blocklist_terms(term, category, match_mode) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [term, cat, mode ?? 'contains']);
  }
  console.log('[seed] assets');
  for (const a of ASSETS) {
    await q(`INSERT INTO assets(kind, code, title, tags, ethnicity_hint, outfit_system, prompt_fragment, rating, source, license) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'own','own')
             ON CONFLICT (code) DO NOTHING`, [a.kind, a.code, JSON.stringify(a.title), a.tags, a.ethnicity_hint, a.outfit_system, a.prompt_fragment, a.rating]);
  }
  console.log('[seed] packages, currencies, settings');
  if (!(await one('SELECT 1 FROM credit_packages LIMIT 1'))) {
    for (const p of PACKAGES) await q('INSERT INTO credit_packages(name, price_usd, credits, bonus, sort) VALUES ($1,$2,$3,$4,$5)', [p.name, p.price_usd, p.credits, p.bonus, p.sort]);
  }
  for (const [code, label, network, hint, featured, sort] of CURRENCIES) {
    await q('INSERT INTO pay_currencies(code, label, network, address_hint, featured, sort) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING', [code, label, network, hint, featured, sort]);
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) await q('INSERT INTO site_settings(key, value) VALUES ($1,$2) ON CONFLICT DO NOTHING', [k, JSON.stringify(v)]);
  console.log('[seed] providers & routing');
  for (const p of PROVIDERS) {
    await q(`INSERT INTO providers(key, adapter, display_name, enabled, priority, capabilities, config, cost_per_image_usd, aup_reviewed_at, aup_note)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
      [p.key, p.adapter, p.display_name, p.enabled, p.priority, JSON.stringify(p.capabilities), JSON.stringify(p.config), p.capabilities.costPerImageUsd, p.aup ? new Date() : null, p.aup]);
  }
  if (!(await one('SELECT 1 FROM routing_rules LIMIT 1'))) {
    for (const r of ROUTING) await q('INSERT INTO routing_rules(name, priority, match, provider_key, fallback_keys) VALUES ($1,$2,$3,$4,$5)', [r.name, r.priority, JSON.stringify(r.match), r.provider_key, r.fallback_keys]);
  }

  if (prodAdmin) {
    const email = prodAdmin;
    const hash = await bcrypt.hash(DEV_PASSWORD, 12);
    const u = await one(`INSERT INTO users(email, password_hash, role, email_verified_at, terms_accepted_at, age_gate_confirmed_at, display_name)
                         VALUES ($1,$2,'superadmin', now(), now(), now(), 'Owner') ON CONFLICT (email) DO NOTHING RETURNING id`, [email, hash]);
    if (!u) { console.log(`[seed] ${email} already exists; left unchanged`); return; }
    if (DEMO) { console.log(`[seed] superadmin ${email} created; 2FA is set up at the first sign-in`); return; }
    const s = generateSecret();
    await q('UPDATE users SET totp_secret=$2, totp_enabled=true WHERE id=$1', [u.id, encrypt(s)]);
    console.log(`\n[seed] superadmin ${email} created with SEED_PASSWORD.`);
    console.log(`[seed] TOTP secret (shown once; add it to an authenticator app, then clear these logs): ${s}`);
    return;
  }

  if (!DEMO) await devAccounts();
  await galleryImages();
}

async function devAccounts() {
  console.log('[seed] users');
  const hash = await bcrypt.hash(DEV_PASSWORD, 10);
  const mk = async (email: string, role: string, extra: Record<string, unknown> = {}) => {
    const u = await one(`INSERT INTO users(email, password_hash, role, email_verified_at, birth_year, country_code, terms_accepted_at, age_gate_confirmed_at, display_name)
                         VALUES ($1,$2,$3, now(), $4, $5, now(), now(), $6) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [email, hash, role, extra.birth_year ?? 1990, extra.country ?? 'JP', extra.name ?? email.split('@')[0]]);
    return u?.id ?? (await one('SELECT id FROM users WHERE email=$1', [email]))!.id;
  };
  const staff: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const [email, role] of [['owner@musestudio.local', 'superadmin'], ['admin@musestudio.local', 'admin'], ['mod@musestudio.local', 'moderator'], ['support@musestudio.local', 'support'], ['finance@musestudio.local', 'finance']]) {
    staff[role] = await mk(email, role, { country: 'HK' });
    const ex = await one('SELECT totp_enabled FROM users WHERE id=$1', [staff[role]]);
    if (!ex.totp_enabled) {
      const s = generateSecret();
      secrets[email] = s;
      await q('UPDATE users SET totp_secret=$2, totp_enabled=true WHERE id=$1', [staff[role], encrypt(s)]);
    }
  }
  const demo = [
    { email: 'alice@example.com', country: 'BR', name: 'Alice' }, { email: 'kenji@example.com', country: 'JP', name: 'Kenji' },
    { email: 'mei@example.com', country: 'TW', name: 'Mei' }, { email: 'tom@example.com', country: 'GB', name: 'Tom' },
    { email: 'lucia@example.com', country: 'AR', name: 'Lucía' }, { email: 'minji@example.com', country: 'KR', name: 'Minji' },
  ];
  const demoIds: string[] = [];
  for (const d of demo) demoIds.push(await mk(d.email, 'user', d));

  if (!(await one("SELECT 1 FROM payment_orders LIMIT 1"))) {
    const pkg = await one('SELECT * FROM credit_packages ORDER BY price_usd LIMIT 1 OFFSET 1');
    for (const [i, uid] of demoIds.slice(0, 4).entries()) {
      await tx(async (c) => {
        const o = await one(`INSERT INTO payment_orders(user_id, package_id, credits_planned, price_amount, pay_currency, status, np_payment_id, np_status, pay_amount, actually_paid, credits_granted, paid_at, created_at)
                             VALUES ($1,$2,$3,$4,$5,'paid',$6,'finished',$4,$4,$3, now() - ($7 || ' days')::interval, now() - ($7 || ' days')::interval) RETURNING id`,
          [uid, pkg.id, Number(pkg.credits) + Number(pkg.bonus), pkg.price_usd, i % 2 ? 'usdtbsc' : 'usdttrc20', `seed${i}`, String(i * 3 + 1)], c);
        const t = await topup(c, uid, Number(pkg.credits) + Number(pkg.bonus), o!.id, 'Seed top-up');
        await q('UPDATE payment_orders SET credited_txn_id=$2 WHERE id=$1', [o!.id, t], c);
        await grantPromo(c, uid, 30, `signup:${uid}`, 'Welcome bonus (SFW only)');
      });
    }
    // Age verification for Alice (BR) and Tom (GB) so NSFW flows can be demoed
    for (const uid of [demoIds[0], demoIds[3], demoIds[1]]) {
      await q("INSERT INTO age_verifications(user_id, vendor, vendor_ref, method, level, result, verified_at, expires_at) VALUES ($1,'mock',$2,'age_estimation','L2','passed',now(), now() + interval '365 days')", [uid, `seed_${uid}`]);
    }
    await q("INSERT INTO crm_tags(user_id, tag) VALUES ($1,'vip'),($1,'early-adopter'),($2,'early-adopter')", [demoIds[0], demoIds[1]]);
    await q('INSERT INTO crm_notes(user_id, author_id, body, pinned) VALUES ($1,$2,$3,true)', [demoIds[0], staff.support, 'Asked about bulk generation; follow up when P2 batch ships.']);
    const t = await one("INSERT INTO support_tickets(user_id, email, subject, category, priority) VALUES ($1,'tom@example.com','Payment sent on wrong network?','payment','high') RETURNING id", [demoIds[3]]);
    await q("INSERT INTO support_messages(ticket_id, author_id, author_kind, body) VALUES ($1,$2,'user','I think I sent USDT on ERC20 instead of TRC20. Can you help?')", [t.id, demoIds[3]]);
  }

  console.log('\n────────── DEV LOGINS (password: %s) ──────────', DEV_PASSWORD);
  console.log('Staff accounts have TOTP enabled. Add these secrets to an authenticator app (or run `npm run totp -- <secret>`):');
  for (const [e, s] of Object.entries(secrets)) console.log(`  ${e.padEnd(28)} TOTP secret: ${s}`);
  if (!Object.keys(secrets).length) console.log('  (TOTP secrets were printed on the first seed run)');
  console.log('Demo users: alice@example.com (BR, AV passed), kenji@example.com (JP), mei@example.com (TW), tom@example.com (GB, AV passed), lucia@example.com (AR), minji@example.com (KR)');
}

async function galleryImages() {
  if (!(await one("SELECT 1 FROM images WHERE visibility='gallery' LIMIT 1"))) {
    console.log('[seed] gallery images (mock pipeline)…');
    const eth = ['european', 'east_asian_chinese', 'japanese', 'korean', 'southeast_asian', 'south_asian', 'middle_eastern', 'latina', 'african', 'mixed'];
    const outfits: Record<string, [string, string]> = {
      east_asian_chinese: ['east_asian_traditional', 'qipao_red'], japanese: ['japanese_traditional', 'kimono_furisode'], korean: ['korean_traditional', 'hanbok_formal'],
      south_asian: ['south_asian_traditional', 'saree_silk_red'], middle_eastern: ['middle_eastern_traditional', 'kaftan_embroidered'], latina: ['latin_traditional', 'flamenco_dress'],
      african: ['african_traditional', 'ankara_dress'], southeast_asian: ['east_asian_traditional', 'ao_dai'], european: ['modern', 'evening_gown'], mixed: ['modern', 'leather_jacket'],
    };
    const poses = ['standing_relaxed', 'walking', 'hand_on_hip', 'over_shoulder', 'leaning_wall', 'dance_twirl', 'seated_chair'];
    const scenes = ['studio_grey', 'city_street', 'palace_courtyard', 'garden', 'rooftop_night', 'cafe', 'temple_garden'];
    const styles = ['photoreal', 'photoreal', 'anime', 'illustration', 'oil', 'render3d'];
    const views = ['front', 'three_quarter', 'side', 'back'];
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const e = eth[i % eth.length];
      let [sys, item] = outfits[e];
      let rating: 'sfw' | 'suggestive' | 'nsfw' = 'sfw';
      if (!DEMO && i % 7 === 3) { rating = 'suggestive'; sys = 'modern'; item = i % 2 ? 'swimsuit_one_piece' : 'lingerie_lace'; }
      if (!DEMO && i % 11 === 5) { rating = 'nsfw'; sys = 'modern'; item = 'artistic_nude'; }
      const recipe = RecipeSchema.parse({
        identity: { ethnicity: [e], age: 22 + (i * 7) % 30 },
        appearance: { body: ['slim', 'athletic', 'average', 'curvy', 'plus_size'][i % 5], skin_tone: ['fair', 'light', 'medium', 'olive', 'tan', 'medium_brown', 'deep_brown', 'dark'][i % 8], hair: { style: ['long_straight', 'long_wavy', 'bob', 'updo_bun', 'braids', 'afro', 'curly_shoulder'][i % 7], color: ['black', 'dark_brown', 'brown', 'blonde', 'red', 'auburn'][i % 6] }, eyes: 'brown', makeup: 'natural' },
        outfit: { system: sys, items: [item] }, pose: { asset_id: poses[i % poses.length], view: views[i % views.length] },
        scene: { background: scenes[i % scenes.length], lighting: 'soft_studio', lens: '85mm' }, style: styles[i % styles.length], rating,
        output: { count: 1, aspect: i % 3 ? '2:3' : '3:4', resolution: 'standard', seed: 1000 + i }, extra_text: '',
      });
      const compiled = await compileRecipe(recipe, '');
      let png: Buffer = await renderPlaceholder({ width: compiled.width, height: compiled.height, prompt: compiled.prompt, rating }, 1000 + i, 'seed');
      png = writePngText(png, { 'musestudio:mock': '1', 'musestudio:mock-rating': rating, 'musestudio:mock-age': String(recipe.identity.age), 'musestudio:mock-facematch': '0', 'musestudio:mock-csam': '0' });
      const r = await processOutput(png, 'image/png', { userId: null, jobId: null, requested: rating, allowed: ['sfw', 'suggestive', 'nsfw'], provider: 'seed', recipe, visibility: 'gallery' });
      if (r.passed) { n++; if (i < 8) await q('UPDATE images SET is_featured=true WHERE id=$1', [r.imageId]); }
    }
    console.log(`[seed] ${n} gallery images`);
  }
}

main().then(() => pool.end()).then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
