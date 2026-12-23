'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useDemo } from '@/lib/demo';
import { useI18n } from '@/lib/i18n';
import { ErrorText, Field, useAction } from '@/components/Form';

/** T&S §4: "my likeness is being misused" — open to anyone, 48h takedown SLA, adds to do-not-generate list. */
export default function Likeness() {
  const { t } = useI18n();
  const demo = useDemo();
  const [f, setF] = useState({ email: '', target_id: '', detail: '' });
  const [done, setDone] = useState(false);
  const a = useAction();
  const submit = (e: React.FormEvent) => { e.preventDefault(); a.run(async () => { await api('/reports', { body: { target_type: 'likeness', target_id: f.target_id || 'n/a', reason: 'likeness_claim', detail: f.detail, email: f.email } }); setDone(true); }); };
  if (demo) return <p className="card mx-auto max-w-xl p-6 text-sm text-white/80">{t('demo.off')}</p>;
  return (
    <form onSubmit={submit} className="card mx-auto max-w-xl space-y-3 p-6">
      <h1 className="font-display text-2xl">Report misuse of your likeness · 肖像被冒用申诉</h1>
      <p className="text-sm text-muted">If an image here resembles you or someone you represent, tell us. We hide reported images immediately, review within 24 hours, remove confirmed matches within 48 hours and add them to our do-not-generate list. You don’t need an account.</p>
      {done ? <p className="text-emerald-300">Received. We will contact you by email.</p> : (<>
        <Field label="Your email"><input className="input" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="Image link or ID (optional)"><input className="input" value={f.target_id} onChange={(e) => setF({ ...f, target_id: e.target.value.split('/').pop() ?? '' })} /></Field>
        <Field label="Details"><textarea className="input" rows={5} required value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></Field>
        <ErrorText error={a.error} /><button className="btn-primary" disabled={a.busy}>Submit</button>
      </>)}
    </form>
  );
}
