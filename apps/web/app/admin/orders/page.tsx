'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { PageTitle, Pill, fmt, useLoad, usd } from '@/components/admin/kit';

function Orders() {
  const sp = useSearchParams();
  const [f, setF] = useState({ status: sp.get('status') ?? '', q: '', currency: '', page: 1 });
  const [tab, setTab] = useState<'orders' | 'events'>('orders');
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '').map(([k, v]) => [k, String(v)])).toString();
  const { data } = useLoad<any>(`/admin/orders?${qs}`);
  const { data: ev } = useLoad<any>(tab === 'events' ? '/admin/payment-events' : null);
  return (
    <div>
      <PageTitle>充值订单 {data && <span className="badge bg-white/10">NOWPayments: {data.np_mode}</span>}</PageTitle>
      <div className="mb-3 flex gap-2"><button className={`chip ${tab === 'orders' ? 'chip-on' : ''}`} onClick={() => setTab('orders')}>订单</button><button className={`chip ${tab === 'events' ? 'chip-on' : ''}`} onClick={() => setTab('events')}>IPN / 回调日志</button></div>
      {tab === 'orders' ? <>
        <div className="mb-3 grid gap-2 sm:grid-cols-4">
          <input className="input sm:col-span-2" placeholder="邮箱 / 订单 ID / payment_id / invoice_id" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value, page: 1 })} />
          <select className="input" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value, page: 1 })}><option value="">所有状态</option>{['pending', 'partial', 'paid', 'failed', 'expired', 'refunded'].map((s) => <option key={s}>{s}</option>)}</select>
          <input className="input" placeholder="币种 (usdttrc20)" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value, page: 1 })} />
        </div>
        {data && <p className="mb-2 text-sm text-muted">{data.n} 单 · 已收 {usd(data.paid_usd)}</p>}
        <div className="card overflow-x-auto"><table className="data"><thead><tr><th>订单</th><th>用户</th><th>套餐</th><th>金额</th><th>币种</th><th>状态</th><th>NP 状态</th><th>积分</th><th>创建</th></tr></thead>
          <tbody>{data?.items.map((o: any) => (
            <tr key={o.id} className={o.stale ? 'bg-amber-500/5' : ''}><td><Link href={`/admin/orders/${o.id}`} className="font-mono text-xs hover:text-accent">{o.id.slice(0, 8)}</Link></td><td className="text-xs">{o.user_email}</td><td>{o.package_name}</td><td>{usd(o.price_amount)}</td><td>{o.pay_currency}</td><td><Pill v={o.status} />{o.stale && <span className="ml-1 text-xs text-amber-300">滞留</span>}</td><td className="text-xs">{o.np_status ?? '—'}</td><td>{o.credits_granted}</td><td className="text-xs">{fmt(o.created_at)}</td></tr>
          ))}</tbody></table></div>
        <div className="mt-3 flex justify-end gap-2"><button className="btn-ghost" disabled={f.page <= 1} onClick={() => setF({ ...f, page: f.page - 1 })}>上一页</button><button className="btn-ghost" disabled={!data || f.page * 50 >= data.n} onClick={() => setF({ ...f, page: f.page + 1 })}>下一页</button></div>
      </> : (
        <div className="card overflow-x-auto"><table className="data"><thead><tr><th>#</th><th>订单</th><th>来源</th><th>NP 状态</th><th>签名</th><th>已处理</th><th>说明</th><th>时间</th></tr></thead>
          <tbody>{ev?.items.map((e: any) => <tr key={e.id}><td>{e.id}</td><td>{e.order_id ? <Link href={`/admin/orders/${e.order_id}`} className="font-mono text-xs hover:text-accent">{e.order_id.slice(0, 8)}</Link> : '—'}</td><td>{e.source}</td><td>{e.np_status}</td><td>{e.signature_ok ? '✓' : <span className="text-rose-300">✗ 无效</span>}</td><td>{e.processed ? '✓' : '—'}</td><td className="text-xs">{e.process_note}</td><td className="text-xs">{fmt(e.received_at)}</td></tr>)}</tbody></table></div>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><Orders /></Suspense>; }
