import type { FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'node:crypto';
import net from 'node:net';
import { one, q } from '../lib/db.js';
import { config, isProd } from '../lib/config.js';
import { sha256, randomToken } from '../lib/crypto.js';
import { openDemoAccount } from '../domain/demo.js';
import { computeAccess, type Access } from '../domain/policy.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export const SESSION_COOKIE = 'ms_sess';
export const AGE_COOKIE = 'age_gate';

export interface SessionUser {
  id: string; email: string; role: string; status: string; birth_year: number | null; nsfw_enabled: boolean; country_code: string | null;
  email_verified_at: string | null; totp_enabled: boolean; display_name: string | null; locale: string; age_gate_confirmed_at: string | null;
  session_id: string; mfa_passed: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    rawBody?: string;
    geo: { country: string; subdivision: string | null };
    user: SessionUser | null;
    _access?: Access;
  }
}

/**
 * True when the request came through our own CDN / reverse proxy, which proves it by sending
 * PROXY_SECRET_HEADER = PROXY_SHARED_SECRET. Only then are cf-* / geo headers believed.
 * Without a configured secret this is true in development only (production refuses to start without one).
 */
export function fromTrustedProxy(req: FastifyRequest): boolean {
  // The demo runs web and API in one container: only its own web server can reach the API over loopback, and the
  // hosting platform overwrites its geo / IP headers on every request that comes in from outside.
  if (config.DEMO_MODE) return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '');
  const secret = config.PROXY_SHARED_SECRET;
  if (!secret) return !isProd;
  const got = req.headers[config.PROXY_SECRET_HEADER.toLowerCase()];
  if (typeof got !== 'string') return false;
  // Compare digests so neither the length nor the content of the secret leaks through timing.
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(got).digest(), crypto.createHash('sha256').update(secret).digest());
}

const header1 = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

export function clientIp(req: FastifyRequest) {
  if (fromTrustedProxy(req)) {
    const ip = header1(req.headers[config.CLIENT_IP_HEADER.toLowerCase()]) ?? header1(req.headers['x-forwarded-for'])?.split(',')[0]?.trim();
    if (ip && net.isIP(ip)) return ip;
  }
  return req.socket.remoteAddress ?? req.ip;
}

export function resolveGeo(req: FastifyRequest) {
  const trusted = fromTrustedProxy(req);
  let country = (trusted ? String(header1(req.headers[config.GEO_COUNTRY_HEADER.toLowerCase()]) ?? '').toUpperCase() : '') || config.GEO_DEFAULT_COUNTRY;
  let subdivision = trusted ? header1(req.headers[config.GEO_SUBDIVISION_HEADER.toLowerCase()])?.toUpperCase() ?? null : null;
  if (!isProd && config.GEO_DEV_OVERRIDE) {
    const qc = (req.query as any)?.__country || req.headers['x-dev-country'] || req.cookies?.dev_country;
    if (qc) { const [c, s] = String(qc).toUpperCase().split('-'); country = c; subdivision = s ?? null; }
  }
  return { country: country.slice(0, 2), subdivision };
}

const findSession = (tok: string) => one<SessionUser>(
    `SELECT u.id, u.email, u.role, u.status, u.birth_year, u.nsfw_enabled, u.country_code, u.email_verified_at, u.totp_enabled, u.display_name, u.locale,
            u.age_gate_confirmed_at, s.id AS session_id, s.mfa_passed
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash=$1 AND s.expires_at > now() AND u.status NOT IN ('banned','deleted','suspended')`, [sha256(tok)]);

export async function loadSession(req: FastifyRequest): Promise<SessionUser | null> {
  const tok = req.cookies?.[SESSION_COOKIE];
  if (!tok) return null;
  return (await findSession(tok)) ?? ((await openDemoAccount(tok, req.geo.country)) ? (await findSession(tok)) ?? null : null);
}

export async function createSession(reply: FastifyReply, req: FastifyRequest, userId: string, opts: { admin?: boolean; mfaPassed?: boolean } = {}) {
  const token = randomToken();
  const hours = opts.admin ? config.ADMIN_SESSION_TTL_HOURS : config.SESSION_TTL_HOURS;
  await q("INSERT INTO sessions(token_hash, user_id, mfa_passed, ip, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval)",
    [sha256(token), userId, !!opts.mfaPassed, clientIp(req), String(req.headers['user-agent'] ?? '').slice(0, 300), String(hours)]);
  setSessionCookie(reply, token, hours);
}

export function setSessionCookie(reply: FastifyReply, token: string, hours: number) {
  reply.setCookie(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', secure: isProd, maxAge: hours * 3600 });
}

export async function access(req: FastifyRequest): Promise<Access> {
  if (!req._access) req._access = await computeAccess(req.user, req.geo.country, req.geo.subdivision);
  return req._access;
}

export function requireUser(req: FastifyRequest): SessionUser {
  if (!req.user) throw unauthorized();
  return req.user;
}

export function hasAgeGate(req: FastifyRequest) {
  return req.cookies?.[AGE_COOKIE] === '1' || !!req.user?.age_gate_confirmed_at;
}
export function requireAgeGate(req: FastifyRequest) {
  if (!hasAgeGate(req)) throw forbidden('AGE_GATE_REQUIRED', 'Please confirm you are an adult first.');
}

/** Normalise idempotency key header. */
export const idemKey = (req: FastifyRequest) => {
  const k = req.headers['idempotency-key'];
  return typeof k === 'string' && k.length <= 100 ? k : null;
};
