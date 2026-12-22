import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpFailure } from '../src/providers/http.js';
import { falProvider } from '../src/providers/fal.js';
import { geminiProvider } from '../src/providers/gemini.js';
import { replicateProvider } from '../src/providers/replicate.js';
import { comfyProvider } from '../src/providers/comfy.js';

const cfg: any = { key: 't', config: { model: 'a/b', endpoint: 'http://gpu', workflow: {} }, secrets: { apiKey: 'k', apiToken: 'k' }, capabilities: { allowsNsfw: false } };
const req: any = { jobId: 'j', prompt: 'p', width: 64, height: 96, count: 2, rating: 'sfw', timeoutMs: 20_000 };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const queue = (...r: (() => Response)[]) => vi.stubGlobal('fetch', vi.fn(async () => { const f = r.shift(); if (!f) throw new Error('unexpected request'); return f(); }));
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('provider failures', () => {
  it('does not blame the user for an outage or a bad key', () => {
    const always = () => true;
    for (const s of [401, 402, 404, 408, 429, 500, 502, 503]) expect(httpFailure(s, {}, always).status, String(s)).toBe('failed');
    for (const s of [400, 403, 422]) expect(httpFailure(s, {}, always).status, String(s)).toBe('rejected_by_provider');
  });
  it('fal: a request error that merely mentions "content" is not a content refusal', async () => {
    queue(() => json({ detail: 'invalid content-type' }, 400));
    expect((await falProvider(cfg).generate(req)).status).toBe('failed');
    queue(() => json({ detail: [{ type: 'content_policy_violation' }] }, 422));
    expect((await falProvider(cfg).generate(req)).status).toBe('rejected_by_provider');
  });
  it('gemini: keeps the pictures already made when a later one fails', async () => {
    queue(() => json({ candidates: [{ content: { parts: [{ inlineData: { data: 'aGk=', mimeType: 'image/png' } }] } }] }), () => json({}, 503));
    const r = await geminiProvider(cfg).generate(req);
    expect([r.status, r.images?.length]).toEqual(['succeeded', 1]);
  });
  it('replicate: a hiccup while waiting does not throw the paid job away', async () => {
    vi.useFakeTimers();
    queue(() => json({ id: 'x', status: 'processing' }), () => json({}, 502), () => { throw new Error('reset'); },
      () => json({ id: 'x', status: 'succeeded', output: ['http://img/1'] }), () => new Response('img'));
    const p = replicateProvider(cfg).generate(req); await vi.advanceTimersByTimeAsync(10_000);
    expect((await p).status).toBe('succeeded');
  });
  it('comfy: a hiccup while waiting does not throw the job away', async () => {
    vi.useFakeTimers();
    queue(() => json({ prompt_id: 'x' }), () => { throw new Error('reset'); }, () => json({ x: { outputs: { 1: { images: [{ filename: 'a' }] } } } }), () => new Response('img'));
    const p = comfyProvider(cfg).generate(req); await vi.advanceTimersByTimeAsync(10_000);
    expect((await p).status).toBe('succeeded');
  });
});
