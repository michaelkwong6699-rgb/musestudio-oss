import { one, q } from '../lib/db.js';
import { config } from '../lib/config.js';
import type { Rating } from './taxonomy.js';

export type Mode = 'blocked' | 'sfw_only' | 'nsfw_with_av' | 'nsfw_self_declared';
export interface RegionPolicy {
  country_code: string; subdivision: string; mode: Mode; min_age: number; av_required: boolean;
  nsfw_min_level: 'L2' | 'L3'; force_censor: boolean; warning_label: string | null;
}
const STRICTNESS: Mode[] = ['nsfw_self_declared', 'nsfw_with_av', 'sfw_only', 'blocked'];
const DEFAULT_POLICY = (cc: string): RegionPolicy => ({
  country_code: cc, subdivision: '', mode: 'sfw_only', min_age: 18, av_required: false, nsfw_min_level: 'L2', force_censor: false, warning_label: null,
});

let cache: { at: number; rows: RegionPolicy[] } | null = null;
export const invalidatePolicies = () => { cache = null; };
async function allPolicies() {
  if (cache && Date.now() - cache.at < 30_000) return cache.rows;
  const rows = await q<RegionPolicy>('SELECT country_code, subdivision, mode, min_age, av_required, nsfw_min_level, force_censor, warning_label FROM region_policies');
  cache = { at: Date.now(), rows };
  return rows;
}

export async function policyFor(country: string, subdivision?: string | null): Promise<RegionPolicy> {
  const cc = (country || 'XX').toUpperCase();
  const rows = await allPolicies();
  const sub = (subdivision || '').toUpperCase();
  return rows.find((r) => r.country_code === cc && r.subdivision === sub && sub)
    ?? rows.find((r) => r.country_code === cc && r.subdivision === '')
    ?? DEFAULT_POLICY(cc); // unknown country → sfw_only (safe default)
}

/** Combine policies (IP country + declared country): the most restrictive value of each field wins. */
export function strictest(a: RegionPolicy, b: RegionPolicy): RegionPolicy {
  const mode = STRICTNESS[Math.max(STRICTNESS.indexOf(a.mode), STRICTNESS.indexOf(b.mode))];
  return {
    country_code: a.country_code, subdivision: a.subdivision, mode,
    min_age: Math.max(a.min_age, b.min_age),
    av_required: a.av_required || b.av_required,
    nsfw_min_level: a.nsfw_min_level === 'L3' || b.nsfw_min_level === 'L3' ? 'L3' : 'L2',
    force_censor: a.force_censor || b.force_censor,
    warning_label: a.warning_label ?? b.warning_label,
  };
}

export interface UserLike {
  id: string; status: string; birth_year: number | null; nsfw_enabled: boolean; country_code: string | null; role?: string;
}

export async function ageVerificationLevel(userId: string): Promise<'L2' | 'L3' | null> {
  const r = await one<{ level: 'L2' | 'L3' }>(
    "SELECT level FROM age_verifications WHERE user_id=$1 AND result='passed' AND (expires_at IS NULL OR expires_at > now()) ORDER BY level DESC LIMIT 1",
    [userId]);
  return r?.level ?? null;
}

export interface Access {
  policy: RegionPolicy;
  ipCountry: string;
  allowed: Rating[];
  ageVerified: 'L2' | 'L3' | null;
  l1: boolean;
  nsfwEligible: boolean;   // could turn NSFW on (all conditions except the user's own toggle)
  needs: string[];          // what is missing to unlock more, for UI hints
}

/** Central rule (T&S §2.1 + §5): which content ratings may this visitor see/generate right now. */
export async function computeAccess(user: UserLike | null, ipCountry: string, ipSub: string | null): Promise<Access> {
  let policy = await policyFor(ipCountry, ipSub);
  if (user?.country_code) policy = strictest(policy, await policyFor(user.country_code));
  if (config.DEMO_MODE) policy = strictest(policy, { ...policy, mode: 'sfw_only', av_required: false });
  const needs: string[] = [];
  if (policy.mode === 'blocked') return { policy, ipCountry, allowed: [], ageVerified: null, l1: false, nsfwEligible: false, needs: ['region_blocked'] };

  const allowed: Rating[] = ['sfw'];
  if (!user) return { policy, ipCountry, allowed, ageVerified: null, l1: false, nsfwEligible: false, needs: ['login'] };

  const year = new Date().getUTCFullYear();
  const l1 = !!user.birth_year && year - user.birth_year - 1 >= policy.min_age; // conservative: assume birthday not yet passed
  const av = await ageVerificationLevel(user.id);
  const active = user.status === 'active';
  if (!l1) needs.push('declare_birth_year');

  if (policy.mode !== 'sfw_only' && l1 && active) {
    if (!policy.av_required || av) allowed.push('suggestive');
    else needs.push('age_verification');
  }
  const levelOk = av === 'L3' || (av === 'L2' && policy.nsfw_min_level === 'L2');
  const nsfwEligible = (policy.mode === 'nsfw_with_av' || policy.mode === 'nsfw_self_declared') && l1 && active && levelOk;
  if (!nsfwEligible && (policy.mode === 'nsfw_with_av' || policy.mode === 'nsfw_self_declared') && l1 && !levelOk) needs.push(`age_verification_${policy.nsfw_min_level}`);
  if (nsfwEligible && user.nsfw_enabled) allowed.push('nsfw');
  return { policy, ipCountry, allowed, ageVerified: av, l1, nsfwEligible, needs: [...new Set(needs)] };
}
