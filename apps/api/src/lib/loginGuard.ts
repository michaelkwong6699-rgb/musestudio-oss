import bcrypt from 'bcryptjs';
import { sha256 } from './crypto.js';

/** The few Redis commands used here, so tests can pass an in-memory stand-in. */
export interface GuardStore {
  get(key: string): Promise<string | null>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  del(key: string): Promise<number>;
  set(key: string, value: string, ex: 'EX', seconds: number, nx: 'NX'): Promise<'OK' | null>;
}

export const MAX_FAILURES = 10;
export const LOCK_SECONDS = 15 * 60;
const failKey = (email: string) => `auth:fail:${sha256(email.trim().toLowerCase())}`;

/**
 * Per-account brute-force guard. The per-IP rate limit alone does not stop an attacker who rotates IPs,
 * so failed passwords / 2FA codes are also counted per account: MAX_FAILURES within LOCK_SECONDS locks
 * password sign-in for that account until the window passes.
 */
export function loginGuard(store: GuardStore) {
  return {
    async isLocked(email: string) {
      return Number(await store.get(failKey(email)) ?? 0) >= MAX_FAILURES;
    },
    async recordFailure(email: string) {
      const n = await store.incr(failKey(email));
      if (n === 1) await store.expire(failKey(email), LOCK_SECONDS);
      return n;
    },
    async clear(email: string) {
      await store.del(failKey(email));
    },
    /** A TOTP code is accepted once per user. Returns false when this code was already used. */
    async useTotpOnce(userId: string, code: string) {
      // The code stays valid for up to ±1 step (90 s); remember it a little longer than that.
      return (await store.set(`auth:totp:${userId}:${code}`, '1', 'EX', 120, 'NX')) === 'OK';
    },
  };
}

// Compared against when the email does not exist, so a missing account takes as long as a wrong password.
let dummy: string | null = null;
export async function comparePassword(plain: string, hash: string | null | undefined) {
  if (hash) return bcrypt.compare(plain, hash);
  dummy ??= await bcrypt.hash('no-such-account', 12);
  await bcrypt.compare(plain, dummy);
  return false;
}
