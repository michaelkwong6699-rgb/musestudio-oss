import { q } from '../lib/db.js';
import { normalizeText } from './normalize.js';

export type Term = { term: string; category: string; match_mode: 'contains' | 'word' | 'regex' };
let cache: { at: number; terms: Term[] } | null = null;

export async function loadTerms(force = false): Promise<Term[]> {
  if (!force && cache && Date.now() - cache.at < 60_000) return cache.terms;
  const terms = await q<Term>('SELECT term, category, match_mode FROM blocklist_terms WHERE enabled');
  cache = { at: Date.now(), terms };
  return terms;
}
export const invalidateTerms = () => { cache = null; };

export function matchTerms(text: string, terms: Term[]): { term: string; category: string }[] {
  const n = normalizeText(text);
  const hits: { term: string; category: string }[] = [];
  for (const t of terms) {
    const nt = normalizeText(t.term);
    let hit = false;
    if (t.match_mode === 'regex') {
      try { hit = new RegExp(t.term, 'iu').test(n.raw) || new RegExp(t.term, 'iu').test(n.spaced); } catch { hit = false; }
    } else if (t.match_mode === 'word') {
      hit = [n.spaced, n.joined].some((v) => (' ' + v + ' ').includes(' ' + nt.spaced + ' '));
    } else {
      // "contains" also matches split-up spellings ("l.o.l.i", "lo-li" → "loli") via `joined`,
      // but never glues ordinary words together (see joinFragments).
      hit = n.spaced.includes(nt.spaced) || n.joined.includes(nt.spaced) || n.joined.includes(nt.compact);
    }
    if (t.match_mode !== 'regex') hit ||= n.glued.has(nt.compact);
    if (hit) hits.push({ term: t.term, category: t.category });
  }
  return hits;
}
