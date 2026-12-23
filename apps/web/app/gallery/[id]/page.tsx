'use client';
import Link from 'next/link';
import { Fragment, use, useEffect, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useMe } from '@/lib/me';
import { ImageCard } from '@/components/ImageCard';
import { ReportButton } from '@/components/ReportButton';

export default function Detail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { t } = useI18n();
  const { me } = useMe();
  const [img, setImg] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api(`/gallery/${id}`).then(setImg).catch((e) => setErr(e.message)); }, [id]);
  if (err) return <p className="text-muted">{err}</p>;
  if (!img) return <p className="text-muted">{t('common.loading')}</p>;
  const fav = async () => {
    if (img.favorited) await api(`/favorites/${id}`, { method: 'DELETE' }); else await api('/favorites', { body: { image_id: id } });
    setImg({ ...img, favorited: !img.favorited });
  };
  const r = img.recipe;
  return (
    <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
      <ImageCard img={img} full warning={img.warning_label} />
      <div className="space-y-5">
        <p className="text-xs text-muted">{t('img.ai')} · C2PA {img.c2pa_manifest_id?.slice(9, 17)}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/studio?from=${id}`} className="btn-primary">{t('img.use')}</Link>
          {me && <button className="btn-ghost" onClick={fav}>{img.favorited ? '♥ ' + t('img.unfav') : '♡ ' + t('img.fav')}</button>}
          <ReportButton targetType="image" targetId={id} />
        </div>
        {r && (
          <div className="card p-4">
            <h3 className="mb-3 text-sm font-semibold">{t('img.recipe')}</h3>
            <dl className="grid grid-cols-[110px_1fr] gap-y-1.5 text-sm">
              {[['ethnicity', r.identity.ethnicity.join(', ')], ['age', r.identity.age], ['body', r.appearance.body], ['hair', `${r.appearance.hair.style} · ${r.appearance.hair.color}`],
                ['outfit', `${r.outfit.system}: ${r.outfit.items.join(', ')}`], ['pose', `${r.pose.asset_id ?? 'custom'} · ${r.pose.view}`], ['scene', `${r.scene.background} · ${r.scene.lighting} · ${r.scene.lens}`],
                ['style', r.style], ['rating', r.rating]].map(([k, v]) => (<Fragment key={String(k)}><dt className="text-muted">{t(`rc.${k}`)}</dt><dd>{String(v)}</dd></Fragment>))}
            </dl>
            <button className="mt-3 text-xs text-accent" onClick={() => navigator.clipboard.writeText(JSON.stringify(r, null, 2))}>{t('rc.copy')}</button>
          </div>
        )}
      </div>
    </div>
  );
}
