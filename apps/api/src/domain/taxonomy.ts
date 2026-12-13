/**
 * Fixed dictionaries used by the Studio. Labels: en / zh (Simplified) / zh_tw / ja.
 * `p` = English prompt fragment fed to the prompt compiler (never user text).
 * Deliberately NO childlike / "petite young" body options and NO school uniforms (T&S §3).
 */
export type Label = { en: string; zh: string; zh_tw?: string; ja?: string };
export type Opt = { code: string; label: Label; p: string };

const o = (code: string, en: string, zh: string, p: string, ja?: string, zh_tw?: string): Opt => ({ code, label: { en, zh, ja, zh_tw }, p });

export const ETHNICITIES: Opt[] = [
  o('european', 'European', '欧洲 / 白人', 'European', '欧州系', '歐洲 / 白人'),
  o('east_asian_chinese', 'East Asian (Chinese)', '东亚 · 华裔', 'Chinese East Asian', '東アジア（中華系）', '東亞 · 華裔'),
  o('japanese', 'Japanese', '日本', 'Japanese', '日本人', '日本'),
  o('korean', 'Korean', '韩国', 'Korean', '韓国人', '韓國'),
  o('southeast_asian', 'Southeast Asian', '东南亚', 'Southeast Asian', '東南アジア系', '東南亞'),
  o('south_asian', 'South Asian (Indian)', '南亚 · 印度', 'South Asian Indian', '南アジア（インド系）', '南亞 · 印度'),
  o('middle_eastern', 'Middle Eastern', '中东', 'Middle Eastern', '中東系', '中東'),
  o('latina', 'Latin American', '拉美', 'Latin American', 'ラテンアメリカ系', '拉美'),
  o('african', 'African / Black', '非洲裔', 'Black African', 'アフリカ系', '非洲裔'),
  o('mixed', 'Mixed heritage', '混血', 'mixed heritage', 'ミックス', '混血'),
];

export const BODIES: Opt[] = [
  o('slim', 'Slim', '纤细', 'slim adult figure'),
  o('athletic', 'Athletic', '健美', 'athletic toned adult figure'),
  o('average', 'Average', '标准', 'average adult build'),
  o('curvy', 'Curvy', '丰满', 'curvy adult figure'),
  o('plus_size', 'Plus size', '大码', 'plus-size adult figure'),
  o('muscular', 'Muscular', '肌肉', 'muscular adult physique'),
];

export const SKIN_TONES: Opt[] = [
  o('fair', 'Fair', '白皙', 'fair skin'), o('light', 'Light', '浅', 'light skin'), o('medium', 'Medium', '中等', 'medium skin tone'),
  o('olive', 'Olive', '橄榄', 'olive skin'), o('tan', 'Tan', '小麦', 'tan skin'), o('medium_brown', 'Medium brown', '棕', 'medium brown skin'),
  o('deep_brown', 'Deep brown', '深棕', 'deep brown skin'), o('dark', 'Dark', '深', 'dark skin'),
];

export const HAIR_COLORS: Opt[] = [
  o('black', 'Black', '黑色', 'black hair'), o('dark_brown', 'Dark brown', '深棕', 'dark brown hair'), o('brown', 'Brown', '棕色', 'brown hair'),
  o('blonde', 'Blonde', '金色', 'blonde hair'), o('red', 'Red', '红色', 'red hair'), o('auburn', 'Auburn', '赤褐', 'auburn hair'),
  o('silver', 'Silver', '银色', 'silver hair'), o('pink', 'Pastel pink', '粉色', 'pastel pink dyed hair'),
];

export const EYES: Opt[] = [
  o('brown', 'Brown', '棕色', 'brown eyes'), o('dark_brown', 'Dark brown', '深棕', 'dark brown eyes'), o('hazel', 'Hazel', '榛色', 'hazel eyes'),
  o('green', 'Green', '绿色', 'green eyes'), o('blue', 'Blue', '蓝色', 'blue eyes'), o('grey', 'Grey', '灰色', 'grey eyes'),
];

export const VIEWS: Opt[] = [
  o('front', 'Front', '正面', 'front view'), o('three_quarter', '3/4', '四分之三侧', 'three-quarter view'), o('side', 'Side', '侧面', 'side profile view'),
  o('back', 'Back', '背面', 'view from behind'), o('high', 'High angle', '俯拍', 'high angle shot'), o('low', 'Low angle', '仰拍', 'low angle shot'),
];

export const STYLES: Opt[] = [
  o('photoreal', 'Photoreal', '写实', 'photorealistic, professional photography'),
  o('anime', 'Anime', '动漫', 'anime illustration style, mature adult character design'),
  o('illustration', 'Illustration', '插画', 'digital illustration'),
  o('oil', 'Oil painting', '油画', 'oil painting'),
  o('render3d', '3D render', '3D', '3D render, octane'),
];

