'use client';
import Link from 'next/link';
import { use, useEffect, useState } from 'react';
import { api, ApiErr } from '@/lib/api';
import { useMe } from '@/lib/me';

export default function Order({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { refresh } = useMe();
  const [o, setO] = useState<any>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const r = await api(`/payments/orders/${id}`);
        if (stop) return;
        setO(r); setError('');
        if (['paid', 'expired', 'failed', 'refunded'].includes(r.status)) { refresh(); return; }
      } catch (e) {
        if (stop) return;
        if (e instanceof ApiErr && e.status < 500 && e.status !== 429) { setError(e.message); return; }
        // Connection hiccup: keep checking, the payment may still arrive.
      }
      setTimeout(tick, 4000);
    };
    tick(); return () => { stop = true; };
  }, [id]);
  if (!o) return <p className="text-muted">{error || '…'}</p>;
  const msg: Record<string, string> = { pending: 'Waiting for blockchain confirmation… 链上确认中…', paid: 'Payment complete — credits added. 已到账。', partial: 'Partially paid. Credits were added pro-rata; you can contact support to top up the difference.', expired: 'This invoice expired. You can place a new order.', failed: 'Payment failed.', refunded: 'Payment refunded.', review: 'Under manual review.' };
  return (
    <div className="mx-auto max-w-md card space-y-3 p-6">
      <h1 className="font-display text-2xl">Order</h1>
      <p className="text-sm">{msg[o.status] ?? o.status}</p>
      <dl className="grid grid-cols-2 gap-y-1 text-sm"><dt className="text-muted">Amount</dt><dd>${o.price_amount}</dd><dt className="text-muted">Network</dt><dd>{o.pay_currency ?? '—'}</dd><dt className="text-muted">Credits</dt><dd>+{o.credits_granted} / {o.credits_planned}</dd><dt className="text-muted">Status</dt><dd>{o.np_status ?? o.status}</dd></dl>
      {o.status === 'pending' && o.invoice_url && <a className="btn-ghost w-full" href={o.invoice_url}>Open payment page</a>}
      <Link href="/credits" className="btn-primary w-full">Back to credits</Link>
    </div>
  );
}
