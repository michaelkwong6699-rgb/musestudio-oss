import sharp from 'sharp';
import crypto from 'node:crypto';
import type { AdapterFactory, GenerateRequest, GenerateResult } from './types.js';
import { writePngText } from '../storage/png.js';

/**
 * Mock provider for local development. Renders an abstract placeholder card (gradient + mannequin silhouette + recipe text).
 * It never renders a realistic person. It embeds machine-readable test labels read by the mock moderation driver,
 * so the safety pipeline can be exercised end-to-end (e.g. config.simulate = 'minor' | 'csam' | 'facematch' | 'reject').
 */
export const mockProvider: AdapterFactory = (cfg) => ({
  key: cfg.key,
  capabilities: () => cfg.capabilities,
  healthCheck: async () => true,
  async generate(req: GenerateRequest): Promise<GenerateResult> {
    const sim = String(cfg.config.simulate ?? '');
    if (sim === 'reject') return { status: 'rejected_by_provider', error: { code: 'PROVIDER_CONTENT_REFUSAL', message: 'mock refusal', retryable: false } };
    if (sim === 'fail') return { status: 'failed', error: { code: 'MOCK_FAIL', message: 'mock failure', retryable: true } };
    await new Promise((r) => setTimeout(r, Number(cfg.config.latencyMs ?? 800)));
    const images = [];
    for (let i = 0; i < req.count; i++) {
      const seed = (req.seed ?? crypto.randomInt(0, 2 ** 31 - 1)) + i;
      const png = await renderPlaceholder(req, seed, cfg.key);
      const labels: Record<string, string> = {
        'musestudio:mock': '1',
        'musestudio:mock-rating': req.rating,
        'musestudio:mock-age': sim === 'minor' ? '15' : String(25 + (seed % 20)),
        'musestudio:mock-facematch': sim === 'facematch' ? '0.97' : '0.05',
        'musestudio:mock-csam': sim === 'csam' ? '1' : '0',
      };
      images.push({ bytes: writePngText(png, labels), mime: 'image/png', seed });
    }
    return { status: 'succeeded', providerJobRef: `mock-${req.jobId}`, images, rawCostUsd: 0 };
  },
});

function hue(seed: number, n: number) { return (seed * 47 + n * 83) % 360; }

export async function renderPlaceholder(req: Pick<GenerateRequest, 'width' | 'height' | 'prompt' | 'rating'>, seed: number, label: string) {
  const W = Math.min(req.width, 768), H = Math.round((Math.min(req.width, 768) * req.height) / req.width);
  const h1 = hue(seed, 1), h2 = hue(seed, 2);
  const words = req.prompt.split(', ').slice(2, 9).join(' · ').replace(/[<&>]/g, '');
  const lines = words.match(/.{1,46}(\s|$)/g)?.slice(0, 4) ?? [];
  const badge = req.rating.toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h1},55%,32%)"/><stop offset="1" stop-color="hsl(${h2},60%,18%)"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="url(#g)"/>
  <g fill="hsla(${h2},80%,85%,0.85)" transform="translate(${W / 2},${H * 0.18}) scale(${H / 900})">
    <ellipse cx="0" cy="0" rx="48" ry="58"/>
    <rect x="-16" y="52" width="32" height="40" rx="10"/>
    <path d="M-95 95 Q0 70 95 95 L120 330 Q60 345 55 330 L60 520 Q0 540 -60 520 L-55 330 Q-60 345 -120 330 Z"/>
    <rect x="-60" y="520" width="45" height="230" rx="20"/><rect x="15" y="520" width="45" height="230" rx="20"/>
  </g>
  <rect x="16" y="16" rx="8" width="${badge.length * 11 + 24}" height="30" fill="rgba(0,0,0,.45)"/>
  <text x="28" y="37" font-family="sans-serif" font-size="16" fill="#fff" font-weight="700">${badge}</text>
  <text x="${W - 16}" y="37" text-anchor="end" font-family="sans-serif" font-size="13" fill="rgba(255,255,255,.7)">MOCK · ${label} · seed ${seed}</text>
  <rect x="0" y="${H - 34 - lines.length * 20}" width="100%" height="${34 + lines.length * 20}" fill="rgba(0,0,0,.45)"/>
  ${lines.map((l, i) => `<text x="16" y="${H - 22 - (lines.length - 1 - i) * 20}" font-family="sans-serif" font-size="14" fill="#fff">${l.trim()}</text>`).join('')}
</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