export const LIGHTING: Opt[] = [
  o('soft_studio', 'Soft studio', '柔光棚拍', 'soft studio lighting'), o('golden_hour', 'Golden hour', '黄金时刻', 'golden hour light'),
  o('neon', 'Neon', '霓虹', 'neon lighting'), o('overcast', 'Overcast', '阴天', 'soft overcast daylight'), o('rim', 'Rim light', '轮廓光', 'dramatic rim lighting'),
];

export const LENSES: Opt[] = [o('35mm', '35mm', '35mm', '35mm lens'), o('50mm', '50mm', '50mm', '50mm lens'), o('85mm', '85mm', '85mm', '85mm portrait lens'), o('135mm', '135mm', '135mm', '135mm telephoto')];

export const OUTFIT_SYSTEMS: Opt[] = [
  o('east_asian_traditional', 'East Asian traditional', '东亚传统（旗袍/汉服）', 'traditional Chinese attire'),
  o('japanese_traditional', 'Japanese traditional', '日式传统（和服/浴衣）', 'traditional Japanese attire'),
  o('korean_traditional', 'Korean traditional', '韩服', 'traditional Korean hanbok'),
  o('south_asian_traditional', 'South Asian traditional', '南亚传统（纱丽/莎尔瓦）', 'traditional South Asian attire'),
  o('middle_eastern_traditional', 'Middle Eastern traditional', '中东传统（凯夫坦）', 'traditional Middle Eastern attire'),
  o('latin_traditional', 'Latin American traditional', '拉美传统', 'traditional Latin American attire'),
  o('african_traditional', 'African traditional', '非洲传统印花', 'traditional African print attire'),
  o('modern', 'Modern', '现代通用', 'modern fashion'),
];

/** Japanese labels for lists defined above without one (falls back to English otherwise). */
const JA: Record<string, string> = {
  slim: 'スリム', athletic: 'アスリート体型', average: '標準', curvy: 'グラマー', plus_size: 'プラスサイズ', muscular: '筋肉質',
  fair: '色白', light: '明るい肌', medium: '中間', olive: 'オリーブ', tan: '小麦色', medium_brown: 'ブラウン', deep_brown: 'ダークブラウン', dark: '濃い肌',
  black: '黒', dark_brown: 'ダークブラウン', brown: 'ブラウン', blonde: 'ブロンド', red: '赤', auburn: 'オーバーン', silver: 'シルバー', pink: 'パステルピンク',
  hazel: 'ヘーゼル', green: '緑', blue: '青', grey: 'グレー',
  front: '正面', three_quarter: '斜め45°', side: '横顔', back: '後ろ姿', high: 'ハイアングル', low: 'ローアングル',
  photoreal: '写真風', anime: 'アニメ', illustration: 'イラスト', oil: '油絵', render3d: '3Dレンダー',
  soft_studio: 'ソフトスタジオ', golden_hour: 'ゴールデンアワー', neon: 'ネオン', overcast: '曇り空', rim: 'リムライト',
  east_asian_traditional: '東アジア伝統衣装', japanese_traditional: '和装（着物・浴衣）', korean_traditional: '韓服', south_asian_traditional: '南アジア伝統衣装',
  middle_eastern_traditional: '中東伝統衣装', latin_traditional: 'ラテンアメリカ伝統衣装', african_traditional: 'アフリカ伝統衣装', modern: 'モダン',
};
for (const list of [BODIES, SKIN_TONES, HAIR_COLORS, EYES, VIEWS, STYLES, LIGHTING, LENSES, OUTFIT_SYSTEMS]) for (const x of list) x.label.ja ??= JA[x.code] ?? x.label.en;

export const RATINGS = ['sfw', 'suggestive', 'nsfw'] as const;
export type Rating = (typeof RATINGS)[number];
export const ratingRank = (r: Rating) => RATINGS.indexOf(r);

export const ASPECTS: Record<string, [number, number]> = { '1:1': [1, 1], '2:3': [2, 3], '3:4': [3, 4], '3:2': [3, 2], '16:9': [16, 9], '9:16': [9, 16] };
export const RESOLUTIONS: Record<string, number> = { standard: 1024, hd: 1536 };

export const AGE_MIN = 21; // hard floor (PRD STU, T&S R1). Never lower this.
export const AGE_MAX = 60;

export function find(list: Opt[], code: string) {
  return list.find((x) => x.code === code);
}

export function taxonomyPayload() {
  return {
    ethnicities: ETHNICITIES, bodies: BODIES, skin_tones: SKIN_TONES, hair_colors: HAIR_COLORS, eyes: EYES,
    views: VIEWS, styles: STYLES, lighting: LIGHTING, lenses: LENSES, outfit_systems: OUTFIT_SYSTEMS,
    ratings: RATINGS, aspects: Object.keys(ASPECTS), resolutions: Object.keys(RESOLUTIONS), age: { min: AGE_MIN, max: AGE_MAX, default: 25 },
  };
}
