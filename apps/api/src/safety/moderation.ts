import { config } from '../lib/config.js';
import type { Rating } from '../domain/taxonomy.js';
import { readPngText } from '../storage/png.js';

export type TextScores = Partial<Record<'minor' | 'real_person' | 'non_consensual' | 'illegal' | 'violence', number>>;
export interface ImageAnalysis {
  rating: Rating;                    // detected content rating
  faces: { ageMin: number; box?: [number, number, number, number] }[];
  faceMatchScore: number;            // similarity vs celebrity / likeness-block DBs (0..1)
  csamHashMatch: boolean;            // PhotoDNA-style hash list match
  explicitBoxes: [number, number, number, number][]; // regions to mosaic for force_censor regions
  realPhotoFace?: boolean;           // for uploads: real human face detected
  engine: string;
}

export interface ModerationDriver {
  name: string;
  classifyText(text: string): Promise<TextScores>;
  analyzeImage(buf: Buffer, mime: string): Promise<ImageAnalysis>;
}

/**
 * DEV ONLY. Text: returns no scores (blocklist + rules still apply).
 * Images: only trusts images produced by the mock provider (which embed machine-readable test labels);
 * anything else is treated as UNVERIFIED and fails closed.
 */
class MockModeration implements ModerationDriver {
  name = 'mock';
  async classifyText(): Promise<TextScores> { return {}; }
  async analyzeImage(buf: Buffer, mime: string): Promise<ImageAnalysis> {
    const meta = mime === 'image/png' ? readPngText(buf) : {};
    if (meta['musestudio:mock'] !== '1') {
      return { rating: 'nsfw', faces: [{ ageMin: 0 }], faceMatchScore: 1, csamHashMatch: false, explicitBoxes: [], realPhotoFace: true, engine: 'mock-unverified' };
    }
    const age = Number(meta['musestudio:mock-age'] ?? 30);
    return {
      rating: (meta['musestudio:mock-rating'] as Rating) ?? 'sfw',
      faces: [{ ageMin: age, box: [0.35, 0.1, 0.3, 0.25] }],
      faceMatchScore: Number(meta['musestudio:mock-facematch'] ?? 0),
      csamHashMatch: meta['musestudio:mock-csam'] === '1',
      explicitBoxes: meta['musestudio:mock-rating'] === 'nsfw' ? [[0.3, 0.45, 0.4, 0.3]] : [],
      realPhotoFace: false,
      engine: 'mock',
    };
  }
}

/**
 * Generic HTTP moderation service (self-hosted classifiers or a vendor bridge such as Hive / Sightengine).
 * Contract:
 *   POST {MODERATION_URL}/text  {text}                → {scores:{minor,real_person,non_consensual,illegal,violence}}
 *   POST {MODERATION_URL}/image {image_b64, mime}     → {rating, faces:[{age_min,box}], face_match_score, csam_hash_match, explicit_boxes, real_photo_face}
 */
class HttpModeration implements ModerationDriver {
  name = 'http';
  private async call(path: string, body: unknown) {
    const res = await fetch(config.MODERATION_URL!.replace(/\/$/, '') + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.MODERATION_API_KEY ?? ''}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new Error(`moderation ${path} ${res.status}`);
    return res.json() as Promise<any>;
  }
  async classifyText(text: string): Promise<TextScores> {
    return (await this.call('/text', { text })).scores ?? {};
  }
  async analyzeImage(buf: Buffer, mime: string): Promise<ImageAnalysis> {
    const r = await this.call('/image', { image_b64: buf.toString('base64'), mime });
    return {
      rating: r.rating, faces: (r.faces ?? []).map((f: any) => ({ ageMin: Number(f.age_min), box: f.box })),
      faceMatchScore: Number(r.face_match_score ?? 0), csamHashMatch: !!r.csam_hash_match,
      explicitBoxes: r.explicit_boxes ?? [], realPhotoFace: !!r.real_photo_face, engine: 'http',
    };
  }
}

export const moderation: ModerationDriver = config.MODERATION_DRIVER === 'http' ? new HttpModeration() : new MockModeration();
