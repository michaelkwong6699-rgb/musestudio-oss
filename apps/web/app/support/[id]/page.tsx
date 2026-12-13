'use client';
import { use, useEffect, useState } from 'react';
import { api } from '@/lib/api';

export default function Ticket({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [t, setT] = useState<any>(null);
  const [body, setBody] = useState('');
  const load = () => api(`/support/tickets/${id}`).then(setT);
  useEffect(() => { load(); }, [id]);
  if (!t) return null;
  const send = async () => { await api(`/support/tickets/${id}/messages`, { body: { body } }); setBody(''); load(); };
  return (
    <div className="mx-auto max-w-2xl space-y-3">
      <h1 className="font-display text-2xl">#{t.number} {t.subject}</h1><p className="text-xs text-muted">{t.category} · {t.status}</p>
      {t.messages.map((m: any) => <div key={m.id} className={`card p-3 text-sm ${m.author_kind === 'staff' ? 'border-accent/40' : ''}`}><p className="mb-1 text-xs text-muted">{m.author_kind === 'staff' ? 'Support' : 'You'} · {new Date(m.created_at).toLocaleString()}</p><p className="whitespace-pre-wrap">{m.body}</p></div>)}
      {t.status !== 'closed' && <div className="flex gap-2"><textarea className="input" rows={2} value={body} onChange={(e) => setBody(e.target.value)} /><button className="btn-primary" onClick={send} disabled={!body}>Reply</button></div>}
    </div>
  );
}
