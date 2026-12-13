import { describe, expect, it } from 'vitest';
import { comparePassword, loginGuard, MAX_FAILURES, type GuardStore } from '../src/lib/loginGuard.js';

function memoryStore(): GuardStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k) ?? null,
    incr: async (k) => { const n = Number(m.get(k) ?? 0) + 1; m.set(k, String(n)); return n; },
    expire: async () => 1,
    del: async (k) => (m.delete(k) ? 1 : 0),
    set: async (k, v) => (m.has(k) ? null : (m.set(k, v), 'OK')),
  };
}

describe('login guard', () => {
  it(`locks an account after ${MAX_FAILURES} failures, whatever the casing of the email`, async () => {
    const g = loginGuard(memoryStore());
    for (let i = 0; i < MAX_FAILURES - 1; i++) await g.recordFailure('Alice@Example.com');
    expect(await g.isLocked('alice@example.com')).toBe(false);
    await g.recordFailure('alice@example.com ');
    expect(await g.isLocked('ALICE@example.com')).toBe(true);
    expect(await g.isLocked('bob@example.com')).toBe(false);
  });

  it('clears the count after a successful sign-in', async () => {
    const g = loginGuard(memoryStore());
    for (let i = 0; i < MAX_FAILURES; i++) await g.recordFailure('a@b.co');
    await g.clear('a@b.co');
    expect(await g.isLocked('a@b.co')).toBe(false);
  });

  it('accepts each 2FA code only once per user', async () => {
    const g = loginGuard(memoryStore());
    expect(await g.useTotpOnce('u1', '123456')).toBe(true);
    expect(await g.useTotpOnce('u1', '123456')).toBe(false);
    expect(await g.useTotpOnce('u2', '123456')).toBe(true);
  });

  it('runs a full password comparison even when the account does not exist', async () => {
    const t = Date.now();
    expect(await comparePassword('whatever', null)).toBe(false);
    expect(Date.now() - t).toBeGreaterThan(20); // bcrypt cost 12, not an instant return
  });
});
