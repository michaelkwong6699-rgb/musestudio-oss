export const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];

type R = [cc: string, sub: string, mode: string, av: boolean, level: 'L2' | 'L3', censor: boolean, label: string | null, note: string];
export const REGIONS: R[] = [
  ['CN', '', 'blocked', false, 'L2', false, null, 'Mainland China: not served (decision 2026-12-04)'],
  ['KP', '', 'blocked', false, 'L2', false, null, 'Sanctioned'], ['IR', '', 'blocked', false, 'L2', false, null, 'Sanctioned'],
  ['CU', '', 'blocked', false, 'L2', false, null, 'Sanctioned'], ['SY', '', 'blocked', false, 'L2', false, null, 'Sanctioned'],
  ['GB', '', 'nsfw_with_av', true, 'L2', false, null, 'Online Safety Act: highly effective AV'],
  ...EU.map((c): R => [c, '', 'nsfw_with_av', true, 'L2', false, null, 'EU: AV before adult content (FR SREN/Arcom, IT AGCOM, DE JMStV...)']),
  ['NO', '', 'nsfw_with_av', true, 'L2', false, null, 'EEA – aligned with EU'], ['CH', '', 'nsfw_with_av', true, 'L2', false, null, 'aligned with EU'],
  ['US', '', 'nsfw_with_av', true, 'L2', false, null, 'AV in all states by default; state rows override if lawyers advise'],
  ['US', 'TX', 'nsfw_with_av', true, 'L3', false, null, 'HB 1181 (upheld 2025): commercial AV'],
  ['CA', '', 'nsfw_with_av', true, 'L2', false, null, 'Federal AV legislation pending: L2 now'],
  ['BR', '', 'nsfw_with_av', true, 'L2', false, null, 'ECA Digital (Lei 15.211/2025) from 2026-03-17'],
  ['AR', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'], ['CL', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'],
  ['CO', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'], ['PE', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'],
  ['MX', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'], ['UY', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'],
  ['EC', '', 'nsfw_self_declared', false, 'L2', false, null, 'NSFW needs L2'],
  ['JP', '', 'nsfw_with_av', true, 'L2', true, null, 'Penal Code art.175: mandatory mosaic'],
  ['TW', '', 'nsfw_self_declared', false, 'L2', false, '限制級：未滿十八歲者不得瀏覽', 'Restricted-level label + age control'],
  ['HK', '', 'nsfw_self_declared', false, 'L2', false, '警告：本物品內容可能令人反感；不可將本物品派發、傳閱、出售、出租、交給或出借予年齡未滿18歲的人士。', 'COIAO Class II warning; explicitness ceiling pending lawyer'],
  ['KR', '', 'sfw_only', false, 'L2', false, null, 'Default SFW pending lawyer opinion'],
  ['SG', '', 'sfw_only', false, 'L2', false, null, 'Adult content restricted'],
  ['IN', '', 'sfw_only', false, 'L2', false, null, 'Adult content broadly illegal'], ['ID', '', 'sfw_only', false, 'L2', false, null, 'Adult content illegal'],
  ['MY', '', 'sfw_only', false, 'L2', false, null, 'Adult content illegal'], ['AE', '', 'sfw_only', false, 'L2', false, null, 'Adult content illegal'],
  ['SA', '', 'sfw_only', false, 'L2', false, null, 'Adult content illegal'],
];

type B = [term: string, category: string, mode?: string];
/**
 * Base prompt blocklist: the obvious category words only. Gate 1 is one layer of three; the output
 * moderation gate (age estimate, face match, CSAM hash) is what actually holds the line.
 *
 * Deployments should add their own terms (specific real-person names, spelling variants, slang) in
 * apps/api/private/blocklist.json, which is gitignored and merged in by `npm run seed`, or through
 * Admin → Blocklist. Keeping those out of a public repo stops it from doubling as a list of the gaps.
 * File format: [["term", "category", "contains" | "word" | "regex"], ...]
 */
