'use client';
import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useI18n, LANGS } from '@/lib/i18n';
import { api } from '@/lib/api';
import { ErrorText, useAction } from '@/components/Form';

function Gate() {
  const { t, lang, setLang } = useI18n();
  const sp = useSearchParams();
  const next = sp.get('next') && sp.get('next')!.startsWith('/') && !sp.get('next')!.startsWith('//') ? sp.get('next')! : '/';
  const a = useAction();
  const enter = () => a.run(async () => {
    await api('/age-gate', { body: { confirm: true } });
    window.location.href = next;
  });
  return (
    <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,#2a1d2c,transparent_60%)] px-4">
      <div className="card w-full max-w-lg p-8 text-center">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border-2 border-accent font-display text-2xl text-accent">18+</div>
        <h1 className="font-display text-3xl">{t('gate.title')}</h1>
        <p className="mt-4 text-sm leading-relaxed text-white/80">{t('gate.body')}</p>
        {sp.get('unavailable') && <p className="mt-3 text-xs text-amber-300">Service temporarily unavailable. Please try again.</p>}
        <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:justify-center">
          <button onClick={enter} className="btn-primary px-6 py-3 text-base">{t('gate.confirm')}</button>
          <a href="https://www.google.com" className="btn-ghost px-6 py-3 text-base" rel="noreferrer">{t('gate.leave')}</a>
        </div>
        <div className="mt-3"><ErrorText error={a.error} /></div>
        <p className="mt-6 text-xs leading-relaxed text-muted">{t('gate.fine')}</p>
        <div className="mt-4 flex justify-center gap-3 text-xs text-muted">
          {LANGS.map((l) => <button key={l.code} onClick={() => setLang(l.code)} className={lang === l.code ? 'text-white' : 'hover:text-white'}>{l.label}</button>)}
        </div>
        <div className="mt-3 flex justify-center gap-3 text-[11px] text-muted"><a href="/legal/terms">Terms</a><a href="/legal/privacy">Privacy</a><a href="/legal/content-statement">Content statement</a></div>
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Gate /></Suspense>; }
