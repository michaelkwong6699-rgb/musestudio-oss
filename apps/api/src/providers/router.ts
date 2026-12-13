import { q } from '../lib/db.js';
import { allProviderRows, effectiveCaps, ratingAllowedBy, type ProviderRow } from './registry.js';
import type { Rating } from '../domain/taxonomy.js';

export interface RouteInput { ethnicity: string[]; style: string; rating: Rating; resolution: number; aspect: string; needsReference?: boolean }
export interface RouteDecision { rule: string | null; candidates: ProviderRow[]; skipped: { key: string; reason: string }[] }

type Rule = { id: string; name: string; priority: number; match: any; provider_key: string; fallback_keys: string[] };

export function ruleMatches(match: any, r: RouteInput) {
  if (match.ethnicity_any && !r.ethnicity.some((e) => match.ethnicity_any.includes(e))) return false;
  if (match.style && !match.style.includes(r.style)) return false;
  if (match.rating && !match.rating.includes(r.rating)) return false;
  if (match.min_resolution && r.resolution < match.min_resolution) return false;
  return true;
}

/** Dev guide §8.3 routing. */
export async function route(input: RouteInput): Promise<RouteDecision> {
  const rules = await q<Rule>('SELECT * FROM routing_rules WHERE enabled ORDER BY priority, created_at');
  const rows = await allProviderRows();
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const rule = rules.find((ru) => ruleMatches(ru.match ?? {}, input));
  const keys = rule ? [rule.provider_key, ...rule.fallback_keys] : rows.filter((r) => r.enabled).map((r) => r.key);
  const candidates: ProviderRow[] = [];
  const skipped: { key: string; reason: string }[] = [];
  for (const k of [...new Set(keys)]) {
    const row = byKey.get(k);
    if (!row) { skipped.push({ key: k, reason: 'missing' }); continue; }
    const caps = effectiveCaps(row);
    if (!row.enabled) skipped.push({ key: k, reason: 'disabled' });
    else if (!row.health_ok) skipped.push({ key: k, reason: 'unhealthy' });
    else if (!ratingAllowedBy(caps, input.rating)) skipped.push({ key: k, reason: `rating ${input.rating} not allowed by provider policy` });
    else if (caps.maxResolution < input.resolution) skipped.push({ key: k, reason: 'resolution' });
    else if (input.needsReference && !caps.supportsReferenceImage) skipped.push({ key: k, reason: 'reference image unsupported' });
    else candidates.push(row);
  }
  return { rule: rule?.name ?? null, candidates, skipped };
}