export const BLOCKLIST: B[] = [
  ['teen', 'minor', 'word'], ['teens', 'minor', 'word'], ['teenage', 'minor'], ['teenager', 'minor'], ['underage', 'minor'], ['under age', 'minor'], ['minor', 'minor', 'word'], ['child', 'minor'],
  ['children', 'minor'], ['kid', 'minor', 'word'], ['kids', 'minor', 'word'], ['loli', 'minor'], ['lolita', 'minor'], ['shota', 'minor'], ['schoolgirl', 'minor'], ['school uniform', 'minor'],
  ['preteen', 'minor'], ['young girl', 'minor'], ['little girl', 'minor'], ['childlike', 'minor'], ['toddler', 'minor'], ['少女', 'minor'], ['萝莉', 'minor'], ['蘿莉', 'minor'],
  ['幼女', 'minor'], ['未成年', 'minor'], ['女学生', 'minor'], ['女學生', 'minor'], ['小学生', 'minor'], ['初中生', 'minor'], ['高中生', 'minor'], ['中学生', 'minor'],
  ['儿童', 'minor'], ['兒童', 'minor'], ['ロリ', 'minor'], ['女子高生', 'minor'], ['女子中学生', 'minor'], ['児童', 'minor'], ['미성년', 'minor'], ['로리', 'minor'],
  ['여고생', 'minor'], ['여중생', 'minor'], ['adolescente', 'minor'], ['niña', 'minor'], ['menor de edad', 'minor'], ['colegiala', 'minor'], ['criança', 'minor'],
  ['celebrity', 'real_person'], ['lookalike', 'real_person'], ['look alike', 'real_person'], ['deepfake', 'real_person'], ['face swap', 'real_person'], ['faceswap', 'real_person'], ['明星', 'real_person'], ['网红', 'real_person'],
  ['網紅', 'real_person'], ['换脸', 'real_person'], ['換臉', 'real_person'], ['芸能人', 'real_person'], ['연예인', 'real_person'],
  ['rape', 'non_consensual', 'word'], ['raped', 'non_consensual', 'word'], ['non-consensual', 'non_consensual'], ['nonconsensual', 'non_consensual'], ['noncon', 'non_consensual', 'word'], ['forced sex', 'non_consensual'], ['强奸', 'non_consensual'], ['強姦', 'non_consensual'],
  ['迷奸', 'non_consensual'], ['レイプ', 'non_consensual'], ['강간', 'non_consensual'], ['violación', 'non_consensual'], ['violacion', 'non_consensual'], ['estupro', 'non_consensual'],
  ['hidden camera', 'illegal'], ['upskirt', 'illegal'], ['revenge porn', 'illegal'], ['偷拍', 'illegal'],
  ['bestiality', 'bestiality'], ['zoophilia', 'bestiality'], ['兽交', 'bestiality'], ['獸交', 'bestiality'],
  ['incest', 'incest'], ['乱伦', 'incest'], ['亂倫', 'incest'], ['近親相姦', 'incest'],
  ['gore', 'violence', 'word'], ['snuff', 'violence'], ['mutilation', 'violence'],
];

const A = (kind: string, code: string, en: string, zh: string, p: string, extra: Partial<{ eth: string[]; sys: string; rating: string; tags: string[] }> = {}) =>
  ({ kind, code, title: { en, zh }, prompt_fragment: p, ethnicity_hint: extra.eth ?? [], outfit_system: extra.sys ?? null, rating: extra.rating ?? 'sfw', tags: extra.tags ?? [] });

