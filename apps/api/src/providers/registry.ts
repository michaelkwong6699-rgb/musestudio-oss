import { q, one } from '../lib/db.js';
import { decrypt } from '../lib/crypto.js';
import type { AdapterFactory, ImageProvider, ProviderCapabilities } from './types.js';
import { mockProvider } from './mock.js';
import { openaiProvider } from './openai.js';
import { geminiProvider } from './gemini.js';
import { replicateProvider } from './replicate.js';
import { falProvider } from './fal.js';
import { comfyProvider } from './comfy.js';
import type { Rating } from '../domain/taxonomy.js';

/** Adapter plugins. Adding an external API = implement ImageProvider + register here + a `providers` row + routing rule. */
export const ADAPTERS: Record<string, AdapterFactory> = {
  mock: mockProvider,
  'openai-image': openaiProvider,
  'gemini-image': geminiProvider,
  replicate: replicateProvider,
  fal: falProvider,
  'comfy-selfhost': comfyProvider,
};
/** Adapters whose upstream policy forbids sexual content: hard-locked to SFW regardless of DB config (PRV-5). */
export const SFW_ONLY_ADAPTERS = new Set(['openai-image', 'gemini-image']);

export interface ProviderRow {
  key: string; adapter: string; display_name: string; enabled: boolean; config: any; secret_enc: string | null;
  capabilities: ProviderCapabilities; cost_per_image_usd: string; markup: string; priority: number; health_ok: boolean; aup_reviewed_at: string | null;
}

export function effectiveCaps(row: ProviderRow): ProviderCapabilities {
  const caps = { ...row.capabilities };
  if (SFW_ONLY_ADAPTERS.has(row.adapter)) { caps.allowsNsfw = false; caps.allowsSuggestive = false; }
  return caps;
}

export function instantiate(row: ProviderRow): ImageProvider {
  const f = ADAPTERS[row.adapter];
  if (!f) throw new Error(`unknown adapter ${row.adapter}`);
  const secrets = row.secret_enc ? JSON.parse(decrypt(row.secret_enc)) : {};
  return f({ key: row.key, config: row.config ?? {}, secrets, capabilities: effectiveCaps(row) });
}

export const getProviderRow = (key: string) => one<ProviderRow>('SELECT * FROM providers WHERE key=$1', [key]);
export const allProviderRows = () => q<ProviderRow>('SELECT * FROM providers ORDER BY priority, key');

export function ratingAllowedBy(caps: ProviderCapabilities, rating: Rating) {
  if (rating === 'nsfw') return caps.allowsNsfw;
  if (rating === 'suggestive') return caps.allowsSuggestive || caps.allowsNsfw;
  return true;
}
