import type { FastifyRequest } from 'fastify';
import net from 'node:net';
import { config } from '../../lib/config.js';
import { forbidden, unauthorized } from '../../lib/errors.js';
import { one } from '../../lib/db.js';
import { clientIp, type SessionUser } from '../../http/context.js';

export type Perm =
  | 'dashboard' | 'users.read' | 'users.write' | 'users.roles' | 'crm' | 'tickets' | 'credits.request' | 'credits.approve'
  | 'orders' | 'pricing' | 'providers' | 'providers.secrets' | 'catalog' | 'moderation' | 'legal' | 'regions' | 'blocklist' | 'audit' | 'settings';

const ROLE_PERMS: Record<string, Perm[]> = {
  moderator: ['dashboard', 'users.read', 'moderation', 'blocklist', 'catalog', 'legal'],
  support: ['dashboard', 'users.read', 'crm', 'tickets', 'credits.request'],
  finance: ['dashboard', 'users.read', 'crm', 'orders', 'pricing', 'credits.request', 'credits.approve'],
  admin: ['dashboard', 'users.read', 'users.write', 'crm', 'tickets', 'credits.request', 'credits.approve', 'orders', 'pricing', 'providers', 'catalog', 'moderation', 'legal', 'regions', 'blocklist', 'audit', 'settings'],
  superadmin: ['dashboard', 'users.read', 'users.write', 'users.roles', 'crm', 'tickets', 'credits.request', 'credits.approve', 'orders', 'pricing', 'providers', 'providers.secrets', 'catalog', 'moderation', 'legal', 'regions', 'blocklist', 'audit', 'settings'],
};
export const permsFor = (role: string) => ROLE_PERMS[role] ?? [];

function ipAllowed(ip: string) {
  const list = config.ADMIN_IP_ALLOWLIST;
  if (!list.length) return true;
  const bl = new net.BlockList();
  for (const e of list) {
    const [addr, bits] = e.split('/');
    const type = net.isIPv6(addr) ? 'ipv6' : 'ipv4';
    if (bits) bl.addSubnet(addr, Number(bits), type); else bl.addAddress(addr, type);
  }
  const clean = ip.replace(/^::ffff:/, '');
  return bl.check(clean, net.isIPv6(clean) ? 'ipv6' : 'ipv4');
}

/** Only a superadmin may restrict, restore or sign out another staff member. */
export async function assertManageable(me: SessionUser, userId: string) {
  const t = await one<{ role: string }>('SELECT role FROM users WHERE id::text=$1', [userId]);
  if (t && t.role !== 'user' && userId !== me.id && me.role !== 'superadmin') throw forbidden('STAFF_ACCOUNT', 'Only a superadmin can change a staff account.');
}

/** RBAC + mandatory 2FA + IP allowlist (dev guide §4.6). */
export function staff(req: FastifyRequest, perm?: Perm, opts: { allowWithout2fa?: boolean } = {}): SessionUser {
  if (!ipAllowed(clientIp(req))) throw forbidden('IP_NOT_ALLOWED', 'Admin access is restricted to allow-listed networks.');
  const u = req.user;
  if (!u) throw unauthorized();
  const perms = permsFor(u.role);
  if (!perms.length) throw forbidden('NOT_STAFF');
  if (config.ADMIN_REQUIRE_2FA && !opts.allowWithout2fa) {
    if (!u.totp_enabled) throw forbidden('2FA_ENROLLMENT_REQUIRED', 'Set up two-factor authentication to use the admin console.');
    if (!u.mfa_passed) throw forbidden('2FA_REQUIRED', 'Sign in again with your 2FA code.');
  }
  if (perm && !perms.includes(perm)) throw forbidden('MISSING_PERMISSION', `Requires ${perm}`);
  return u;
}