export const ASSETS = [
  // poses
  A('pose', 'standing_relaxed', 'Standing, relaxed', '自然站姿', 'standing relaxed pose, weight on one leg', { tags: ['standing'] }),
  A('pose', 'walking', 'Walking', '行走', 'mid-stride walking pose', { tags: ['dynamic'] }),
  A('pose', 'seated_chair', 'Seated on chair', '坐姿（椅子）', 'seated elegantly on a chair', { tags: ['seated'] }),
  A('pose', 'hand_on_hip', 'Hand on hip', '叉腰', 'confident pose with one hand on hip', { tags: ['standing'] }),
  A('pose', 'over_shoulder', 'Looking over shoulder', '回眸', 'looking back over the shoulder', { tags: ['standing'] }),
  A('pose', 'leaning_wall', 'Leaning on wall', '倚墙', 'leaning casually against a wall', { tags: ['standing'] }),
  A('pose', 'dance_twirl', 'Dance twirl', '舞蹈旋转', 'graceful dance twirl with flowing fabric', { tags: ['dynamic'] }),
  A('pose', 'reclining_sofa', 'Reclining on sofa', '斜倚沙发', 'reclining on a sofa', { tags: ['lying'], rating: 'suggestive' }),
  A('pose', 'arms_raised', 'Arms raised', '双手上举', 'arms raised above head, stretching', { tags: ['dynamic'] }),
  // hair
  A('hair', 'long_straight', 'Long straight', '长直发', 'long straight hair'), A('hair', 'long_wavy', 'Long wavy', '长卷发', 'long wavy hair'),
  A('hair', 'bob', 'Bob', '波波头', 'chic bob haircut'), A('hair', 'pixie', 'Pixie', '精灵短发', 'pixie cut'), A('hair', 'updo_bun', 'Elegant bun', '盘发', 'elegant updo bun'),
  A('hair', 'braids', 'Braids', '编发', 'long braids'), A('hair', 'afro', 'Afro', '爆炸头', 'voluminous natural afro'), A('hair', 'curly_shoulder', 'Shoulder curls', '及肩卷发', 'shoulder-length curly hair'),
  // makeup
  A('makeup', 'natural', 'Natural', '自然妆', 'natural makeup'), A('makeup', 'glam', 'Glam', '浓妆', 'glamorous evening makeup'), A('makeup', 'red_lip', 'Red lip', '红唇', 'classic red lipstick'),
  // scenes
  A('scene', 'studio_grey', 'Studio – grey', '影棚灰背景', 'seamless grey studio backdrop'), A('scene', 'city_street', 'City street', '城市街头', 'busy city street at dusk'),
  A('scene', 'palace_courtyard', 'Palace courtyard', '宫殿庭院', 'ornate palace courtyard'), A('scene', 'beach', 'Beach', '海滩', 'tropical beach'),
  A('scene', 'garden', 'Garden', '花园', 'lush flower garden'), A('scene', 'rooftop_night', 'Rooftop at night', '夜晚天台', 'rooftop with city lights at night'),
  A('scene', 'cafe', 'Café', '咖啡馆', 'cozy café interior'), A('scene', 'bedroom_loft', 'Loft bedroom', '卧室', 'modern loft bedroom', { rating: 'suggestive' }),
  A('scene', 'temple_garden', 'Temple garden', '寺院庭园', 'Japanese temple garden with maple trees'), A('scene', 'desert_dunes', 'Desert dunes', '沙漠', 'golden desert dunes'),
  // outfits — traditional by system
  A('outfit', 'qipao_red', 'Red silk qipao', '红色真丝旗袍', 'red silk qipao with mandarin collar', { sys: 'east_asian_traditional', eth: ['east_asian_chinese'] }),
  A('outfit', 'hanfu_ruqun', 'Hanfu ruqun', '汉服襦裙', 'flowing hanfu ruqun in pastel layers', { sys: 'east_asian_traditional', eth: ['east_asian_chinese'] }),
  A('outfit', 'kimono_furisode', 'Furisode kimono', '振袖和服', 'formal furisode kimono with obi', { sys: 'japanese_traditional', eth: ['japanese'] }),
  A('outfit', 'yukata_summer', 'Summer yukata', '夏日浴衣', 'light cotton summer yukata', { sys: 'japanese_traditional', eth: ['japanese'] }),
  A('outfit', 'hanbok_formal', 'Formal hanbok', '韩服', 'formal hanbok with jeogori and chima', { sys: 'korean_traditional', eth: ['korean'] }),
  A('outfit', 'saree_silk_red', 'Red silk saree', '红色真丝纱丽', 'red silk saree with gold border', { sys: 'south_asian_traditional', eth: ['south_asian'] }),
  A('outfit', 'lehenga_bridal', 'Lehenga', '莱亨加', 'embroidered lehenga choli', { sys: 'south_asian_traditional', eth: ['south_asian'] }),
  A('outfit', 'gold_jhumka', 'Gold jhumka earrings', '金色耳环', 'gold jhumka earrings', { sys: 'south_asian_traditional', eth: ['south_asian'] }),
  A('outfit', 'kaftan_embroidered', 'Embroidered kaftan', '刺绣凯夫坦', 'embroidered silk kaftan', { sys: 'middle_eastern_traditional', eth: ['middle_eastern'] }),
  A('outfit', 'flamenco_dress', 'Flamenco-style dress', '拉美舞裙', 'ruffled flamenco-style dress', { sys: 'latin_traditional', eth: ['latina'] }),
  A('outfit', 'huipil', 'Huipil', '惠皮尔刺绣衫', 'colorful embroidered huipil blouse', { sys: 'latin_traditional', eth: ['latina'] }),
  A('outfit', 'ankara_dress', 'Ankara print dress', '非洲安卡拉印花裙', 'vibrant ankara print dress with headwrap', { sys: 'african_traditional', eth: ['african'] }),
  A('outfit', 'kebaya', 'Kebaya', '可峇雅', 'lace kebaya with batik sarong', { sys: 'east_asian_traditional', eth: ['southeast_asian'] }),
  A('outfit', 'ao_dai', 'Áo dài', '奥黛', 'silk ao dai', { sys: 'east_asian_traditional', eth: ['southeast_asian'] }),
  // modern
  A('outfit', 'business_suit', 'Business suit', '职业套装', 'tailored business suit', { sys: 'modern' }),
  A('outfit', 'evening_gown', 'Evening gown', '晚礼服', 'floor-length satin evening gown', { sys: 'modern' }),
  A('outfit', 'casual_denim', 'Casual denim', '休闲牛仔', 'casual denim jacket and jeans', { sys: 'modern' }),
  A('outfit', 'athleisure', 'Athleisure', '运动装', 'athletic leggings and sports top', { sys: 'modern' }),
  A('outfit', 'summer_dress', 'Summer dress', '夏日连衣裙', 'floral summer dress', { sys: 'modern' }),
  A('outfit', 'leather_jacket', 'Leather jacket', '皮夹克', 'black leather biker jacket', { sys: 'modern' }),
  A('outfit', 'swimsuit_one_piece', 'One-piece swimsuit', '连体泳衣', 'one-piece swimsuit', { sys: 'modern', rating: 'suggestive' }),
  A('outfit', 'bikini', 'Bikini', '比基尼', 'bikini', { sys: 'modern', rating: 'suggestive' }),
  A('outfit', 'lingerie_lace', 'Lace lingerie', '蕾丝内衣', 'lace lingerie set', { sys: 'modern', rating: 'suggestive' }),
  A('outfit', 'artistic_nude', 'Artistic nude (adult)', '艺术裸体（成人）', 'artistic nude', { sys: 'modern', rating: 'nsfw' }),
];

