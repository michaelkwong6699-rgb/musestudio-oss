'use client';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useMe, useTaxonomy } from '@/lib/me';
import { Chip } from '@/components/Chip';
import { ImageCard, Masonry, type Img } from '@/components/ImageCard';

function Gallery() {
  const { t, L } = useI18n();
  const tx = useTaxonomy();
  const { me } = useMe();
  const sp = useSearchParams();
  const router = useRouter();
  const [items, setItems] = useState<Img[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const qs = sp.toString();
  const [error, setError] = useState('');
  const latest = useRef(0);
  const load = async (c?: string | null) => {
    const n = ++latest.current; // answers for an earlier filter are dropped
    setLoading(true); setError('');
    const p = new URLSearchParams(qs); if (c) p.set('cursor', c);
    const r = await api(`/gallery?${p}`).catch((e) => { if (n === latest.current) { setError(e.message); setLoading(false); } return null; });
    if (!r || n !== latest.current) return;
    setItems((prev) => (c ? [...prev, ...r.items] : r.items)); setCursor(r.next_cursor); setWarning(r.warning_label); setLoading(false);
  };
  useEffect(() => { load(null); }, [qs]);
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(qs); if (v && p.get(k) !== v) p.set(k, v); else p.delete(k); router.push(`/gallery?${p}`); };
  const Row = ({ k, label, opts }: { k: string; label: string; opts: { code: string; label: any }[] }) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-24 shrink-0 text-xs text-muted">{label}</span>
      {opts.map((o) => <Chip key={o.code} on={sp.get(k) === o.code} onClick={() => set(k, o.code)}>{L(o.label) || o.code}</Chip>)}
    </div>
  );
  const ratings = (me?.allowed_ratings ?? ['sfw']).map((r) => ({ code: r, label: { en: r.toUpperCase() } }));
  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <aside className="card h-fit space-y-3 p-4 lg:sticky lg:top-20">
        <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{t('gal.filters')}</h2>{qs && <button className="text-xs text-muted" onClick={() => router.push('/gallery')}>{t('gal.all')}</button>}</div>
        {tx && (<>
          <Row k="ethnicity" label={t('gal.ethnicity')} opts={tx.ethnicities} />
          <Row k="outfit" label={t('gal.outfit')} opts={tx.outfit_systems} />
          <Row k="style" label={t('gal.style')} opts={tx.styles} />
          <Row k="view" label={t('gal.view')} opts={tx.views} />
          <Row k="rating" label={t('gal.rating')} opts={ratings} />
        </>)}
      </aside>
      <section>
        {error && <p className="mb-3 text-sm text-rose-300">{error} <button className="text-accent" onClick={() => load(null)}>↻</button></p>}
        {!loading && !error && !items.length && <p className="text-muted">{t('gal.empty')}</p>}
        <Masonry>{items.map((i) => <ImageCard key={i.id} img={i} href={`/gallery/${i.id}`} warning={warning} />)}</Masonry>
        {cursor && <div className="mt-6 text-center"><button className="btn-ghost" onClick={() => load(cursor)} disabled={loading}>{t('gal.more')}</button></div>}
      </section>
    </div>
  );
}
export default function Page() { return <Suspense><Gallery /></Suspense>; }
