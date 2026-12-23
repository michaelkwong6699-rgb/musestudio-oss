import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import bcrypt from 'bcryptjs';
import { checkTotp, generateSecret, keyUri } from '../lib/totp.js';
import QRCode from 'qrcode';
import { one, q, tx } from '../lib/db.js';
import { config, isProd } from '../lib/config.js';
import { sha256, randomToken, encrypt, decrypt } from '../lib/crypto.js';
import { sendMail } from '../lib/mailer.js';
import { audit } from '../lib/audit.js';
import { ApiError, badRequest, forbidden, unauthorized } from '../lib/errors.js';
import { access, createSession, requireUser, SESSION_COOKIE, AGE_COOKIE, hasAgeGate, clientIp } from '../http/context.js';
import { policyFor } from '../domain/policy.js';
import { balances, grantPromo } from '../domain/ledger.js';
import { startVerification, handleAvWebhook, signAvWebhook } from '../domain/ageVerification.js';
import { getSetting } from '../lib/settings.js';
import { redis } from '../lib/redis.js';
import { comparePassword, loginGuard } from '../lib/loginGuard.js';

const STAFF = new Set(['moderator', 'finance', 'support', 'admin', 'superadmin']);
const password = z.string().min(10).max(200);
const DEMO_CREDITS = 500;
const guard = loginGuard(redis);
const tooMany = () => new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Too many failed sign-in attempts. Try again in 15 minutes, or use an email sign-in link.');

async function issueEmailToken(userId: string, purpose: 'verify' | 'magic_login' | 'reset', minutes: number) {
  const token = randomToken();
  await q("INSERT INTO email_tokens(user_id, purpose, token_hash, expires_at) VALUES ($1,$2,$3, now() + ($4 || ' minutes')::interval)", [userId, purpose, sha256(token), String(minutes)]);
  return token;
}
async function consumeEmailToken(token: string, purpose: string) {
  return one<{ user_id: string }>("UPDATE email_tokens SET used_at=now() WHERE token_hash=$1 AND purpose=$2 AND used_at IS NULL AND expires_at > now() RETURNING user_id", [sha256(token), purpose]);
}

export async function mePayload(req: any) {
  const u = requireUser(req);
  const a = await access(req);
  return {
    id: u.id, email: u.email, display_name: u.display_name, role: u.role, status: u.status, locale: u.locale,
    email_verified: !!u.email_verified_at, birth_year_declared: !!u.birth_year, country_code: u.country_code, totp_enabled: u.totp_enabled,
    age_gate: hasAgeGate(req), age_verified: a.ageVerified, nsfw_enabled: u.nsfw_enabled, nsfw_eligible: a.nsfwEligible,
    nsfw_allowed: a.allowed.includes('nsfw'), allowed_ratings: a.allowed, needs: a.needs,
    region: { country: req.geo.country, mode: a.policy.mode, av_required: a.policy.av_required, nsfw_min_level: a.policy.nsfw_min_level, force_censor: a.policy.force_censor, warning_label: a.policy.warning_label },
    credits: await balances(u.id),
  };
}

