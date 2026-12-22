import sharp from 'sharp';
import { moderation } from './moderation.js';
import { config } from '../lib/config.js';

/**
 * TS-4: pose references must be skeleton / line art, never photos of real people.
 * 1) structural check: line art is mostly flat near-white/near-black, low-saturation pixels with few distinct tones;
 * 2) face detection via the moderation service (when configured) — any real face → reject.
 * Rejected uploads are not stored.
 */
export async function checkPoseUpload(buf: Buffer) {
  const open = () => sharp(buf, { limitInputPixels: 4096 * 4096 });
  // A header can be fine while the pixels are not, so decode everything before trusting the file.
  const pixels = await open().resize(256, 256, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true }).catch(() => null);
  if (!pixels) return { ok: false as const, reason: 'unreadable' };
  const { data, info } = pixels;
  let flat = 0, total = 0;
  const tones = new Set<number>();
  for (let i = 0; i < data.length; i += info.channels) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    if (mx - mn < 40 && (l > 215 || l < 70)) flat++;
    tones.add((r >> 4) << 8 | (g >> 4) << 4 | (b >> 4));
    total++;
  }
  const flatRatio = flat / total;
  const report: Record<string, unknown> = { flatRatio: Number(flatRatio.toFixed(3)), tones: tones.size };
  // Skeleton diagrams may use a handful of coloured limbs; photos have thousands of tones and few flat pixels.
  if (flatRatio < 0.8 || tones.size > 400) return { ok: false as const, reason: 'not_line_art', report };
  const clean = await open().png().toBuffer().catch(() => null); // re-encode, drop metadata
  if (!clean) return { ok: false as const, reason: 'unreadable' };
  if (config.MODERATION_DRIVER !== 'mock') {
    const a = await moderation.analyzeImage(clean, 'image/png');
    report.faces = a.faces.length; report.realPhotoFace = a.realPhotoFace;
    if (a.realPhotoFace) return { ok: false as const, reason: 'real_face', report };
  }
  return { ok: true as const, png: clean, report };
}
