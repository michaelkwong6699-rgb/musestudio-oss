import { afterEach, describe, expect, it, vi } from 'vitest';

const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; vi.resetModules(); });

async function loadConfig(env: Record<string, string>) {
  Object.assign(process.env, env);
  vi.resetModules();
  return import('../src/lib/config.js');
}

describe('config: empty values count as unset', () => {
  it('a blank secret falls back to the dev default instead of becoming ""', async () => {
    const { config } = await loadConfig({ SESSION_SECRET: '', DATA_ENCRYPTION_KEY: '', PROXY_SHARED_SECRET: '' });
    expect(config.SESSION_SECRET.startsWith('dev-')).toBe(true);
    expect(config.DATA_ENCRYPTION_KEY.startsWith('dev-')).toBe(true);
    expect(config.PROXY_SHARED_SECRET).toBeUndefined();
  });

  it('production refuses to start with blank secrets copied from .env.example', async () => {
    const { assertProductionSafety } = await loadConfig({
      NODE_ENV: 'production', SESSION_SECRET: '', DATA_ENCRYPTION_KEY: '', NOWPAYMENTS_IPN_SECRET: '', PROXY_SHARED_SECRET: '',
    });
    expect(() => assertProductionSafety()).toThrow(/SESSION_SECRET must be set[\s\S]*DATA_ENCRYPTION_KEY must be set[\s\S]*PROXY_SHARED_SECRET/);
  });
});
