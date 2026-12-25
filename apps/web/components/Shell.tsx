'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { LANGS, useI18n } from '@/lib/i18n';
import { MeProvider, useMe } from '@/lib/me';
import { useDemo, useDemoLogin } from '@/lib/demo';
import { api } from '@/lib/api';

function Nav() {
  const { t, lang, setLang } = useI18n();
  const { me, loading, refresh } = useMe();
  const demo = useDemo();
  const tryDemo = useDemoLogin();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  const link = (href: string, label: string) => (
    <Link href={href} className={`rounded-full px-3 py-1.5 text-sm ${path.startsWith(href) ? 'bg-panel2 text-white' : 'text-muted hover:text-white'}`}>{label}</Link>
  );
  const logout = async () => { await api('/auth/logout', { method: 'POST', body: {} }); await refresh(); router.push('/'); };
  const isStaff = me && me.role !== 'user';
  return (
    <header className="sticky top-0 z-30 border-b border-line/70 bg-ink/85 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center gap-2 px-4 py-3">
        <Link href="/" className="mr-3 font-display text-xl tracking-wide">Muse<span className="text-accent">Studio</span></Link>
        <nav className="hidden items-center gap-1 md:flex">
          {link('/gallery', t('nav.gallery'))}{link('/studio', t('nav.studio'))}
          {me && link('/my', t('nav.my'))}{me && link('/credits', t('nav.credits'))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as any)} className="rounded-full border border-line bg-panel px-2 py-1 text-xs text-muted">
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          {me ? (
            <>
              <Link href="/credits" className="hidden rounded-full border border-gold/40 px-3 py-1 text-xs text-gold sm:inline">◆ {me.credits.available.toLocaleString()}</Link>
              {isStaff && <Link href="/admin" className="btn-ghost !px-3 !py-1 text-xs">{t('nav.admin')}</Link>}
              <button onClick={() => setOpen(!open)} className="btn-ghost !px-3 !py-1 text-xs">{me.display_name ?? me.email.split('@')[0]} ▾</button>
            </>
          ) : demo ? (
            <button onClick={tryDemo.start} disabled={tryDemo.busy || loading} className="btn-primary !py-1.5">{t('demo.try')}</button>
          ) : (
            <>
              <Link href="/login" className="text-sm text-muted hover:text-white">{t('nav.login')}</Link>
              <Link href="/register" className="btn-primary !py-1.5">{t('nav.register')}</Link>
            </>
          )}
        </div>
      </div>
      {open && me && (
        <div className="absolute right-4 top-14 w-52 rounded-xl border border-line bg-panel p-2 shadow-xl">
          {[['/my', t('nav.my')], ['/credits', t('nav.credits')], ['/account', t('nav.account')], ['/support', t('nav.support')]].map(([h, l]) => (
            <Link key={h} href={h} className="block rounded-lg px-3 py-2 text-sm hover:bg-panel2">{l}</Link>
          ))}
          <button onClick={logout} className="block w-full rounded-lg px-3 py-2 text-left text-sm text-muted hover:bg-panel2">{t('nav.logout')}</button>
        </div>
      )}
      <nav className="flex gap-1 overflow-x-auto px-4 pb-2 md:hidden">
        {link('/gallery', t('nav.gallery'))}{link('/studio', t('nav.studio'))}{me && link('/my', t('nav.my'))}
      </nav>
    </header>
  );
}

function Footer() {
  const { t } = useI18n();
  const [site, setSite] = useState<any>(null);
  useEffect(() => { fetch('/api/v1/site').then((r) => r.json()).then(setSite).catch(() => {}); }, []);
  return (
    <footer className="mt-20 border-t border-line/70 py-10 text-xs text-muted">
      <div className="mx-auto grid max-w-7xl gap-6 px-4 md:grid-cols-[2fr_3fr]">
        <div className="space-y-2">
          <p className="font-display text-base text-white">{site?.site_name ?? 'MuseStudio'}</p>
          <p>18+ · {t('gate.fine')}</p>
          <p>© {new Date().getFullYear()} {site?.legal_entity_name} · {site?.legal_entity_jurisdiction}</p>
        </div>
        <div className="flex flex-wrap content-start gap-x-5 gap-y-2">
          {[['terms', 'foot.terms'], ['privacy', 'foot.privacy'], ['aup', 'foot.aup'], ['content-statement', 'foot.statement'], ['contact', 'foot.contact']].map(([p, k]) => (
            <Link key={p} href={`/legal/${p}`} className="hover:text-white">{t(k)}</Link>
          ))}
          <Link href="/report-likeness" className="hover:text-white">{t('foot.likeness')}</Link>
        </div>
      </div>
    </footer>
  );
}

function DemoBar() {
  const { t } = useI18n();
  return <p role="note" className="bg-amber-500/15 px-4 py-2 text-center text-xs text-amber-200">{t('demo.bar')}</p>;
}

export function Shell({ children }: { children: ReactNode }) {
  const demo = useDemo();
  const path = usePathname();
  const bare = path.startsWith('/age-gate') || path.startsWith('/blocked') || path.startsWith('/admin');
  return (
    <MeProvider>
      {demo && <DemoBar />}
      {bare ? children : (<><Nav /><main className="mx-auto min-h-[70vh] max-w-7xl px-4 py-8">{children}</main><Footer /></>)}
      {!path.startsWith('/admin') && <script src="https://support-hub-black-ten.vercel.app/widget.js" data-site="musestudio" defer></script>}
    </MeProvider>
  );
}
