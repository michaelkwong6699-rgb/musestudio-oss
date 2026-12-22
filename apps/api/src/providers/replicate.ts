import type { AdapterFactory, GenerateResult } from './types.js';
import { download, fetchJson, httpFailure, timeoutResult } from './http.js';

/**
 * Replicate predictions API. config: { model: "owner/name", inputMap?: {...extra input} }.
 * allowsNsfw must be set per model only after checking the model licence and Replicate's AUP (T&S §9).
 */
export const replicateProvider: AdapterFactory = (cfg) => {
  const auth = { authorization: `Bearer ${cfg.secrets.apiToken}`, 'content-type': 'application/json' };
  const toResult = async (p: any): Promise<GenerateResult> => {
    if (p.status === 'succeeded') {
      const urls: string[] = Array.isArray(p.output) ? p.output : [p.output];
      const images = await Promise.all(urls.map(async (u) => ({ ...(await download(u)), url: u })));
      return { status: 'succeeded', providerJobRef: p.id, images };
    }
    if (p.status === 'failed' || p.status === 'canceled') {
      const nsfw = /nsfw|safety/i.test(String(p.error ?? ''));
      return { status: nsfw ? 'rejected_by_provider' : 'failed', providerJobRef: p.id, error: { code: nsfw ? 'PROVIDER_CONTENT_REFUSAL' : 'PREDICTION_FAILED', message: String(p.error), retryable: !nsfw } };
    }
    return { status: 'pending', providerJobRef: p.id };
  };
  const self = {
    key: cfg.key,
    capabilities: () => cfg.capabilities,
    healthCheck: async () => !!cfg.secrets.apiToken,
    async poll(ref: string) {
      const r = await fetchJson(`https://api.replicate.com/v1/predictions/${ref}`, { headers: auth, timeoutMs: 20_000 });
      return r.ok ? toResult(r.body) : httpFailure(r.status, r.body, () => false);
    },
    async generate(req: any): Promise<GenerateResult> {
      try {
        const input = {
          prompt: req.prompt, negative_prompt: req.negativePrompt, width: req.width, height: req.height,
          num_outputs: req.count, seed: req.seed ?? undefined, output_format: 'png',
          disable_safety_checker: false, ...(cfg.config.inputMap ?? {}),
        };
        const r = await fetchJson(`https://api.replicate.com/v1/models/${cfg.config.model}/predictions`, {
          method: 'POST', headers: { ...auth, prefer: 'wait=60' }, body: JSON.stringify({ input }), timeoutMs: req.timeoutMs,
        });
        if (!r.ok) return httpFailure(r.status, r.body, (b) => /nsfw|safety/i.test(JSON.stringify(b)));
        let res = await toResult(r.body);
        const deadline = Date.now() + req.timeoutMs;
        while (res.status === 'pending' && Date.now() < deadline) {
          await new Promise((s) => setTimeout(s, 2000));
          const next: GenerateResult = await self.poll(res.providerJobRef!).catch(timeoutResult);
          // A failed status request says nothing about the prediction itself: keep waiting for it.
          if (next.providerJobRef || !next.error?.retryable) res = next;
        }
        return res.status === 'pending' ? { ...res, status: 'failed', error: { code: 'TIMEOUT', message: 'timed out', retryable: true } } : res;
      } catch (e) { return timeoutResult(e); }
    },
  };
  return self;
};
