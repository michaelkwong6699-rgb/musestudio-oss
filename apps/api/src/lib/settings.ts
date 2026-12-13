import { q, one } from './db.js';

/** Configurable site & legal-entity text (offshore entity location still undecided). */
export const DEFAULT_SETTINGS: Record<string, unknown> = {
  site_name: 'MuseStudio',
  legal_entity_name: '[Company name — pending incorporation]',
  legal_entity_jurisdiction: '[Jurisdiction — pending]',
  legal_entity_address: '[Registered address — pending]',
  legal_entity_reg_no: '[Registration no. — pending]',
  support_email: 'support@musestudio.local',
  legal_email: 'legal@musestudio.local',
  dmca_agent: '[Designated agent — pending]',
  legal_pages_draft: true,
  signup_bonus_credits: 30,
  pricing: { standard: 10, hd: 20, multiview: 30, inpaint: 8, upscale2x: 5, upscale4x: 10, consistency: 5 },
  risk_thresholds: { minor_blocks_24h_suspend: 3, any_blocks_24h_limit: 8 },
};

export async function getSetting<T = any>(key: string): Promise<T> {
  const r = await one<{ value: T }>('SELECT value FROM site_settings WHERE key=$1', [key]);
  return (r?.value ?? DEFAULT_SETTINGS[key]) as T;
}
export async function allSettings(): Promise<Record<string, unknown>> {
  const rows = await q<{ key: string; value: unknown }>('SELECT key, value FROM site_settings');
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) out[r.key] = r.value;
  return out;
}