export async function authRoutes(app: FastifyInstance) {
  const strict = { config: { rateLimit: { max: isProd ? 10 : 200, timeWindow: '1 minute' } } };

  app.post('/auth/register', strict, async (req, reply) => {
    const b = z.object({
      email: z.string().email().max(200), password,
      birth_year: z.number().int().min(1900).max(new Date().getUTCFullYear()),
      country_code: z.string().length(2).toUpperCase(),
      accept_terms: z.literal(true), locale: z.string().max(10).optional(),
    }).parse(req.body);
    const pol = await policyFor(b.country_code);
    if (pol.mode === 'blocked') throw forbidden('REGION_BLOCKED', 'This service is not available in your region.');
    const age = new Date().getUTCFullYear() - b.birth_year - 1;
    if (age < Math.max(18, pol.min_age)) throw forbidden('UNDERAGE', 'You must be an adult to use this service.');
    const exists = await one('SELECT 1 FROM users WHERE email=$1', [b.email]);
    if (exists) throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    const hash = await bcrypt.hash(b.password, 12);
    const u = await one<{ id: string }>(
      `INSERT INTO users(email, password_hash, birth_year, country_code, locale, terms_accepted_at, age_gate_confirmed_at, last_ip_country)
       VALUES ($1,$2,$3,$4,$5, now(), CASE WHEN $6 THEN now() END, $7) ON CONFLICT (email) DO NOTHING RETURNING id`,
      [b.email, hash, b.birth_year, b.country_code, b.locale ?? 'en', hasAgeGate(req), req.geo.country]);
    if (!u) throw new ApiError(409, 'EMAIL_TAKEN', 'An account with this email already exists.'); // registered twice at once
    const token = await issueEmailToken(u.id, 'verify', 60 * 24);
    await sendMail(b.email, 'Verify your email', `Confirm your email: ${config.PUBLIC_BASE_URL}/verify-email?token=${token}`);
    await createSession(reply, req, u!.id);
    return { id: u!.id, email_verification_sent: true, ...(isProd ? {} : { dev_verify_token: token }) };
  });

  /** Demo site only: a throw-away account, so nobody has to leave an email address. */
  app.post('/auth/demo', strict, async (req, reply) => {
    if (!config.DEMO_MODE) throw forbidden();
    const u = (await one<{ id: string }>(
      `INSERT INTO users(email, password_hash, birth_year, country_code, email_verified_at, terms_accepted_at, age_gate_confirmed_at, last_ip_country, display_name)
       VALUES ($1,'!',1990,$2, now(), now(), CASE WHEN $3 THEN now() END, $2, 'Demo') RETURNING id`,
      [`demo-${randomToken().slice(0, 16).toLowerCase()}@demo.invalid`, req.geo.country, hasAgeGate(req)]))!;
    await tx((c) => grantPromo(c, u.id, DEMO_CREDITS, `signup:${u.id}`, 'Demo credits'));
    await createSession(reply, req, u.id);
    return { ok: true };
  });

  app.post('/auth/verify-email', async (req) => {
    const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
    const t = await consumeEmailToken(token, 'verify');
    if (!t) throw badRequest('INVALID_TOKEN', 'Link is invalid or expired');
    const first = await one<{ id: string }>('UPDATE users SET email_verified_at=now() WHERE id=$1 AND email_verified_at IS NULL RETURNING id', [t.user_id]);
    if (first) {
      const bonus = await getSetting<number>('signup_bonus_credits');
      // Signup bonus is SFW-only (enforced in ledger.hold) and granted once per user (unique ref).
      await tx((c) => grantPromo(c, t.user_id, Number(bonus) || 0, `signup:${t.user_id}`, 'Welcome bonus (SFW only)'));
    }
    return { ok: true };
  });

  app.post('/auth/resend-verification', strict, async (req) => {
    const u = requireUser(req);
    if (u.email_verified_at) return { ok: true };
    const token = await issueEmailToken(u.id, 'verify', 60 * 24);
    await sendMail(u.email, 'Verify your email', `Confirm your email: ${config.PUBLIC_BASE_URL}/verify-email?token=${token}`);
    return { ok: true, ...(isProd ? {} : { dev_verify_token: token }) };
  });

  app.post('/auth/login', strict, async (req, reply) => {
    const b = z.object({ email: z.string().email(), password: z.string(), totp: z.string().optional() }).parse(req.body);
    if (await guard.isLocked(b.email)) throw tooMany();
    const u = await one('SELECT * FROM users WHERE email=$1', [b.email]);
    const ok = await comparePassword(b.password, u?.password_hash);
    if (!u || !ok) { await guard.recordFailure(b.email); throw unauthorized('Invalid email or password'); }
    if (['banned', 'deleted'].includes(u.status)) throw forbidden('ACCOUNT_CLOSED', 'This account is closed.');
    if (u.status === 'suspended') throw forbidden('ACCOUNT_SUSPENDED', 'This account is suspended pending review. Contact support.');
    let mfa = false;
    if (u.totp_enabled) {
      if (!b.totp) return reply.code(401).send({ error: { code: 'TOTP_REQUIRED', message: 'Enter your 2FA code' } });
      if (!checkTotp(b.totp, decrypt(u.totp_secret)) || !(await guard.useTotpOnce(u.id, b.totp))) {
        await guard.recordFailure(b.email);
        throw unauthorized('Invalid 2FA code');
      }
      mfa = true;
    }
    await guard.clear(b.email);
    await createSession(reply, req, u.id, { admin: STAFF.has(u.role), mfaPassed: mfa });
    await q('UPDATE users SET last_login_at=now(), last_ip_country=$2, last_ip_subdivision=$3 WHERE id=$1', [u.id, req.geo.country, req.geo.subdivision]);
    if (STAFF.has(u.role)) await audit(u.id, 'staff.login', `user:${u.id}`, { mfa }, clientIp(req));
    return { ok: true, staff: STAFF.has(u.role), needs_2fa_enrollment: STAFF.has(u.role) && config.ADMIN_REQUIRE_2FA && !u.totp_enabled };
  });

  app.post('/auth/magic-link', strict, async (req) => {
    const { email } = z.object({ email: z.string().email() }).parse(req.body);
    const u = await one("SELECT id, role FROM users WHERE email=$1 AND status IN ('active','limited')", [email]);
    // staff must use password + 2FA
    if (u && !STAFF.has(u.role)) {
      const token = await issueEmailToken(u.id, 'magic_login', 15);
      await sendMail(email, 'Your sign-in link', `${config.PUBLIC_BASE_URL}/login/magic?token=${token}`);
      if (!isProd) return { ok: true, dev_token: token };
    }
    return { ok: true };
  });
  app.post('/auth/magic-login', strict, async (req, reply) => {
    const { token } = z.object({ token: z.string() }).parse(req.body);
    const t = await consumeEmailToken(token, 'magic_login');
    if (!t) throw badRequest('INVALID_TOKEN', 'Link is invalid or expired');
    const u = await one("SELECT id, totp_enabled FROM users WHERE id=$1 AND status IN ('active','limited')", [t.user_id]);
    if (!u) throw forbidden('ACCOUNT_RESTRICTED');
    if (u.totp_enabled) throw forbidden('USE_PASSWORD_LOGIN', 'Accounts with 2FA must sign in with password and code.');
    await q('UPDATE users SET email_verified_at=COALESCE(email_verified_at, now()), last_login_at=now() WHERE id=$1', [u.id]);
    await createSession(reply, req, u.id);
    return { ok: true };
  });

  app.post('/auth/logout', async (req, reply) => {
    if (req.user) await q('DELETE FROM sessions WHERE id=$1', [req.user.session_id]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', async (req) => mePayload(req));

  app.patch('/me/preferences', async (req) => {
    const u = requireUser(req);
    const b = z.object({
      nsfw_enabled: z.boolean().optional(), locale: z.string().max(10).optional(), display_name: z.string().max(60).optional(),
      birth_year: z.number().int().min(1900).max(new Date().getUTCFullYear()).optional(),
    }).parse(req.body);
    if (b.birth_year !== undefined) {
      if (u.birth_year) throw badRequest('BIRTH_YEAR_LOCKED', 'Birth year can only be changed by support.');
      if (new Date().getUTCFullYear() - b.birth_year - 1 < 18) throw forbidden('UNDERAGE');
      await q('UPDATE users SET birth_year=$2 WHERE id=$1', [u.id, b.birth_year]);
      u.birth_year = b.birth_year;
      req._access = undefined;
    }
    if (b.nsfw_enabled === true) {
      // Server re-checks every condition (region, AV level, L1, account status) — the toggle alone is never enough.
      const a = await access(req);
      if (!a.nsfwEligible) throw forbidden('NSFW_NOT_ELIGIBLE', 'Adult content requires age verification and is not available in every region.');
    }
    await q('UPDATE users SET nsfw_enabled=COALESCE($2,nsfw_enabled), locale=COALESCE($3,locale), display_name=COALESCE($4,display_name) WHERE id=$1',
      [u.id, b.nsfw_enabled ?? null, b.locale ?? null, b.display_name ?? null]);
    Object.assign(u, { nsfw_enabled: b.nsfw_enabled ?? u.nsfw_enabled });
    req._access = undefined;
    return mePayload(req);
  });

  app.post('/me/age-verification', strict, async (req) => {
    const u = requireUser(req);
    const a = await access(req);
    if (a.policy.mode === 'sfw_only' || a.policy.mode === 'blocked') throw forbidden('NOT_AVAILABLE_IN_REGION', 'Adult content is not offered in your region.');
    const level = z.object({ level: z.enum(['L2', 'L3']).optional() }).parse(req.body ?? {}).level ?? a.policy.nsfw_min_level;
    return startVerification(u.id, level);
  });

  // ── Mock age-verification vendor (dev only): simulates the hosted flow and sends a correctly signed webhook. ──
  app.post('/age-verification/mock/:id/complete', async (req) => {
    if (config.AGE_VERIFICATION_VENDOR !== 'mock' || isProd) throw forbidden();
    const u = requireUser(req);
    const { result } = z.object({ result: z.enum(['passed', 'failed']) }).parse(req.body);
    const row = await one('SELECT id, level FROM age_verifications WHERE id=$1 AND user_id=$2', [(req.params as any).id, u.id]);
    if (!row) throw badRequest('UNKNOWN');
    const raw = JSON.stringify({ reference: row.id, session_id: `mock_${row.id}`, result, method: row.level === 'L3' ? 'id_doc_liveness' : 'age_estimation', level: row.level });
    return handleAvWebhook('mock', raw, signAvWebhook(raw));
  });

  app.post('/webhooks/age-verification/:vendor', async (req) => {
    const vendor = (req.params as any).vendor;
    if (vendor !== config.AGE_VERIFICATION_VENDOR) throw badRequest('UNKNOWN_VENDOR');
    return handleAvWebhook(vendor, req.rawBody ?? '', req.headers['x-signature'] as string | undefined);
  });

  // ── 2FA (TOTP) for any user; mandatory for staff ──
  app.post('/me/2fa/setup', async (req) => {
    const u = requireUser(req);
    if (u.totp_enabled) throw badRequest('ALREADY_ENABLED');
    const secret = generateSecret();
    await q('UPDATE users SET totp_secret=$2 WHERE id=$1', [u.id, encrypt(secret)]);
    const site = await getSetting<string>('site_name');
    const uri = keyUri(u.email, site, secret);
    return { otpauth_url: uri, qr_data_url: await QRCode.toDataURL(uri), secret };
  });
  app.post('/me/2fa/enable', strict, async (req) => {
    const u = requireUser(req);
    const { code } = z.object({ code: z.string().length(6) }).parse(req.body);
    const row = await one('SELECT totp_secret FROM users WHERE id=$1', [u.id]);
    if (!row?.totp_secret || !checkTotp(code, decrypt(row.totp_secret)) || !(await guard.useTotpOnce(u.id, code))) throw badRequest('INVALID_CODE');
    await q('UPDATE users SET totp_enabled=true WHERE id=$1', [u.id]);
    await q('UPDATE sessions SET mfa_passed=true WHERE id=$1', [u.session_id]);
    await audit(u.id, '2fa.enabled', `user:${u.id}`, null, clientIp(req));
    return { ok: true };
  });

  // ── GDPR-style export & deletion (ACC-6) ──
  app.get('/me/export', async (req) => {
    const u = requireUser(req);
    const [user, orders, jobs, chars, ledger, tickets, avs] = await Promise.all([
      one('SELECT id, email, display_name, country_code, locale, birth_year, created_at, nsfw_enabled FROM users WHERE id=$1', [u.id]),
      q('SELECT id, price_amount, pay_currency, status, credits_granted, created_at FROM payment_orders WHERE user_id=$1', [u.id]),
      q('SELECT id, recipe, rating, status, credits_cost, created_at FROM generation_jobs WHERE user_id=$1', [u.id]),
      q('SELECT id, name, recipe, created_at FROM characters WHERE user_id=$1', [u.id]),
      q(`SELECT t.type, e.amount, t.memo, t.created_at FROM credit_entries e JOIN credit_transactions t ON t.id=e.txn_id JOIN credit_accounts a ON a.id=e.account_id WHERE a.owner_id=$1`, [u.id]),
      q('SELECT id, subject, status, created_at FROM support_tickets WHERE user_id=$1', [u.id]),
      q('SELECT vendor, method, level, result, verified_at FROM age_verifications WHERE user_id=$1', [u.id]),
    ]);
    return { exported_at: new Date().toISOString(), user, orders, generations: jobs, characters: chars, ledger, tickets, age_verifications: avs };
  });
  app.delete('/me', async (req, reply) => {
    const u = requireUser(req);
    const { confirm } = z.object({ confirm: z.literal('DELETE') }).parse(req.body ?? {});
    await q("UPDATE users SET status='deleted', deleted_at=now(), nsfw_enabled=false WHERE id=$1", [u.id]);
    await q("UPDATE images SET visibility='private' WHERE user_id=$1", [u.id]);
    await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
    await audit(u.id, 'account.deleted', `user:${u.id}`, { confirm });
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    reply.clearCookie(AGE_COOKIE, { path: '/' });
    return { ok: true, purge_after_days: 30 };
  });
}
