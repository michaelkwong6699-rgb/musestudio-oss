'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, ApiErr } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { AuthCard, ErrorText, Field, useAction } from '@/components/Form';

export default function Login() {
  const { t } = useI18n();
  const { refresh } = useMe();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [totp, setTotp] = useState('');
  const [needTotp, setNeedTotp] = useState(false); const [magicSent, setMagicSent] = useState(false);
  const a = useAction();
  const submit = (e: React.FormEvent) => { e.preventDefault(); a.run(async () => {
    try {
      const r = await api('/auth/login', { body: { email, password, totp: totp || undefined } });
      await refresh();
      window.location.href = r.staff ? '/admin' : '/studio';
    } catch (err) { if (err instanceof ApiErr && err.code === 'TOTP_REQUIRED') { setNeedTotp(true); return; } throw err; }
  }); };
  const magic = () => a.run(async () => { await api('/auth/magic-link', { body: { email } }); setMagicSent(true); });
  return (
    <AuthCard title={t('nav.login')}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Email"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Field>
        <Field label="Password"><input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></Field>
        {needTotp && <Field label="2FA code"><input className="input tracking-[0.4em]" inputMode="numeric" maxLength={6} autoFocus value={totp} onChange={(e) => setTotp(e.target.value)} /></Field>}
        <ErrorText error={a.error} />
        <button className="btn-primary w-full" disabled={a.busy}>{t('nav.login')}</button>
      </form>
      <button className="w-full text-xs text-muted hover:text-white" onClick={magic} disabled={!email || a.busy}>Email me a sign-in link instead</button>
      {magicSent && <p className="text-sm text-emerald-300">If the account exists, a link is on its way.</p>}
      <p className="text-center text-sm text-muted">No account? <Link className="text-accent" href="/register">{t('nav.register')}</Link></p>
    </AuthCard>
  );
}
