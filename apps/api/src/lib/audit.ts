import { q, type Db, pool } from './db.js';

export async function audit(actorId: string | null | undefined, action: string, target: string | null, diff?: unknown, ip?: string, db: Db = pool) {
  await q('INSERT INTO audit_logs(actor_id, action, target, diff, ip) VALUES ($1,$2,$3,$4,$5)', [actorId ?? null, action, target, diff ? JSON.stringify(diff) : null, ip ?? null], db);
}
