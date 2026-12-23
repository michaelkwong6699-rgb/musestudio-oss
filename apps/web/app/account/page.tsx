'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useMe } from '@/lib/me';
import { ErrorText, useAction } from '@/components/Form';

export default function Account() {
  const { t } = useI18n();
  const { me, refresh } = useMe();
  const a = useAction();
  const [twofa, setTwofa] = useState<any>(null);
  const [code, setCode] = useState('');
  const [year, setYear] = useState('');
  if (!me) return <p className="text-muted"><Link href="/login" className="text-accent">{t('nav.login')}</Link></p>;
  const startAv = () => a.run(async () => { const r = await api('/me/age-verification', { body: {} }); window.location.href = r.redirect_url; });
  const toggleNsfw = (v: boolean) => a.run(async () => { await api('/me/preferences', { method: 'PATCH', body: { nsfw_enabled: v } }); await refresh(); });
  const setup2fa = () => a.run(async () => setTwofa(await api('/me/2fa/setup', { body: {} })));
  const enable2fa = () => a.run(async () => { await api('/me/2fa/enable', { body: { code } }); setTwofa(null); await refresh(); });
  const saveYear = () => a.run(async () => { await api('/me/preferences', { method: 'PATCH', body: { birth_year: Number(year) } }); await refresh(); });
  const exportData = async () => { const d = await api('/me/export'); const b = new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }); const u = URL.createObjectURL(b); const l = document.createElement('a'); l.href = u; l.download = 'musestudio-export.json'; l.click(); };
  const del = () => a.run(async () => { if (prompt(t('ac.delete_prompt')) !== 'DELETE') return; await api('/me', { method: 'DELETE', body: { confirm: 'DELETE' } }); window.location.href = '/'; });
  const avNeeded = me.region.mode !== 'sfw_only' && !me.age_verified;
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="font-display text-3xl">{t('nav.account')}</h1>
      <ErrorText error={a.error} />
      <div className="card space-y-2 p-5 text-sm">
        <div className="flex justify-between"><span className="text-muted">{t('form.email')}</span><span>{me.email} {me.email_verified ? '✓' : <button className="text-accent" onClick={() => api('/auth/resend-verification', { body: {} })}>({t('ac.resend')})</button>}</span></div>
        <div className="flex justify-between"><span className="text-muted">{t('acct.region')}</span><span>{me.region.country}</span></div>
        {!me.birth_year_declared && (
          <div className="flex items-center gap-2"><span className="text-muted">{t('ac.birth_year')}</span><input className="input w-28" value={year} onChange={(e) => setYear(e.target.value)} placeholder="1995" /><button className="btn-ghost" onClick={saveYear}>{t('common.save')}</button></div>
        )}
      </div>
      <div className="card space-y-3 p-5">
        <h2 className="font-semibold">{t('acct.age')}</h2>
        <p className="text-sm text-muted">{t(`ac.${me.region.mode}`)}</p>
        <p className="text-sm">{me.age_verified ? `${t('acct.verified')} (${me.age_verified})` : t('acct.not_verified')}</p>
        {avNeeded && <button className="btn-primary" onClick={startAv} disabled={a.busy}>{t('acct.verify')}</button>}
        <p className="text-xs text-muted">{t('ac.av_note')}</p>
        <label className={`flex items-center gap-3 text-sm ${me.nsfw_eligible ? '' : 'opacity-50'}`}>
          <input type="checkbox" disabled={!me.nsfw_eligible} checked={me.nsfw_enabled} onChange={(e) => toggleNsfw(e.target.checked)} /> {t('acct.nsfw')}
        </label>
        {me.region.warning_label && <p className="rounded bg-panel2 p-2 text-xs text-white/70">{me.region.warning_label}</p>}
        {me.region.force_censor && <p className="text-xs text-muted">{t('ac.mosaic')}</p>}
      </div>
      <div className="card space-y-3 p-5">
        <h2 className="font-semibold">{t('acct.2fa')}</h2>
        {me.totp_enabled ? <p className="text-sm text-emerald-300">{t('ac.enabled')} ✓</p> : twofa ? (
          <div className="space-y-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={twofa.qr_data_url} alt="2FA QR" className="h-40 w-40 rounded bg-white p-2" />
            <p className="font-mono text-xs text-muted">{twofa.secret}</p>
            <div className="flex gap-2"><input className="input w-32" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" /><button className="btn-primary" onClick={enable2fa}>{t('ac.enable')}</button></div>
          </div>
        ) : <button className="btn-ghost" onClick={setup2fa}>{t('ac.setup')}</button>}
      </div>
      <div className="card flex flex-wrap gap-3 p-5">
        <button className="btn-ghost" onClick={exportData}>{t('acct.export')}</button>
        <button className="btn-danger" onClick={del}>{t('acct.delete')}</button>
      </div>
    </div>
  );
}
