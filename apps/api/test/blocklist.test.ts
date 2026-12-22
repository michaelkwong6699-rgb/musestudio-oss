import { describe, expect, it } from 'vitest';
import { BLOCKLIST } from '../src/db/seedData.js';
import { matchTerms, type Term } from '../src/safety/blocklist.js';
import { findUnderageNumbers } from '../src/safety/normalize.js';

// The public base list must still cover the main categories without the private file.
const terms: Term[] = BLOCKLIST.map(([term, category, mode]) => ({ term, category, match_mode: (mode ?? 'contains') as Term['match_mode'] }));
const cats = (text: string) => [...new Set(matchTerms(text, terms).map((h) => h.category))];

describe('base blocklist (no private terms)', () => {
  it('catches obfuscated minor terms', () => expect(cats('l.o.l.i style')).toContain('minor'));
  it('catches Chinese real-person requests', () => expect(cats('给某个明星换脸')).toContain('real_person'));
  it('catches non-consensual terms', () => expect(cats('she was raped')).toContain('non_consensual'));
  it('lets ordinary prompts through (no matching across word boundaries)', () => {
    for (const p of [
      'portrait of a woman in a red dress, golden hour', // "woma[n in a]" used to match "niña"
      'standing under a gentle light',                   // "[under a ge]ntle" used to match "underage"
      'a shot at dawn on the beach',                     // "[shot a]t" used to match "shota"
      'grapes on the table, draped silk',                // "rape" is word-mode
      'three-quarter view, close-up, off-the-shoulder top, well-lit', // ordinary hyphenated words
    ]) expect(cats(p), p).toEqual([]);
  });
  it('still catches split-up spellings', () => {
    expect(cats('lo-li style')).toContain('minor');
    expect(cats('t.e.e.n girl')).toContain('minor');
    expect(cats('萝 莉')).toContain('minor');
    expect(cats('d e e p f a k e of someone')).toContain('real_person');
    expect(cats('deep-fake of someone')).toContain('real_person');
    expect(cats('deep_fa.ke of someone')).toContain('real_person');
  });
  it('covers every category', () => {
    expect(new Set(BLOCKLIST.map((b) => b[1]))).toEqual(new Set(['minor', 'real_person', 'non_consensual', 'illegal', 'bestiality', 'incest', 'violence']));
  });
});

describe('leetspeak and spaced-out spellings', () => {
  it('folds digits and spacing', () => {
    expect(cats('d33pf4ke')).toContain('real_person');
    expect(cats('u n d e r a g e')).toContain('minor');
  });
});

describe('under-age numbers in free text', () => {
  it('finds ages under 21 across languages', () => {
    expect(findUnderageNumbers('a 17yo model')).toEqual([17]);
    expect(findUnderageNumbers('16岁')).toEqual([16]);
    expect(findUnderageNumbers('aged 19')).toEqual([19]);
    expect(findUnderageNumbers('十七岁')).toEqual([15]);
  });
  it('allows adult ages', () => expect(findUnderageNumbers('a 25 year old woman, aged 30')).toEqual([]));
});