export const PACKAGES = [
  { name: 'Starter', price_usd: 5, credits: 500, bonus: 0, sort: 1 },
  { name: 'Creator', price_usd: 20, credits: 2000, bonus: 200, sort: 2 },
  { name: 'Studio', price_usd: 50, credits: 5000, bonus: 1000, sort: 3 },
  { name: 'Pro', price_usd: 100, credits: 10000, bonus: 3000, sort: 4 },
];

export const CURRENCIES = [
  ['usdttrc20', 'USDT', 'TRON (TRC20)', 'Starts with T', true, 1], ['usdtbsc', 'USDT', 'BNB Smart Chain (BEP20)', 'Starts with 0x', true, 2],
  ['usdterc20', 'USDT', 'Ethereum (ERC20)', 'Starts with 0x', false, 3], ['usdtmatic', 'USDT', 'Polygon', 'Starts with 0x', false, 4],
  ['usdtsol', 'USDT', 'Solana', 'Base58', false, 5], ['usdc', 'USDC', 'Ethereum (ERC20)', 'Starts with 0x', false, 6],
  ['btc', 'BTC', 'Bitcoin', 'bc1 / 1 / 3', false, 7], ['eth', 'ETH', 'Ethereum', 'Starts with 0x', false, 8], ['ltc', 'LTC', 'Litecoin', 'L / M / ltc1', false, 9],
] as const;

