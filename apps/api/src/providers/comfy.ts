import type { AdapterFactory, GenerateResult } from './types.js';
import { fetchJson, timeoutResult } from './http.js';

/**
 * Self-hosted ComfyUI. config: { endpoint: "http://gpu-node:8188", workflow: {...API-format JSON with placeholders} }
 * Placeholders replaced in string values: {{prompt}} {{negative}} {{width}} {{height}} {{seed}} {{count}}.
 * Self-hosting means content responsibility is entirely ours → the safety pipeline is always on (it is, unconditionally).
 */
export const comfyProvider: AdapterFactory = (cfg) => {
  const ep = String(cfg.config.endpoint ?? '').replace(/\/$/, '');
  const fill = (node: any, vars: Record<string, string | number>): any => {
    if (typeof node === 'string') {
      const m = node.match(/^\{\{(\w+)\}\}$/);
      if (m) return vars[m[1]];
      return node.replace(/\{\{(\w+)\}\}/g, (_, k) => String(vars[k] ?? ''));
    }
    if (Array.isArray(node)) return node.map((n) => fill(n, vars));
    if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fill(v, vars)]));
    return node;
  };
  return {
    key: cfg.key,
    capabilities: () => cfg.capabilities,
    async healthCheck() { return !!(await fetchJson(`${ep}/system_stats`, { timeoutMs: 5000 }).catch(() => null))?.ok; },
    async generate(req): Promise<GenerateResult> {
      try {
        const seed = req.seed ?? Math.floor(Math.random() * 2 ** 31);
        const prompt = fill(cfg.config.workflow, { prompt: req.prompt, negative: req.negativePrompt ?? '', width: req.width, height: req.height, seed, count: req.count });
        const sub = await fetchJson(`${ep}/prompt`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ prompt, client_id: req.jobId }), timeoutMs: 15_000 });
        if (!sub.ok) return { status: 'failed', error: { code: `HTTP_${sub.status}`, message: JSON.stringify(sub.body).slice(0, 300), retryable: sub.status >= 500 } };
        const id = sub.body.prompt_id;
        const deadline = Date.now() + req.timeoutMs;
        while (Date.now() < deadline) {
          await new Promise((s) => setTimeout(s, 1500));
          const h = await fetchJson(`${ep}/history/${id}`, { timeoutMs: 10_000 }).catch(() => null); // a hiccup, ask again
          const entry = h?.body?.[id];
          if (!entry) continue;
          const imgs: { bytes: Buffer; mime: string; seed: number }[] = [];
          for (const out of Object.values<any>(entry.outputs ?? {})) {
            for (const im of out.images ?? []) {
              const r = await fetch(`${ep}/view?filename=${encodeURIComponent(im.filename)}&subfolder=${encodeURIComponent(im.subfolder ?? '')}&type=${im.type ?? 'output'}`);
              imgs.push({ bytes: Buffer.from(await r.arrayBuffer()), mime: 'image/png', seed });
            }
          }
          return imgs.length ? { status: 'succeeded', providerJobRef: id, images: imgs } : { status: 'failed', providerJobRef: id, error: { code: 'NO_OUTPUT', message: 'workflow produced no images', retryable: true } };
        }
        return { status: 'failed', providerJobRef: id, error: { code: 'TIMEOUT', message: 'timed out', retryable: true } };
      } catch (e) { return timeoutResult(e); }
    },
  };
};
