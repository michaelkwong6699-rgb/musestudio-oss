'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { ImageCard, Masonry, type Img } from '@/components/ImageCard';
import { useTaxonomy } from '@/lib/me';

export default function Home() {
  const { t, L } = useI18n();
  const tx = useTaxonomy();
  const [items, setItems] = useState<Img[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  useEffect(() => { api('/gallery?featured=1&limit=12').then((r) => { setItems(r.items); setWarning(r.warning_label); }).catch(() => {}); }, []);
  return (
    <div className="space-y-14">
      <section className="grid items-center gap-10 py-6 md:grid-cols-2">
        <div>
          <p className="mb-3 text-xs uppercase tracking-[0.3em] text-accent">Pose · Outfit · Character</p>
          <h1 className="font-display text-4xl leading-tight md:text-5xl">{t('home.title')}</h1>
          <p className="mt-5 max-w-lg text-white/75">{t('home.sub')}</p>
          <div className="mt-8 flex gap-3"><Link href="/studio" className="btn-primary px-6 py-3">{t('home.cta')}</Link><Link href="/gallery" className="btn-ghost px-6 py-3">{t('home.browse')}</Link></div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {items.slice(0, 6).map((i) => <ImageCard key={i.id} img={i} href={`/gallery/${i.id}`} warning={warning} />)}
        </div>
      </section>
      {tx && (
        <section>
          <div className="flex flex-wrap gap-2">
            {tx.ethnicities.map((e: any) => <Link key={e.code} href={`/gallery?ethnicity=${e.code}`} className="chip">{L(e.label)}</Link>)}
          </div>
        </section>
      )}
      <section>
        <h2 className="mb-4 font-display text-2xl">{t('home.featured')}</h2>
        <Masonry>{items.map((i) => <ImageCard key={i.id} img={i} href={`/gallery/${i.id}`} warning={warning} />)}</Masonry>
      </section>
    </div>
  );
}
