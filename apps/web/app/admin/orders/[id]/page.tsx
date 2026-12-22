'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Fragment, useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, Pill, coin, fmt, useLoad, usd } from '@/components/admin/kit';

export default function Order() {
  const { id } = useParams<{ id: string }>();
  const { data: d, reload } = useLoad<any>(`/admin/orders/${id}`);
  const [msg, setMsg] = useState('');
  if (!d) return <p className="text-muted">加载中…</p>;
  const o = d.order;
  const sync = async () => { try { const r = await api(`/admin/orders/${id}/sync`, { body: {} }); setMsg(r.note ?? '已同步'); reload(); } catch (e: any) { setMsg(e.message); } };
  return (
    <div className="space-y-4">
      <PageTitle actions={<><button className="btn-primary" onClick={sync}>与 NOWPayments 同步</button><Link href="/admin/orders" className="btn-ghost">← 订单</Link></>}>订单 <span className="font-mono text-base">{o.id.slice(0, 8)}</span> <Pill v={o.status} /></PageTitle>
      {msg && <p className="rounded-lg bg-panel2 px-3 py-2 text-sm">{msg}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="订单信息"><dl className="grid grid-cols-[9rem_1fr] gap-y-1 text-sm">
          {[['用户', <Link key="u" className="text-accent" href={`/admin/users/${o.user_id}`}>{o.user_email}</Link>], ['金额', usd(o.price_amount)], ['支付币种', o.pay_currency], ['应付 / 实付', `${coin(o.pay_amount)} / ${coin(o.actually_paid)}`], ['NP invoice', o.np_invoice_id ?? '—'], ['NP payment', o.np_payment_id ?? '—'], ['NP 状态', o.np_status ?? '—'], ['已发积分', o.credits_granted], ['创建', fmt(o.created_at)], ['到账', fmt(o.paid_at)]].map(([k, v]) => <Fragment key={String(k)}><dt className="text-muted">{k}</dt><dd className="break-all">{v as any}</dd></Fragment>)}
        </dl></Panel>
        <Panel title="账本流水">{d.ledger.length ? <table className="data"><tbody>{d.ledger.map((t: any) => <tr key={t.id}><td>{t.type}</td><td>{t.memo}</td><td className="text-xs">{fmt(t.created_at)}</td></tr>)}</tbody></table> : <p className="text-muted">尚未入账</p>}</Panel>
      </div>
      <Panel title="回调事件（原始载荷）">
        <div className="space-y-2">{d.events.map((e: any) => (
          <details key={e.id} className="rounded-lg bg-panel2 p-2 text-sm"><summary className="cursor-pointer">#{e.id} · {e.source} · {e.np_status} · 签名 {e.signature_ok ? '✓' : '✗'} · {e.process_note} · {fmt(e.received_at)}</summary><pre className="mt-2 overflow-x-auto text-xs">{JSON.stringify(e.payload, null, 2)}</pre></details>
        ))}{!d.events.length && <p className="text-muted">无回调</p>}</div>
      </Panel>
    </div>
  );
}
