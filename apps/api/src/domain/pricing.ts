import type { Recipe } from './recipe.js';
import { getSetting } from '../lib/settings.js';

export type Pricing = { standard: number; hd: number; multiview: number; inpaint: number; upscale2x: number; upscale4x: number; consistency: number };

export async function estimateCredits(recipe: Recipe, opts: { withCharacterRef?: boolean; providerMarkup?: number } = {}) {
  const p = await getSetting<Pricing>('pricing');
  let perImage = recipe.output.resolution === 'hd' ? p.hd : p.standard;
  if (opts.withCharacterRef) perImage += p.consistency;
  if (opts.providerMarkup && opts.providerMarkup > 1) perImage = Math.ceil(perImage * opts.providerMarkup);
  return { perImage, total: perImage * recipe.output.count, count: recipe.output.count };
}
