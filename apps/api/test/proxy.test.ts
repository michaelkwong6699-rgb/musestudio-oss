import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// config is parsed at import time, so set the env first and import the module afterwards.
const SECRET = 'test-proxy-secret-0123456789abcdef';
let ctx: typeof import('../src/http/context.js');

const req = (headers: Record<string, string>, remote = '10.0.0.5') =>
  ({ headers, query: {}, cookies: {}, socket: { remoteAddress: remote }, ip: remote }) as any;

beforeAll(async () => {
  process.env.PROXY_SHARED_SECRET = SECRET;
  process.env.GEO_DEV_OVERRIDE = 'false';
  process.env.GEO_DEFAULT_COUNTRY = 'XX';
  vi.resetModules();
  ctx = await import('../src/http/context.js');
});
afterAll(() => {
  delete process.env.PROXY_SHARED_SECRET;
  delete process.env.GEO_DEV_OVERRIDE;
  delete process.env.GEO_DEFAULT_COUNTRY;
});

describe('proxy header trust', () => {
  it('ignores forged geo and IP headers without the proxy secret', () => {
    const r = req({ 'cf-ipcountry': 'US', 'cf-region-code': 'NV', 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' });
    expect(ctx.fromTrustedProxy(r)).toBe(false);
    expect(ctx.resolveGeo(r)).toEqual({ country: 'XX', subdivision: null });
    expect(ctx.clientIp(r)).toBe('10.0.0.5');
  });

  it('ignores a wrong secret', () => {
    const r = req({ 'x-origin-auth': SECRET + 'x', 'cf-ipcountry': 'US', 'cf-connecting-ip': '1.2.3.4' });
    expect(ctx.fromTrustedProxy(r)).toBe(false);
    expect(ctx.resolveGeo(r).country).toBe('XX');
    expect(ctx.clientIp(r)).toBe('10.0.0.5');
  });

  it('believes the headers when the proxy secret matches', () => {
    const r = req({ 'x-origin-auth': SECRET, 'cf-ipcountry': 'gb', 'cf-region-code': 'eng', 'cf-connecting-ip': '1.2.3.4' });
    expect(ctx.fromTrustedProxy(r)).toBe(true);
    expect(ctx.resolveGeo(r)).toEqual({ country: 'GB', subdivision: 'ENG' });
    expect(ctx.clientIp(r)).toBe('1.2.3.4');
  });

  it('falls back to the socket address when a trusted proxy sends a malformed IP', () => {
    const r = req({ 'x-origin-auth': SECRET, 'cf-connecting-ip': 'not-an-ip' });
    expect(ctx.clientIp(r)).toBe('10.0.0.5');
  });
});
