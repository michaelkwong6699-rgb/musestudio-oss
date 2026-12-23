'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useDemo, useDemoLogin } from '@/lib/demo';
import { useMe } from '@/lib/me';
import { AuthCard, ErrorText, Field, useAction } from '@/components/Form';

const COUNTRIES = ['US', 'GB', 'CA', 'DE', 'FR', 'IT', 'ES', 'NL', 'SE', 'PL', 'PT', 'IE', 'JP', 'TW', 'HK', 'KR', 'SG', 'BR', 'AR', 'CL', 'CO', 'PE', 'MX', 'AU', 'NZ', 'CH', 'NO', 'TH', 'PH', 'VN'];

export default function Register() {
  const { t, lang } = useI18n();
  const { refresh } = useMe();
  const [f, setF] = useState({ email: '', password: '', birth_year: '', country_code: 'US', accept: false });
  const [done, setDone] = useState<any>(null);
  const demo = useDemo();
  const tryDemo = useDemoLogin();
  const a = useAction();
  const year = new Date().getFullYear();
  const submit = (e: React.FormEvent) => { e.preventDefault(); a.run(async () => {
    const r = await api('/auth/register', { body: { email: f.email, password: f.password, birth_year: Number(f.birth_year), country_code: f.country_code, accept_terms: f.accept, locale: lang } });
    await refresh(); setDone(r);
  }); };
  if (demo) return (
    <AuthCard title={t('nav.register')}>
      <p className="text-sm text-white/80">{t('demo.login')}</p>
      <button className="btn-primary w-full" onClick={tryDemo.start} disabled={tryDemo.busy}>{t('demo.try')}</button>
      <ErrorText error={tryDemo.error} />
    </AuthCard>
  );
  if (done) return (
    <AuthCard title="Check your email">
      <p className="text-sm text-white/80">We sent a verification link to {f.email}. Verify to start generating and receive your SFW welcome credits.</p>
      {done.dev_verify_token && <Link className="btn-ghost" href={`/verify-email?token=${done.dev_verify_token}`}>[dev] Verify now</Link>}
    </AuthCard>
  );
  return (
    <AuthCard title={t('nav.register')}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Email"><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Password (10+ characters)"><input className="input" type="password" minLength={10} required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} autoComplete="new-password" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Birth year"><select className="input" required value={f.birth_year} onChange={(e) => setF({ ...f, birth_year: e.target.value })}>
            <option value="">—</option>{Array.from({ length: 90 }, (_, i) => year - i).map((y) => <option key={y} value={y}>{y}</option>)}</select></Field>
          <Field label="Country / region"><select className="input" value={f.country_code} onChange={(e) => setF({ ...f, country_code: e.target.value })}>
            {COUNTRIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        </div>
        <label className="flex items-start gap-2 text-xs text-white/80">
          <input type="checkbox" className="mt-0.5" checked={f.accept} onChange={(e) => setF({ ...f, accept: e.target.checked })} required />
          <span>I confirm I am an adult and accept the <Link className="text-accent" href="/legal/terms">Terms</Link>, <Link className="text-accent" href="/legal/aup">Acceptable Use Policy</Link> and <Link className="text-accent" href="/legal/privacy">Privacy Policy</Link>. I understand that generating real people or minors is prohibited and leads to a permanent ban.</span>
        </label>
        <ErrorText error={a.error} />
        <button className="btn-primary w-full" disabled={a.busy}>{t('nav.register')}</button>
      </form>
    </AuthCard>
  );
}
