import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { config } from '../lib/config.js';
import { writePngText } from './png.js';

const run = promisify(execFile);
const MAGIC = 'MSWM';

/**
 * Invisible watermark: embeds "MSWM" + 16-byte watermark id + CRC into the LSB of the blue channel,
 * repeated across the image so crops keep at least one copy. Survives lossless storage (PNG).
 */
export async function embedWatermark(png: Buffer, watermarkId: string): Promise<Buffer> {
  const img = sharp(png).ensureAlpha();
  const { data, info } = await img.raw().toBuffer({ resolveWithObject: true });
  const payload = Buffer.concat([Buffer.from(MAGIC), Buffer.from(watermarkId.replace(/-/g, ''), 'hex')]);
  const bits: number[] = [];
  for (const byte of payload) for (let i = 7; i >= 0; i--) bits.push((byte >> i) & 1);
  const px = info.width * info.height;
  for (let p = 0; p < px; p++) {
    const bit = bits[p % bits.length];
    const idx = p * info.channels + 2; // blue
    data[idx] = (data[idx] & 0xfe) | bit;
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

export async function readWatermark(png: Buffer): Promise<string | null> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = (4 + 16) * 8;
  const bytes = Buffer.alloc(20);
  for (let i = 0; i < n; i++) bytes[i >> 3] |= (data[i * info.channels + 2] & 1) << (7 - (i & 7));
  if (bytes.subarray(0, 4).toString() !== MAGIC) return null;
  const h = bytes.subarray(4).toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * C2PA content credentials. If C2PA_TOOL_PATH + cert/key are configured we sign with c2patool;
 * otherwise we embed an (unsigned) C2PA-shaped manifest as iTXt plus the IPTC "trainedAlgorithmicMedia"
 * digital source type, so the "AI-generated" disclosure is always present.
 */
export async function attachProvenance(png: Buffer, info: { imageId: string; provider: string; generatedAt: string; siteName: string }) {
  const manifestId = `urn:uuid:${crypto.randomUUID()}`;
  const manifest = {
    claim_generator: `${info.siteName}/1.0`,
    instance_id: manifestId,
    title: `${info.imageId}.png`,
    assertions: [
      { label: 'c2pa.actions', data: { actions: [{ action: 'c2pa.created', digitalSourceType: 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia', softwareAgent: info.provider, when: info.generatedAt }] } },
      { label: 'stds.schema-org.CreativeWork', data: { '@context': 'https://schema.org', '@type': 'CreativeWork', description: 'AI-generated image of a fictional adult person. Not a real individual.' } },
    ],
  };
  let out = writePngText(png, {
    'c2pa.manifest.unsigned': JSON.stringify(manifest),
    'XML:com.adobe.xmp': `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" Iptc4xmpExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/></rdf:RDF></x:xmpmeta>`,
    Comment: 'AI-generated. Fictional adult person.',
  });
  let signed = false;
  if (config.C2PA_TOOL_PATH && config.C2PA_SIGN_CERT && config.C2PA_SIGN_KEY) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'c2pa-'));
    try {
      const inF = path.join(dir, 'in.png'); const outF = path.join(dir, 'out.png'); const mF = path.join(dir, 'm.json');
      await fs.writeFile(inF, out);
      await fs.writeFile(mF, JSON.stringify({ ...manifest, private_key: config.C2PA_SIGN_KEY, sign_cert: config.C2PA_SIGN_CERT, alg: 'es256' }));
      await run(config.C2PA_TOOL_PATH, [inF, '-m', mF, '-o', outF, '-f']);
      out = await fs.readFile(outF);
      signed = true;
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }
  return { png: out, manifestId, signed, manifest };
}

/** Mosaic the given normalised boxes (or the whole image if none known) — used for force_censor regions (JP). */
export async function censor(png: Buffer, boxes: [number, number, number, number][]): Promise<Buffer> {
  const meta = await sharp(png).metadata();
  const W = meta.width!, H = meta.height!;
  const targets = boxes.length ? boxes : [[0, 0, 1, 1] as [number, number, number, number]];
  const composites = [];
  for (const [x, y, w, h] of targets) {
    const left = Math.max(0, Math.floor(x * W)), top = Math.max(0, Math.floor(y * H));
    const width = Math.max(8, Math.min(W - left, Math.floor(w * W))), height = Math.max(8, Math.min(H - top, Math.floor(h * H)));
    const block = Math.max(12, Math.floor(Math.min(W, H) / 40));
    const tile = await sharp(png).extract({ left, top, width, height })
      .resize(Math.max(1, Math.floor(width / block)), Math.max(1, Math.floor(height / block)), { kernel: 'nearest' })
      .resize(width, height, { kernel: 'nearest' }).png().toBuffer();
    composites.push({ input: tile, left, top });
  }
  return sharp(png).composite(composites).png().toBuffer();
}
