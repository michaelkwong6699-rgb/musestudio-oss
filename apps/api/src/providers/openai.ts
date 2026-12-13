import type { AdapterFactory, GenerateResult } from './types.js';
import { fetchJson, httpFailure, timeoutResult } from './http.js';

/** OpenAI Images API (gpt-image-1 family). Its usage policy forbids sexual content → SFW only (enforced by router too). */
export const openaiProvider: AdapterFactory = (cfg) => {
  const base = cfg.config.baseUrl ?? 'https://api.openai.com/v1';
  const model = cfg.config.model ?? 'gpt-image-1';
  const size = (w: number, h: number) => (w === h ? '1024x1024' : w > h ? '1536x1024' : '1024x1536');
  return {
    key: cfg.key,
    capabilities: () => ({ ...cfg.capabilities, allowsNsfw: false, allowsSuggestive: false }),
    async healthCheck() {
      const r = await fetchJson(`${base}/models/${model}`, { headers: { authorization: `Bearer ${cfg.secrets.apiKey}` }, timeoutMs: 10_000 }).catch(() => null);
      return !!r?.ok;
    },
    async generate(req): Promise<GenerateResult> {
      if (req.rating !== 'sfw') return { status: 'failed', error: { code: 'CAPABILITY', message: 'SFW only', retryable: true } };
      try {
        const r = await fetchJson(`${base}/images/generations`, {
          method: 'POST',
          headers: { authorization: `Bearer ${cfg.secrets.apiKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, prompt: `${req.prompt}. Avoid: ${req.negativePrompt ?? ''}`, n: req.count, size: size(req.width, req.height), moderation: 'auto' }),
          timeoutMs: req.timeoutMs,
        });
        if (!r.ok) return httpFailure(r.status, r.body, (b) => /moderation|safety|content_policy/i.test(JSON.stringify(b?.error ?? '')));
        return { status: 'succeeded', images: (r.body.data ?? []).map((d: any) => ({ bytes: Buffer.from(d.b64_json, 'base64'), mime: 'image/png' })) };
      } catch (e) { return timeoutResult(e); }
    },
  };
};
