'use client';
import Link from 'next/link';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, useChargeOnce } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useDemo } from '@/lib/demo';
import { useMe, useTaxonomy } from '@/lib/me';
import { ErrorText, useAction } from '@/components/Form';
import { Chip } from '@/components/Chip';
import { ImageCard } from '@/components/ImageCard';

type Recipe = any;
const DEFAULT: Recipe = {
  identity: { ethnicity: ['east_asian_chinese'], age: 25 },
  appearance: { body: 'slim', skin_tone: 'light', hair: { style: 'long_straight', color: 'black' }, eyes: 'dark_brown', makeup: 'natural', freckles: false, tattoos: false },
  outfit: { system: 'east_asian_traditional', items: ['qipao_red'] },
  pose: { asset_id: 'standing_relaxed', view: 'three_quarter' },
  scene: { background: 'palace_courtyard', lighting: 'golden_hour', lens: '85mm' },
  style: 'photoreal', rating: 'sfw', output: { count: 1, aspect: '2:3', resolution: 'standard', seed: null }, extra_text: '',
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="card space-y-3 p-4"><h3 className="text-xs font-semibold uppercase tracking-widest text-accent">{title}</h3>{children}</section>;
}
function Chips({ opts, value, onChange, L, multi, max }: { opts: any[]; value: string | string[]; onChange: (v: any) => void; L: (l: any) => string; multi?: boolean; max?: number }) {
  const has = (c: string) => (Array.isArray(value) ? value.includes(c) : value === c);
  const toggle = (c: string) => {
    if (!multi) return onChange(c);
    const arr = value as string[];
    if (arr.includes(c)) { if (arr.length > 1) onChange(arr.filter((x) => x !== c)); }
    else onChange(max && arr.length >= max ? [...arr.slice(1), c] : [...arr, c]);
  };
  return <div className="flex flex-wrap gap-1.5">{opts.map((o) => <Chip key={o.code} on={has(o.code)} onClick={() => toggle(o.code)}>{L(o.label ?? o.title) || o.code}{o.rating && o.rating !== 'sfw' ? ` · ${o.rating}` : ''}</Chip>)}</div>;
}
const Sel = ({ label, value, onChange, opts, L }: any) => (
  <label className="block"><span className="label">{label}</span>
    <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>{opts.map((o: any) => <option key={o.code} value={o.code}>{L(o.label ?? o.title) || o.code}</option>)}</select></label>
);

