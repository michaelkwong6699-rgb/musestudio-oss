'use client';
import { use, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ErrorText, useAction } from '@/components/Form';

/** DEV ONLY: stands in for the NOWPayments hosted invoice. Each button sends a signed IPN through the real verification path. */
export default function MockInvoice({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [o, setO] = useState<any>(null);
  const [log, setLog] = useState<string[]>([]);
  const a = useAction();
  const load = () => api(`/payments/orders/${id}`).then(setO).catch((e) => a.setError(e.message));
  useEffect(() => { load(); }, [id]);
  const sim = (status: string, paid_ratio?: number) => a.run(async () => {
    const r = await api(`/payments/mock/${id}/simulate`, { body: { status, paid_ratio, pay_currency: o?.pay_currency ?? 'usdttrc20' } });
    setLog((l) => [`${status} → ${r.note ?? r.status}`, ...l]); load();
  });
  if (!o) return <ErrorText error={a.error} />;
  return (
    <div className="mx-auto max-w-lg card space-y-4 p-6">
      <p className="badge bg-amber-500/20 text-amber-300">Mock NOWPayments invoice · development only</p>
      <h1 className="font-display text-2xl">Pay ${o.price_amount} in {o.pay_currency ?? 'crypto'}</h1>
      <p className="font-mono text-xs text-muted">TMockAddress… (in production the hosted NOWPayments page shows the real address & QR)</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost" onClick={() => sim('waiting')}>waiting</button>
        <button className="btn-ghost" onClick={() => sim('confirming')}>confirming</button>
        <button className="btn-ghost" onClick={() => sim('partially_paid', 0.5)}>partially_paid 50%</button>
        <button className="btn-primary" onClick={() => sim('finished')}>finished</button>
        <button className="btn-ghost" onClick={() => sim('expired')}>expired</button>
        <button className="btn-ghost" onClick={() => sim('refunded')}>refunded</button>
      </div>
      <p className="text-sm">Order status: <b>{o.status}</b> · credits granted {o.credits_granted}/{o.credits_planned}</p>
      <ErrorText error={a.error} />
      <ul className="space-y-1 text-xs text-muted">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>
      <a className="btn-ghost" href={`/credits/orders/${id}`}>Return to merchant</a>
    </div>
  );
}
