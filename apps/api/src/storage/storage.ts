import fs from 'node:fs/promises';
import path from 'node:path';
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, CopyObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../lib/config.js';
import { hmacHex, safeEqualHex } from '../lib/crypto.js';

/** Buckets: 'public' (gallery & user images, always served via short-lived signed URLs) and 'quarantine' (T&S/legal only). */
export type Bucket = 'main' | 'quarantine';

export interface Storage {
  put(bucket: Bucket, key: string, body: Buffer, mime: string): Promise<void>;
  get(bucket: Bucket, key: string): Promise<Buffer>;
  del(bucket: Bucket, key: string): Promise<void>;
  move(from: Bucket, to: Bucket, key: string): Promise<void>;
  signedUrl(bucket: Bucket, key: string, ttlSec?: number): Promise<string>;
}

/**
 * Start of the current half-lifetime. Links made in the same window are identical, so a browser can reuse
 * a picture it already has; every link still works for at least half the lifetime and never for longer than it.
 */
const windowStart = (ttl: number) => { const step = Math.max(1, Math.floor(ttl / 2)); return Math.floor(Date.now() / 1000 / step) * step; };

class LocalStorage implements Storage {
  root = path.resolve(config.STORAGE_LOCAL_DIR);
  private p(b: Bucket, k: string) {
    const full = path.resolve(this.root, b, k);
    if (!full.startsWith(path.resolve(this.root, b) + path.sep)) throw new Error('bad key');
    return full;
  }
  async put(b: Bucket, k: string, body: Buffer) { const f = this.p(b, k); await fs.mkdir(path.dirname(f), { recursive: true }); await fs.writeFile(f, body); }
  async get(b: Bucket, k: string) { return fs.readFile(this.p(b, k)); }
  async del(b: Bucket, k: string) { await fs.rm(this.p(b, k), { force: true }); }
  async move(a: Bucket, b: Bucket, k: string) { const buf = await this.get(a, k); await this.put(b, k, buf); await this.del(a, k); }
  async signedUrl(b: Bucket, k: string, ttl = config.SIGNED_URL_TTL_SEC) {
    if (b !== 'main') throw new Error('quarantine objects are never served by URL');
    const exp = windowStart(ttl) + ttl;
    const sig = hmacHex('sha256', config.SESSION_SECRET, `${k}:${exp}`);
    return `${config.API_PUBLIC_URL}/files/${encodeURIComponent(k)}?exp=${exp}&sig=${sig}`;
  }
}

export function verifyLocalSignature(key: string, exp: string, sig: string) {
  if (Number(exp) < Date.now() / 1000) return false;
  return safeEqualHex(hmacHex('sha256', config.SESSION_SECRET, `${key}:${exp}`), sig);
}

class S3Storage implements Storage {
  client = new S3Client({
    endpoint: config.S3_ENDPOINT, region: config.S3_REGION, forcePathStyle: true,
    credentials: { accessKeyId: config.S3_KEY ?? '', secretAccessKey: config.S3_SECRET ?? '' },
  });
  private bucket(b: Bucket) { return b === 'main' ? config.S3_BUCKET! : (config.S3_QUARANTINE_BUCKET ?? `${config.S3_BUCKET}-quarantine`); }
  async put(b: Bucket, k: string, body: Buffer, mime: string) { await this.client.send(new PutObjectCommand({ Bucket: this.bucket(b), Key: k, Body: body, ContentType: mime })); }
  async get(b: Bucket, k: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.bucket(b), Key: k }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async del(b: Bucket, k: string) { await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket(b), Key: k })); }
  async move(a: Bucket, b: Bucket, k: string) {
    await this.client.send(new CopyObjectCommand({ Bucket: this.bucket(b), Key: k, CopySource: `${this.bucket(a)}/${k}` }));
    await this.del(a, k);
  }
  async signedUrl(b: Bucket, k: string, ttl = config.SIGNED_URL_TTL_SEC) {
    if (b !== 'main') throw new Error('quarantine objects are never served by URL');
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket(b), Key: k }), { expiresIn: ttl, signingDate: new Date(windowStart(ttl) * 1000) });
  }
}

export const storage: Storage = config.STORAGE_DRIVER === 's3' ? new S3Storage() : new LocalStorage();
