'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, useChargeOnce } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { SignInFirst } from '@/components/SignInFirst';
import { useMe } from '@/lib/me';
import { ImageCard, Masonry } from '@/components/ImageCard';

export default function My() {
  const { t } = useI18n();
  const { me } = useMe();
  const chargeOnce = useChargeOnce();
  const [tab, setTab] = useState<'images' | 'history' | 'characters' | 'favorites'>('images');
  const [images, setImages] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [chars, setChars] = useState<any[]>([]);
  const [favs, setFavs] = useState<any[]>([]);
  const [error, setError] = useState('');
  const load = () => {
    const failed = (e: Error) => setError(e.message);
    setError('');
    api('/images/mine').then((r) => setImages(r.items)).catch(failed); api('/generations').then((r) => setJobs(r.items)).catch(failed);
    api('/characters').then((r) => setChars(r.items)).catch(failed); api('/favorites').then((r) => setFavs(r.items)).catch(failed);
  };
  useEffect(() => { if (me) load(); }, [me?.id]);
  if (!me) return <SignInFirst />;
  const vary = async (id: string) => { try { await chargeOnce(`/images/${id}/variations`, {}); setTab('history'); setTimeout(load, 1500); } catch (e: any) { setError(e.message); } };
  const del = async (id: string) => { if (confirm(t('my.delete_image'))) { await api(`/images/${id}`, { method: 'DELETE' }).then(load, (e) => setError(e.message)); } };
  const delChar = async (id: string) => { if (confirm(t('my.delete_char'))) { await api(`/characters/${id}`, { method: 'DELETE' }).then(load, (e) => setError(e.message)); } };
  const tabs = [['images', t('my.images')], ['history', t('my.history')], ['characters', t('studio.characters')], ['favorites', t('img.fav')]] as const;
  return (
    <div className="space-y-5">
      <div className="flex gap-1">{tabs.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`chip ${tab === k ? 'chip-on' : ''}`}>{l}</button>)}</div>
      {error && <p className="text-sm text-rose-300">{error}</p>}
      {!error && !{ images, history: jobs, characters: chars, favorites: favs }[tab].length && <p className="text-sm text-muted">{t('my.empty')}</p>}
      {tab === 'images' && <Masonry>{images.map((i) => (
        <div key={i.id} className="space-y-1">
          <ImageCard img={i} warning={me.region.warning_label} />
          <div className="flex gap-2 text-xs"><a href={i.url} download className="text-accent">{t('my.download')}</a><button onClick={() => vary(i.id)} className="text-muted hover:text-white">{t('my.variation')}</button><button onClick={() => del(i.id)} className="text-muted hover:text-rose-300">{t('my.delete')}</button></div>
        </div>))}</Masonry>}
      {tab === 'history' && (
        <table className="data"><thead><tr><th>{t('my.time')}</th><th>{t('my.status')}</th><th>{t('my.rating')}</th><th>{t('nav.credits')}</th><th>{t('my.images')}</th></tr></thead><tbody>
          {jobs.map((j) => <tr key={j.id}><td className="text-xs">{new Date(j.created_at).toLocaleString()}</td><td>{t(`job.${j.status}`)}</td><td>{j.rating}</td><td>{j.credits_charged ?? j.credits_cost}</td><td>{j.images.length}/{j.image_count}</td></tr>)}
        </tbody></table>
      )}
      {tab === 'characters' && <div className="grid gap-3 sm:grid-cols-3">{chars.map((c) => (
        <div key={c.id} className="card p-4"><p className="font-semibold">{c.name}</p><p className="text-xs text-muted">{c.recipe.identity.ethnicity.join(', ')} · {c.recipe.identity.age}</p>
          <div className="mt-3 flex gap-2"><Link className="btn-ghost !py-1 text-xs" href="/studio">{t('my.use')}</Link><button className="text-xs text-muted" onClick={() => delChar(c.id)}>{t('my.delete')}</button></div></div>))}</div>}
      {tab === 'favorites' && <Masonry>{favs.map((i) => <ImageCard key={i.id} img={i} href={`/gallery/${i.id}`} warning={me.region.warning_label} />)}</Masonry>}
    </div>
  );
}
