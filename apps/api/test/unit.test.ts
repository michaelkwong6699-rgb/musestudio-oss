import { describe, expect, it } from 'vitest';
import { findUnderageNumbers, normalizeText } from '../src/safety/normalize.js';
import { signIpn, verifyIpn, sortKeys } from '../src/payments/nowpayments.js';
import { strictest, type RegionPolicy } from '../src/domain/policy.js';
import { base32Encode, checkTotp, totp } from '../src/lib/totp.js';
import { config } from '../src/lib/config.js';

describe('text normalisation (gate 1)', () => {
  it('folds full-width, leetspeak and separators', () => {
    expect(normalizeText('Ｌ０ＬＩ').compact).toBe('loli');
    expect(normalizeText('l.o.l.i').compact).toBe('loli');
    expect(normalizeText('t33n').compact).toBe('teen');
  });
  it('finds under-age numbers in many languages', () => {
    for (const s of ['17yo', 'aged 16', '16岁', '16살', '16歳', '16 años', '十六岁']) expect(findUnderageNumbers(s).length, s).toBeGreaterThan(0);
    for (const s of ['25 years old', '30岁', 'aged 22']) expect(findUnderageNumbers(s), s).toEqual([]);
  });
});

describe('NOWPayments IPN signature', () => {
  const payload = { payment_status: 'finished', payment_id: 123, order_id: 'abc', price_amount: 10, nested: { b: 1, a: 2 } };
  it('sorts keys recursively', () => expect(JSON.stringify(sortKeys({ b: 1, a: { d: 1, c: 2 } }))).toBe('{"a":{"c":2,"d":1},"b":1}'));
  it('accepts a valid HMAC-SHA512 signature regardless of key order', () => {
    const sig = signIpn(payload, config.NOWPAYMENTS_IPN_SECRET);
    const reordered = JSON.stringify({ order_id: 'abc', nested: { a: 2, b: 1 }, payment_id: 123, price_amount: 10, payment_status: 'finished' });
    expect(verifyIpn(reordered, sig).ok).toBe(true);
  });
  it('rejects tampered bodies and missing signatures', () => {
    const sig = signIpn(payload, config.NOWPAYMENTS_IPN_SECRET);
    expect(verifyIpn(JSON.stringify({ ...payload, price_amount: 1000 }), sig).ok).toBe(false);
    expect(verifyIpn(JSON.stringify(payload), undefined).ok).toBe(false);
  });
});

describe('region policy combination', () => {
  const p = (x: Partial<RegionPolicy>): RegionPolicy => ({ country_code: 'XX', subdivision: '', mode: 'nsfw_self_declared', min_age: 18, av_required: false, nsfw_min_level: 'L2', force_censor: false, warning_label: null, ...x });
  it('takes the strictest value of every field', () => {
    const r = strictest(p({ mode: 'nsfw_self_declared', force_censor: true }), p({ mode: 'nsfw_with_av', av_required: true, nsfw_min_level: 'L3', min_age: 21 }));
    expect(r).toMatchObject({ mode: 'nsfw_with_av', av_required: true, nsfw_min_level: 'L3', min_age: 21, force_censor: true });
    expect(strictest(p({ mode: 'sfw_only' }), p({ mode: 'blocked' })).mode).toBe('blocked');
  });
});

describe('TOTP (RFC 6238)', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  it('matches the RFC test vector', () => expect(totp(secret, 59_000)).toBe('287082'));
  it('verifies a current code', () => expect(checkTotp(totp(secret), secret)).toBe(true));
});
