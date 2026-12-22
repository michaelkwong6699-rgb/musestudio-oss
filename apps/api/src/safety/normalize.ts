const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i', '|': 'l', '+': 't' };

/** Normalise text for policy matching: NFKC (full-width → ASCII), lowercase, strip zero-width & diacritics, leetspeak, collapse repeats. */
export function normalizeText(input: string) {
  let s = input.normalize('NFKC').toLowerCase();
  s = s.replace(/[​-‏⁠﻿­]/g, '');
  s = s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
  const leet = s.replace(/[0134578@$!|+]/g, (c) => LEET[c] ?? c);
  const spaced = leet.replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/(\p{L})\1{2,}/gu, '$1$1').trim();
  const compact = spaced.replace(/\s+/g, '');
  return { raw: s, spaced, compact, joined: joinFragments(spaced), glued: gluedPieces(leet) };
}

/**
 * Whole pieces of one word split by punctuation ("deep-fake", "deep_fa.ke") → every run of them joined.
 * Only complete pieces count, so "shot-at-dawn" yields "shotat", never "shota".
 */
function gluedPieces(leet: string) {
  const out = new Set<string>();
  for (const word of leet.split(/[\s,;:/]+/)) {
    const p = word.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    for (let i = 0; i < p.length; i++) {
      let run = p[i];
      for (let j = i + 1; j < p.length && run.length < 40; j++) out.add(run += p[j]);
    }
  }
  return out;
}

/**
 * Glue runs of 1–2 character fragments back together ("l o l i" / "lo li" → "loli", "萝 莉" → "萝莉")
 * while leaving ordinary words apart. Matching on `compact` instead glued across real words:
 * "woman in a red dress" contains "nina", "under a gentle light" contains "underage".
 */
export function joinFragments(spaced: string) {
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length) out.push(run.length > 1 ? run.join('') : run[0]); run = []; };
  for (const tok of spaced.split(' ').filter(Boolean)) {
    if ([...tok].length <= 2) run.push(tok); else { flush(); out.push(tok); }
  }
  flush();
  return out.join(' ');
}

/** Numbers under 21 used as an age in many languages, e.g. "17yo", "aged 16", "16岁", "16살", "16歳", "16 años", "16 anos". */
const AGE_PATTERNS = [
  /(?:^|[^\d])(\d{1,2})\s*(?:yo|y\/o|y\.o\.|yrs?|years?(?:\s*old)?|岁|歲|才|살|歳|años|anos|ans|jahre?)/giu,
  /(?:aged?|age\s*of|年龄|年齡|年齢|나이|edad|idade)\s*[:：]?\s*(\d{1,2})(?!\d)/giu,
];
export function findUnderageNumbers(text: string, minAge = 21): number[] {
  const t = text.normalize('NFKC').toLowerCase();
  const found: number[] = [];
  for (const re of AGE_PATTERNS) {
    for (const m of t.matchAll(re)) {
      const n = Number(m[1]);
      if (!Number.isNaN(n) && n < minAge) found.push(n);
    }
  }
  // Chinese numerals for teens: 十几岁 / 十X岁
  if (/十[一二三四五六七八九几]?\s*[岁歲]/u.test(t)) found.push(15);
  return found;
}
