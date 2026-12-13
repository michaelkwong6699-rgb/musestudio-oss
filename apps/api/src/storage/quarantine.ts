import type { PoolClient } from 'pg';
import { q } from '../lib/db.js';
import { storage } from './storage.js';

const keys = (r: any) => [r.storage_key, r.thumb_key, r.censored_key].filter(Boolean) as string[];

/**
 * Quarantine images: move every stored variant (original, thumbnail, censored) to the isolated quarantine bucket,
 * so no signed URL — even one issued minutes ago — can serve them, then mark them quarantined/private.
 * `where` is a SQL condition on `images` using $1.. for `params`.
 */
export async function quarantineImages(c: PoolClient | undefined, where: string, params: unknown[]): Promise<number> {
  const rows = await q(`SELECT id, storage_key, thumb_key, censored_key FROM images WHERE (${where}) AND status <> 'quarantined' FOR UPDATE`, params, c);
  for (const r of rows) {
    for (const k of keys(r)) await storage.move('main', 'quarantine', k).catch((e) => console.warn('[quarantine] move failed', k, (e as Error).message));
    await q("UPDATE images SET status='quarantined', visibility='private' WHERE id=$1", [r.id], c);
  }
  return rows.length;
}

/** Reverse of quarantineImages for one image (moderator "restore"). */
export async function releaseImage(c: PoolClient | undefined, id: string) {
  const r = await q("SELECT id, storage_key, thumb_key, censored_key, status FROM images WHERE id::text=$1 FOR UPDATE", [id], c);
  if (!r[0]) return;
  if (r[0].status === 'quarantined') for (const k of keys(r[0])) await storage.move('quarantine', 'main', k).catch((e) => console.warn('[quarantine] move failed', k, (e as Error).message));
  await q("UPDATE images SET status='visible' WHERE id=$1", [r[0].id], c);
}
