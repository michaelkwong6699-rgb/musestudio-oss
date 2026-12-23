'use client';
import Link from 'next/link';
import { useState } from 'react';
import { DEMO_TRIES } from '@/lib/api';
import { useDemo } from '@/lib/demo';
import { useI18n } from '@/lib/i18n';

export type Img = { id: string; rating: string; url: string; thumb_url: string; width?: number; height?: number; censored?: boolean; style?: string; ethnicity?: string[]; status?: string };

const RATING_STYLE: Record<string, string> = { sfw: 'bg-emerald-500/20 text-emerald-300', suggestive: 'bg-amber-500/20 text-amber-300', nsfw: 'bg-rose-500/25 text-rose-300' };
export const RatingBadge = ({ r }: { r: string }) => <span className={`badge ${RATING_STYLE[r] ?? ''}`}>{r}</span>;

/** NSFW images are blurred by default and revealed on click (T&S §5); TW/HK show a warning label first. */
export function ImageCard({ img, href, warning, full }: { img: Img; href?: string; warning?: string | null; full?: boolean }) {
  const { t } = useI18n();
  const [revealed, setRevealed] = useState(img.rating !== 'nsfw');
  const demo = useDemo();
  // demo site: a picture made here exists in one copy of the site only, so a failed load is tried again (see lib/api.ts)
  const [tries, setTries] = useState(0);
  const url = full ? img.url : img.thumb_url;
  const src = tries ? `${url}${url.includes('?') ? '&' : '?'}try=${tries}` : url;
  const inner = (
    <div className="group relative overflow-hidden rounded-xl bg-panel2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="AI-generated fictional adult" loading="lazy" onError={() => { if (demo && tries < DEMO_TRIES) setTimeout(() => setTries(tries + 1), 100 + 50 * tries); }} width={img.width} height={img.height}
        className={`h-auto w-full transition duration-300 ${revealed ? '' : 'scale-110 blur-2xl'} ${href ? 'group-hover:opacity-90' : ''}`} />
      <div className="absolute left-2 top-2 flex gap-1"><RatingBadge r={img.rating} />{img.censored && <span className="badge bg-black/50 text-white">mosaic</span>}</div>
      {!revealed && (
        <button onClick={(e) => { e.preventDefault(); e.stopPropagation(); setRevealed(true); }}
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/40 p-4 text-center text-sm">
          <span className="font-semibold">18+</span>
          {warning && <span className="text-[11px] leading-snug text-white/80">{warning}</span>}
          <span className="btn-ghost !py-1 text-xs">{t('img.reveal')}</span>
        </button>
      )}
    </div>
  );
  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function Masonry({ children }: { children: React.ReactNode }) {
  return <div className="columns-2 gap-3 sm:columns-3 lg:columns-4 [&>*]:mb-3 [&>*]:block [&>*]:break-inside-avoid">{children}</div>;
}
