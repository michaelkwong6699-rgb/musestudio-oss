/**
 * Demo site (DEMO_MODE): the host may run several copies, each with its own database, and send a visitor's next request
 * to any of them. The session token itself therefore names the throw-away account and is signed with the secret all
 * copies share; a copy that does not know the account yet creates it.
 */
import crypto from 'node:crypto';
import { config } from '../lib/config.js';
import { hmacHex, safeEqualHex, sha256 } from '../lib/crypto.js';
import { one, q, tx } from '../lib/db.js';
import { grantPromo } from './ledger.js';

const DEMO_CREDITS = 500;
const sign = (id: string, exp: string) => hmacHex('sha256', config.SESSION_SECRET, `demo-session:${id}:${exp}`);

export function newDemoToken(hours: number = config.SESSION_TTL_HOURS) {
  const id = crypto.randomUUID(), exp = String(Math.floor(Date.now() / 1000 + hours * 3600));
  return `demo.${id}.${exp}.${sign(id, exp)}`;
}

/** Creates the account and session a valid demo token stands for, if this copy does not have them. False for any other token. */
export async function openDemoAccount(token: string, country: string): Promise<boolean> {
  if (!config.DEMO_MODE) return false;
  const [kind, id, exp, sig] = token.split('.');
  if (kind !== 'demo' || !id || !exp || !sig || !/^[0-9a-f]{64}$/.test(sig) || !safeEqualHex(sign(id, exp), sig) || Number(exp) < Date.now() / 1000) return false;
  await tx(async (c) => {
    const created = await one(
      `INSERT INTO users(id, email, password_hash, birth_year, country_code, email_verified_at, terms_accepted_at, last_ip_country, display_name)
       VALUES ($1,$2,'!',1990,$3, now(), now(), $3, 'Demo') ON CONFLICT DO NOTHING RETURNING id`, [id, `demo-${id.slice(0, 13)}@demo.invalid`, country], c);
    if (!created) return; // known here: signed out or suspended, or another request was a moment faster
    await grantPromo(c, id, DEMO_CREDITS, `signup:${id}`, 'Demo credits');
    await q('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES ($1,$2,to_timestamp($3))', [sha256(token), id, Number(exp)], c);
  });
  return true;
}
