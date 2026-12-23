'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { SignInFirst } from '@/components/SignInFirst';
import { useMe } from '@/lib/me';
import { ErrorText, Field, useAction } from '@/components/Form';

const CATS = ['general', 'payment', 'credits', 'account', 'age_verification', 'content', 'privacy', 'likeness'];
export default function Support() {
  const { t } = useI18n();
  const { me } = useMe();
  const [items, setItems] = useState<any[]>([]);
  const [f, setF] = useState({ subject: '', body: '', category: 'general' });
  const a = useAction();
  const load = () => api('/support/tickets').then((r) => setItems(r.items)).catch((e) => a.setError(e.message));
  useEffect(() => { if (me) load(); }, [me?.id]);
  if (!me) return <SignInFirst />;
  const submit = (e: React.FormEvent) => { e.preventDefault(); a.run(async () => { await api('/support/tickets', { body: f }); setF({ subject: '', body: '', category: 'general' }); load(); }); };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form onSubmit={submit} className="card space-y-3 p-5">
        <h1 className="font-display text-2xl">{t('su.title')}</h1>
        <Field label={t('su.category')}><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{CATS.map((c) => <option key={c} value={c}>{t(`su.${c}`)}</option>)}</select></Field>
        <Field label={t('su.subject')}><input className="input" required minLength={3} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} /></Field>
        <Field label={t('su.message')}><textarea className="input" required rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        <ErrorText error={a.error} /><button className="btn-primary" disabled={a.busy}>{t('su.send')}</button>
      </form>
      <div className="card p-5">
        <h2 className="mb-3 font-semibold">{t('su.mine')}</h2>
        <table className="data"><tbody>{items.map((x) => <tr key={x.id}><td><Link className="text-accent" href={`/support/${x.id}`}>#{x.number} {x.subject}</Link></td><td>{t(`su.${x.status}`)}</td><td className="text-xs text-muted">{new Date(x.last_message_at).toLocaleString()}</td></tr>)}</tbody></table>
      </div>
    </div>
  );
}
