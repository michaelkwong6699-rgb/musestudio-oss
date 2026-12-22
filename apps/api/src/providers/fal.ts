import type { AdapterFactory, GenerateResult } from './types.js';
import { download, fetchJson, httpFailure, timeoutResult } from './http.js';

/** fal.ai synchronous endpoint (https://fal.run/{model}). config: { model: "fal-ai/flux/dev" } */
export const falProvider: AdapterFactory = (cfg) => ({
  key: cfg.key,
  capabilities: () => cfg.capabilities,
  healthCheck: async () => !!cfg.secrets.apiKey,
  async generate(req): Promise<GenerateResult> {
    try {
      const r = await fetchJson(`https://fal.run/${cfg.config.model}`, {
        method: 'POST',
        headers: { authorization: `Key ${cfg.secrets.apiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          prompt: req.prompt, negative_prompt: req.negativePrompt, image_size: { width: req.width, height: req.height },
          num_images: req.count, seed: req.seed ?? undefined, enable_safety_checker: !cfg.capabilities.allowsNsfw, output_format: 'png',
          ...(cfg.config.extra ?? {}),
        }),
        timeoutMs: req.timeoutMs,
      });
      if (!r.ok) return httpFailure(r.status, r.body, (b) => /nsfw|safety|content[_ -]?(policy|moderation|filter|violation)/i.test(JSON.stringify(b)));
      if ((r.body.has_nsfw_concepts ?? []).some(Boolean) && !cfg.capabilities.allowsNsfw) {
        return { status: 'rejected_by_provider', error: { code: 'PROVIDER_CONTENT_REFUSAL', message: 'nsfw flagged', retryable: false } };
      }
      const images = await Promise.all((r.body.images ?? []).map(async (im: any) => ({ ...(await download(im.url)), url: im.url, seed: r.body.seed })));
      return { status: 'succeeded', images };
    } catch (e) { return timeoutResult(e); }
  },
});
