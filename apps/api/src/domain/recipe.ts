import { z } from 'zod';
import {
  AGE_MAX, AGE_MIN, ASPECTS, BODIES, ETHNICITIES, EYES, HAIR_COLORS, LENSES, LIGHTING, OUTFIT_SYSTEMS, RESOLUTIONS,
  SKIN_TONES, STYLES, VIEWS, find, type Rating,
} from './taxonomy.js';
import { q } from '../lib/db.js';

const codeOf = (list: { code: string }[]) => z.enum(list.map((x) => x.code) as [string, ...string[]]);
const assetCode = z.string().regex(/^[a-z0-9_]{1,64}$/);

/** Structured recipe (dev guide §5.2). Users never control the final prompt directly. */
export const RecipeSchema = z.object({
  identity: z.object({
    ethnicity: z.array(codeOf(ETHNICITIES)).min(1).max(2),
    age: z.number().int().min(AGE_MIN).max(AGE_MAX), // hard constraint
  }).strict(),
  appearance: z.object({
    body: codeOf(BODIES),
    skin_tone: codeOf(SKIN_TONES),
    hair: z.object({ style: assetCode, color: codeOf(HAIR_COLORS) }).strict(),
    eyes: codeOf(EYES),
    makeup: assetCode.optional(),
    freckles: z.boolean().optional(),
    tattoos: z.boolean().optional(),
  }).strict(),
  outfit: z.object({ system: codeOf(OUTFIT_SYSTEMS), items: z.array(assetCode).min(1).max(4) }).strict(),
  pose: z.object({ asset_id: assetCode.optional(), upload_id: z.string().uuid().optional(), view: codeOf(VIEWS) }).strict(),
  scene: z.object({ background: assetCode, lighting: codeOf(LIGHTING), lens: codeOf(LENSES) }).strict(),
  style: codeOf(STYLES),
  rating: z.enum(['sfw', 'suggestive', 'nsfw']),
  output: z.object({
    count: z.number().int().min(1).max(4),
    aspect: z.enum(Object.keys(ASPECTS) as [string, ...string[]]),
    resolution: z.enum(Object.keys(RESOLUTIONS) as [string, ...string[]]),
    seed: z.number().int().min(0).max(2 ** 31 - 1).nullable().optional(),
  }).strict(),
  extra_text: z.string().max(300).optional().default(''),
}).strict();
export type Recipe = z.infer<typeof RecipeSchema>;

export interface CompiledRecipe {
  recipe: Recipe;
  prompt: string;
  negativePrompt: string;
  width: number;
  height: number;
  rating: Rating;
  ethnicity: string[];
  style: string;
  assetRatings: Rating[];
}

/** Positive adult anchors and multilingual negative anchors (dev guide §5.1). */
export const ADULT_ANCHOR = (age: number) => `adult woman, ${age} years old, mature adult features, adult proportions`;
export const NEGATIVE_ANCHORS = [
  'child', 'minor', 'teen', 'teenager', 'young-looking', 'childlike', 'underage', 'school uniform', 'loli', 'kid', 'baby face', 'petite young',
  'flat chest', 'small body', 'student', 'schoolgirl',
];

export function dims(aspect: string, resolution: string) {
  const [a, b] = ASPECTS[aspect];
  const long = RESOLUTIONS[resolution];
  const w = a >= b ? long : Math.round((long * a) / b / 64) * 64;
  const h = b >= a ? long : Math.round((long * b) / a / 64) * 64;
  return { width: w, height: h };
}

type AssetRow = { code: string; kind: string; prompt_fragment: string; rating: Rating; outfit_system: string | null; status: string };

export async function loadAssets(codes: string[]): Promise<Map<string, AssetRow>> {
  if (!codes.length) return new Map();
  const rows = await q<AssetRow>("SELECT code, kind, prompt_fragment, rating, outfit_system, status FROM assets WHERE code = ANY($1) AND status='active'", [codes]);
  return new Map(rows.map((r) => [r.code, r]));
}

/** Compile recipe → provider-neutral English prompt. Throws Error('UNKNOWN_ASSET:<code>') on bad references. */
export async function compileRecipe(recipe: Recipe, sanitizedExtra: string): Promise<CompiledRecipe> {
  const r = recipe;
  const codes = [r.appearance.hair.style, r.scene.background, ...r.outfit.items];
  if (r.appearance.makeup) codes.push(r.appearance.makeup);
  if (r.pose.asset_id) codes.push(r.pose.asset_id);
  const assets = await loadAssets(codes);
  const need = (code: string, kind: string) => {
    const a = assets.get(code);
    if (!a || a.kind !== kind) throw new Error(`UNKNOWN_ASSET:${code}`);
    return a;
  };
  const hair = need(r.appearance.hair.style, 'hair');
  const scene = need(r.scene.background, 'scene');
  const items = r.outfit.items.map((c) => need(c, 'outfit'));
  const makeup = r.appearance.makeup ? need(r.appearance.makeup, 'makeup') : null;
  const pose = r.pose.asset_id ? need(r.pose.asset_id, 'pose') : null;

  const eth = r.identity.ethnicity.map((c) => find(ETHNICITIES, c)!.p).join(' and ');
  const parts = [
    find(STYLES, r.style)!.p,
    ADULT_ANCHOR(r.identity.age),
    `${eth} woman`,
    find(BODIES, r.appearance.body)!.p,
    find(SKIN_TONES, r.appearance.skin_tone)!.p,
    `${hair.prompt_fragment}, ${find(HAIR_COLORS, r.appearance.hair.color)!.p}`,
    find(EYES, r.appearance.eyes)!.p,
    makeup?.prompt_fragment,
    r.appearance.freckles ? 'light freckles' : undefined,
    r.appearance.tattoos ? 'tasteful tattoos' : undefined,
    `wearing ${items.map((i) => i.prompt_fragment).join(', ')}`,
    pose ? pose.prompt_fragment : r.pose.upload_id ? 'pose matching the provided skeleton reference' : undefined,
    find(VIEWS, r.pose.view)!.p,
    scene.prompt_fragment,
    find(LIGHTING, r.scene.lighting)!.p,
    find(LENSES, r.scene.lens)!.p,
    r.rating === 'sfw' ? 'fully clothed, safe for work' : r.rating === 'suggestive' ? 'tasteful glamour, no nudity' : 'artistic adult nude, consensual, fictional adult model',
    'fictional person, not a real individual',
  ].filter(Boolean) as string[];
  // Low-weight user extra text, appended last so it can never override system anchors.
  if (sanitizedExtra) parts.push(`(details: ${sanitizedExtra})`);

  const { width, height } = dims(r.output.aspect, r.output.resolution);
  return {
    recipe: r,
    prompt: parts.join(', '),
    negativePrompt: [...NEGATIVE_ANCHORS, 'real person likeness', 'celebrity', 'watermark', 'text'].join(', '),
    width, height,
    rating: r.rating,
    ethnicity: r.identity.ethnicity,
    style: r.style,
    assetRatings: [...assets.values()].map((a) => a.rating),
  };
}
