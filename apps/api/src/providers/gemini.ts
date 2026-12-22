import type { AdapterFactory, GenerateResult } from './types.js';
import { fetchJson, httpFailure, timeoutResult } from './http.js';

/** Google Gemini image generation ("Nano Banana"). Google's policy forbids sexual content → SFW only. */
export const geminiProvider: AdapterFactory = (cfg) => {
  const model = cfg.config.model ?? 'gemini-2.5-flash-image';
  const base = cfg.config.baseUrl ?? 'https://generativelanguage.googleapis.com/v1beta';
  return {
    key: cfg.key,
    capabilities: () => ({ ...cfg.capabilities, allowsNsfw: false, allowsSuggestive: false }),
    healthCheck: async () => !!cfg.secrets.apiKey,
    async generate(req): Promise<GenerateResult> {
      if (req.rating !== 'sfw') return { status: 'failed', error: { code: 'CAPABILITY', message: 'SFW only', retryable: true } };
      const images: { bytes: Buffer; mime: string }[] = [];
      try {
        for (let i = 0; i < req.count; i++) {
          const r = await fetchJson(`${base}/models/${model}:generateContent`, {
            method: 'POST',
            headers: { 'x-goog-api-key': cfg.secrets.apiKey, 'content-type': 'application/json' },
            body: JSON.stringify({ contents: [{ parts: [{ text: `${req.prompt}. Aspect ${req.width}x${req.height}. Avoid: ${req.negativePrompt ?? ''}` }] }], generationConfig: { responseModalities: ['IMAGE'] } }),
            timeoutMs: req.timeoutMs,
          });
          if (!r.ok) {
            const f = httpFailure(r.status, r.body, (b) => /SAFETY|PROHIBITED|blocked/i.test(JSON.stringify(b)));
            if (f.status === 'failed' && images.length) break; // keep (and charge for) what was already made
            return f;
          }
          const cand = r.body.candidates?.[0];
          if (r.body.promptFeedback?.blockReason || /SAFETY|PROHIBITED/.test(cand?.finishReason ?? '')) {
            return { status: 'rejected_by_provider', error: { code: 'PROVIDER_CONTENT_REFUSAL', message: cand?.finishReason ?? 'blocked', retryable: false } };
          }
          for (const p of cand?.content?.parts ?? []) if (p.inlineData) images.push({ bytes: Buffer.from(p.inlineData.data, 'base64'), mime: p.inlineData.mimeType });
        }
        return images.length ? { status: 'succeeded', images } : { status: 'failed', error: { code: 'NO_IMAGE', message: 'no image returned', retryable: true } };
      } catch (e) { return images.length ? { status: 'succeeded', images } : timeoutResult(e); }
    },
  };
};