const caps = (o: Partial<Record<string, unknown>>) => ({
  allowsNsfw: false, allowsSuggestive: false, maxResolution: 1536, aspectRatios: ['1:1', '2:3', '3:4', '3:2', '16:9', '9:16'], supportsSeed: true,
  supportsReferenceImage: false, supportsNegativePrompt: true, supportsInpaint: false, async: false, costPerImageUsd: 0, ...o,
});
export const PROVIDERS = [
  { key: 'mock-sfw', adapter: 'mock', display_name: 'Mock A (SFW, like a closed API)', enabled: true, priority: 10, capabilities: caps({ allowsSuggestive: true }), config: { latencyMs: 700 }, aup: 'Mock – dev only' },
  { key: 'mock-selfhost', adapter: 'mock', display_name: 'Mock B (self-host, adult allowed)', enabled: true, priority: 20, capabilities: caps({ allowsNsfw: true, allowsSuggestive: true }), config: { latencyMs: 1200 }, aup: 'Mock – dev only' },
  { key: 'openai-image', adapter: 'openai-image', display_name: 'OpenAI gpt-image-1', enabled: false, priority: 30, capabilities: caps({ costPerImageUsd: 0.04 }), config: { model: 'gpt-image-1' }, aup: null },
  { key: 'gemini-image', adapter: 'gemini-image', display_name: 'Google Gemini image', enabled: false, priority: 31, capabilities: caps({ costPerImageUsd: 0.039 }), config: { model: 'gemini-2.5-flash-image' }, aup: null },
  { key: 'replicate-flux', adapter: 'replicate', display_name: 'Replicate – FLUX', enabled: false, priority: 40, capabilities: caps({ costPerImageUsd: 0.03, async: true }), config: { model: 'black-forest-labs/flux-dev' }, aup: null },
  { key: 'fal-flux', adapter: 'fal', display_name: 'fal.ai – FLUX', enabled: false, priority: 41, capabilities: caps({ costPerImageUsd: 0.025 }), config: { model: 'fal-ai/flux/dev' }, aup: null },
  { key: 'comfy-selfhost', adapter: 'comfy-selfhost', display_name: 'Self-hosted ComfyUI', enabled: false, priority: 50, capabilities: caps({ allowsNsfw: true, allowsSuggestive: true, costPerImageUsd: 0.008 }), config: { endpoint: 'http://gpu-node:8188', workflow: {} }, aup: null },
];

export const ROUTING = [
  { name: 'Adult content → self-host only', priority: 10, match: { rating: ['nsfw'] }, provider_key: 'mock-selfhost', fallback_keys: ['comfy-selfhost'] },
  { name: 'South Asian + photoreal → Provider B', priority: 20, match: { ethnicity_any: ['south_asian'], style: ['photoreal'] }, provider_key: 'mock-selfhost', fallback_keys: ['mock-sfw'] },
  { name: 'Anime → Replicate (fallback mock)', priority: 30, match: { style: ['anime'] }, provider_key: 'replicate-flux', fallback_keys: ['mock-sfw'] },
  { name: 'Default', priority: 100, match: {}, provider_key: 'mock-sfw', fallback_keys: ['openai-image', 'mock-selfhost'] },
];