function Studio() {
  const { t, L } = useI18n();
  const demo = useDemo();
  const { me, loading, refresh } = useMe();
  const tx = useTaxonomy();
  const sp = useSearchParams();
  const [r, setR] = useState<Recipe>(DEFAULT);
  const [assets, setAssets] = useState<any[]>([]);
  const [chars, setChars] = useState<any[]>([]);
  const [characterId, setCharacterId] = useState<string | null>(null);
  const [est, setEst] = useState<any>(null);
  const [job, setJob] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const a = useAction();
  const chargeOnce = useChargeOnce();
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (path: string, v: any) => setR((prev: Recipe) => {
    const n = structuredClone(prev); const ks = path.split('.'); let o = n;
    for (const k of ks.slice(0, -1)) o = o[k];
    o[ks.at(-1)!] = v; return n;
  });

  useEffect(() => { api('/assets').then((x) => setAssets(x.items)).catch(() => {}); }, [me?.allowed_ratings.join()]);
  useEffect(() => { if (me) { api('/characters').then((x) => setChars(x.items)).catch(() => {}); api('/generations').then((x) => setHistory(x.items)).catch(() => {}); } }, [me?.id]);
  useEffect(() => {
    const from = sp.get('from');
    if (from) api(`/gallery/${from}`).then((img) => img.recipe && setR({ ...img.recipe, output: { ...img.recipe.output, seed: null } })).catch(() => {});
  }, [sp]);

  const byKind = (k: string) => assets.filter((x) => x.kind === k);
  const outfitOpts = useMemo(() => assets.filter((x) => x.kind === 'outfit' && x.outfit_system === r.outfit.system), [assets, r.outfit.system]);

  // live estimate
  useEffect(() => {
    if (!me) return;
    let stale = false;
    const show = (v: any) => { if (!stale) setEst(v); };
    const h = setTimeout(() => { api('/studio/estimate', { body: { recipe: r, character_id: characterId ?? undefined } }).then(show).catch((e) => show({ error: e.message })); }, 350);
    return () => { stale = true; clearTimeout(h); };
  }, [JSON.stringify(r), characterId, me?.id]);

  // poll job
  useEffect(() => {
    if (!job || !['queued', 'running'].includes(job.status)) return;
    const h = setInterval(async () => {
      // connection hiccup: ask again next second. "No such job" (the demo site lost it) is final, so the visitor can start again.
      const j = await api(`/generations/${job.id}`).catch((e) => (e.status === 404 ? { ...job, status: 'failed' } : null));
      if (!j) return;
      setJob(j);
      if (!['queued', 'running'].includes(j.status)) { refresh(); setHistory((hst) => [j, ...hst.filter((x) => x.id !== j.id)]); }
    }, 1000);
    return () => clearInterval(h);
  }, [job?.id, job?.status]);

  const generate = () => a.run(async () => {
    const res = await chargeOnce('/generations', { recipe: r, character_id: characterId ?? undefined });
    setJob(res.job ?? { id: res.job_id, status: res.status, images: [] });
    if (res.job) setHistory((hst) => [res.job, ...hst.filter((x) => x.id !== res.job.id)]);
    refresh();
  });
  const saveChar = () => a.run(async () => {
    const name = prompt(t('st.char_name')); if (!name) return;
    const c = await api('/characters', { body: { name, recipe: r } });
    setChars([c, ...chars]); setCharacterId(c.id);
  });
  const loadChar = (c: any) => { setCharacterId(c.id); setR({ ...r, identity: c.recipe.identity, appearance: c.recipe.appearance }); };
  const upload = () => a.run(async () => {
    const f = fileRef.current?.files?.[0]; if (!f) return;
    const fd = new FormData(); fd.append('file', f);
    const up = await api('/uploads/pose', { body: fd });
    setR({ ...r, pose: { view: r.pose.view, upload_id: up.id } });
  });

  if (!tx) return <p className="text-muted">{t('common.loading')}</p>;
  if (!me && loading) return <p className="text-muted">…</p>;
  if (!me) return <div className="card mx-auto max-w-md p-8 text-center"><p>{t('studio.login')}</p><Link href="/login" className="btn-primary mt-4">{t('nav.login')}</Link></div>;

  const locked = !!characterId;
  const ratingOpts = tx.ratings.map((x: string) => ({ code: x, label: { en: x.toUpperCase() } })).filter((x: any) => me.allowed_ratings.includes(x.code));

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="space-y-4">
        {!me.email_verified && <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-300">{t('studio.verify_email')}</p>}
        {chars.length > 0 && (
          <Section title={t('studio.characters')}>
            <div className="flex flex-wrap gap-1.5">
              <Chip on={!characterId} onClick={() => setCharacterId(null)}>{t('st.none')}</Chip>
              {chars.map((c) => <Chip key={c.id} on={characterId === c.id} onClick={() => loadChar(c)}>{c.name}</Chip>)}
            </div>
            {locked && <p className="text-xs text-muted">{t('st.locked')}</p>}
          </Section>
        )}
        <fieldset disabled={locked} className="space-y-4 disabled:opacity-60">
          <Section title={t('studio.identity')}>
            <Chips multi max={2} opts={tx.ethnicities} value={r.identity.ethnicity} onChange={(v) => set('identity.ethnicity', v)} L={L} />
            <label className="block"><span className="label">{t('studio.age')}: {r.identity.age}</span>
              <input type="range" min={tx.age.min} max={tx.age.max} value={r.identity.age} onChange={(e) => set('identity.age', Number(e.target.value))} className="w-full accent-[#e3a7c0]" /></label>
          </Section>
          <Section title={t('studio.appearance')}>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Sel label={t('st.body')} value={r.appearance.body} onChange={(v: string) => set('appearance.body', v)} opts={tx.bodies} L={L} />
              <Sel label={t('st.skin')} value={r.appearance.skin_tone} onChange={(v: string) => set('appearance.skin_tone', v)} opts={tx.skin_tones} L={L} />
              <Sel label={t('st.eyes')} value={r.appearance.eyes} onChange={(v: string) => set('appearance.eyes', v)} opts={tx.eyes} L={L} />
              <Sel label={t('st.hair')} value={r.appearance.hair.style} onChange={(v: string) => set('appearance.hair.style', v)} opts={byKind('hair')} L={L} />
              <Sel label={t('st.hair_color')} value={r.appearance.hair.color} onChange={(v: string) => set('appearance.hair.color', v)} opts={tx.hair_colors} L={L} />
              <Sel label={t('st.makeup')} value={r.appearance.makeup} onChange={(v: string) => set('appearance.makeup', v)} opts={byKind('makeup')} L={L} />
            </div>
            <div className="flex gap-4 text-sm">
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!r.appearance.freckles} onChange={(e) => set('appearance.freckles', e.target.checked)} /> {t('st.freckles')}</label>
              <label className="flex items-center gap-2"><input type="checkbox" checked={!!r.appearance.tattoos} onChange={(e) => set('appearance.tattoos', e.target.checked)} /> {t('st.tattoos')}</label>
            </div>
          </Section>
        </fieldset>
        <Section title={t('studio.outfit')}>
          <Chips opts={tx.outfit_systems} value={r.outfit.system} L={L} onChange={(v) => { const first = assets.find((x) => x.kind === 'outfit' && x.outfit_system === v); setR({ ...r, outfit: { system: v, items: first ? [first.code] : [] } }); }} />
          <Chips multi max={4} opts={outfitOpts} value={r.outfit.items} onChange={(v) => set('outfit.items', v)} L={L} />
        </Section>
        <Section title={t('studio.pose')}>
          <Chips opts={byKind('pose')} value={r.pose.asset_id ?? ''} onChange={(v) => setR({ ...r, pose: { asset_id: v, view: r.pose.view } })} L={L} />
          <Chips opts={tx.views} value={r.pose.view} onChange={(v) => set('pose.view', v)} L={L} />
          {!demo && <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{t('studio.upload_pose')}:</span>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="text-xs" />
            <button type="button" className="btn-ghost !py-1 text-xs" onClick={upload}>{t('st.upload')}</button>
            {r.pose.upload_id && <span className="badge bg-emerald-500/20 text-emerald-300">{t('st.custom_pose')}</span>}
            <span className="w-full">{t('st.no_photos')}</span>
          </div>}
        </Section>
        <Section title={t('studio.scene')}>
          <Chips opts={byKind('scene')} value={r.scene.background} onChange={(v) => set('scene.background', v)} L={L} />
          <div className="grid grid-cols-2 gap-3">
            <Sel label={t('st.lighting')} value={r.scene.lighting} onChange={(v: string) => set('scene.lighting', v)} opts={tx.lighting} L={L} />
            <Sel label={t('st.lens')} value={r.scene.lens} onChange={(v: string) => set('scene.lens', v)} opts={tx.lenses} L={L} />
          </div>
        </Section>
        <Section title={t('studio.style')}>
          <Chips opts={tx.styles} value={r.style} onChange={(v) => set('style', v)} L={L} />
          <Chips opts={ratingOpts} value={r.rating} onChange={(v) => set('rating', v)} L={L} />
          {me.needs.some((n) => n.startsWith('age_verification')) && <p className="text-xs text-muted">More ratings unlock after <Link className="text-accent" href="/account">age verification</Link>.</p>}
          {me.nsfw_eligible && !me.nsfw_enabled && <p className="text-xs text-muted">Adult content is off. Turn it on in <Link className="text-accent" href="/account">Account</Link>.</p>}
        </Section>
        <Section title={t('studio.output')}>
          <div className="grid grid-cols-3 gap-3">
            <Sel label={t('st.count')} value={r.output.count} onChange={(v: string) => set('output.count', Number(v))} opts={[1, 2, 3, 4].map((n) => ({ code: n, label: { en: String(n) } }))} L={L} />
            <Sel label={t('st.aspect')} value={r.output.aspect} onChange={(v: string) => set('output.aspect', v)} opts={tx.aspects.map((x: string) => ({ code: x, label: { en: x } }))} L={L} />
            <Sel label={t('st.resolution')} value={r.output.resolution} onChange={(v: string) => set('output.resolution', v)} opts={tx.resolutions.map((x: string) => ({ code: x, label: { en: t(x === 'hd' ? 'st.hd' : 'st.standard') } }))} L={L} />
          </div>
          <label className="block"><span className="label">{t('studio.extra')}</span>
            <textarea className="input" maxLength={300} rows={2} value={r.extra_text} onChange={(e) => set('extra_text', e.target.value)} /></label>
        </Section>
      </div>

      <aside className="space-y-4 lg:sticky lg:top-20 lg:h-fit">
        <div className="card space-y-3 p-4">
          <div className="flex items-baseline justify-between">
            <span className="text-sm text-muted">{t('studio.cost')}</span>
            <span className="font-display text-2xl text-gold">{est?.credits ?? '—'} <span className="text-xs text-muted">{t('studio.credits')}</span></span>
          </div>
          <p className="text-xs text-muted">{t('st.balance')} ◆ {me.credits.available}{me.credits.promo_available ? ` (${t('st.bonus', { n: me.credits.promo_available })})` : ''}</p>
          {est?.warnings?.includes('CONTENT_POLICY') && <p className="text-xs text-rose-300">{t('st.policy')}</p>}
          {est?.warnings?.includes('NO_PROVIDER_AVAILABLE') && <p className="text-xs text-amber-300">{t('st.no_provider')}</p>}
          {est?.error && <p className="text-xs text-rose-300">{est.error}</p>}
          <ErrorText error={a.error} />
          <button className="btn-primary w-full py-3" onClick={generate} disabled={a.busy || !me.email_verified || (job && ['queued', 'running'].includes(job.status))}>{t('studio.generate')}</button>
          {me.credits.available < (est?.credits ?? 0) && <Link href="/credits" className="btn-ghost w-full">{t('cr.buy')}</Link>}
          {!locked && <button className="w-full text-xs text-muted hover:text-white" onClick={saveChar}>＋ {t('studio.save_char')}</button>}
        </div>
        {job && (
          <div className="card space-y-3 p-4">
            <h3 className="text-sm font-semibold">{t('studio.results')}</h3>
            {['queued', 'running'].includes(job.status) && <div className="flex items-center gap-2 text-sm text-muted"><span className="h-3 w-3 animate-ping rounded-full bg-accent" />{t('studio.running')}</div>}
            {job.status === 'blocked_input' || job.status === 'blocked_output' ? <p className="text-sm text-rose-300">{t('studio.blocked')}</p> : null}
            {job.status === 'failed' && <p className="text-sm text-amber-300">{t('studio.failed')}</p>}
            {job.status === 'partial' && <p className="text-xs text-amber-300">{job.blocked_count > 0 ? t('st.withheld', { n: job.blocked_count }) : t('st.missing', { n: job.image_count - job.images.length })}</p>}
            <div className="grid grid-cols-2 gap-2">{job.images?.map((i: any) => <ImageCard key={i.id} img={i} warning={me.region.warning_label} />)}</div>
            {job.credits_charged != null && <p className="text-xs text-muted">{t('st.charged', { n: job.credits_charged })}</p>}
          </div>
        )}
        {history.length > 0 && (
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-semibold">{t('st.recent')}</h3>
            <div className="grid grid-cols-4 gap-1.5">
              {history.flatMap((h) => h.images).slice(0, 16).map((i: any) => <ImageCard key={i.id} img={i} warning={me.region.warning_label} />)}
            </div>
            <Link href="/my" className="mt-2 block text-right text-xs text-accent">{t('st.all')} →</Link>
          </div>
        )}
      </aside>
    </div>
  );
}
export default function Page() { return <Suspense><Studio /></Suspense>; }
