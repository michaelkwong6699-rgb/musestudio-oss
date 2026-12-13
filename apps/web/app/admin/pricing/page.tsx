'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, act, useLoad } from '@/components/admin/kit';

const cb = (c: any, x: any) => ({ label: c.label, network: c.network, address_hint: c.address_hint ?? undefined, enabled: c.enabled, featured: c.featured, sort: c.sort, ...x });

export default function Pricing() {
  const { data: pk, reload } = useLoad<any>('/admin/packages');
  const { data: cur, reload: rc } = useLoad<any>('/admin/currencies');
  const [n, setN] = useState({ name: '', price_usd: '', credits: '', bonus: '0', sort: '0' });
  return (
    <div className="space-y-5">
      <PageTitle>套餐与币种</PageTitle>
      <Panel title="积分套餐">
        <table className="data"><thead><tr><th>名称</th><th>价格 USD</th><th>积分</th><th>赠送</th><th>$/100 积分</th><th>排序</th><th>上架</th></tr></thead>
          <tbody>{pk?.items.map((p: any) => (
            <tr key={p.id}>
              <td><input className="input" defaultValue={p.name} onBlur={(e) => e.target.value !== p.name && act(() => api(`/admin/packages/${p.id}`, { method: 'PATCH', body: { name: e.target.value } }), reload)} /></td>
              <td><input className="input w-24" type="number" defaultValue={p.price_usd} onBlur={(e) => Number(e.target.value) !== p.price_usd && act(() => api(`/admin/packages/${p.id}`, { method: 'PATCH', body: { price_usd: Number(e.target.value) } }), reload)} /></td>
              <td><input className="input w-24" type="number" defaultValue={p.credits} onBlur={(e) => Number(e.target.value) !== p.credits && act(() => api(`/admin/packages/${p.id}`, { method: 'PATCH', body: { credits: Number(e.target.value) } }), reload)} /></td>
              <td><input className="input w-20" type="number" defaultValue={p.bonus} onBlur={(e) => Number(e.target.value) !== p.bonus && act(() => api(`/admin/packages/${p.id}`, { method: 'PATCH', body: { bonus: Number(e.target.value) } }), reload)} /></td>
              <td className="text-muted">${((p.price_usd / (p.credits + p.bonus)) * 100).toFixed(2)}</td>
              <td><input className="input w-16" type="number" defaultValue={p.sort} onBlur={(e) => Number(e.target.value) !== p.sort && act(() => api(`/admin/packages/${p.id}`, { method: 'PATCH', body: { sort: Number(e.target.value) } }), reload)} /></td>
              <td><input type="checkbox" checked={p.active} onChange={(e) => act(() => api(`/admin/packages/${p.id}`, { method: 'PATCH', body: { active: e.target.checked } }), reload)} /></td>
            </tr>))}</tbody></table>
        <form className="mt-4 grid gap-2 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); act(() => api('/admin/packages', { body: { name: n.name, price_usd: Number(n.price_usd), credits: Number(n.credits), bonus: Number(n.bonus), sort: Number(n.sort) } }), () => { setN({ name: '', price_usd: '', credits: '', bonus: '0', sort: '0' }); reload(); }); }}>
          <input className="input sm:col-span-2" placeholder="新套餐名称" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
          <input className="input" type="number" placeholder="价格 USD" value={n.price_usd} onChange={(e) => setN({ ...n, price_usd: e.target.value })} />
          <input className="input" type="number" placeholder="积分" value={n.credits} onChange={(e) => setN({ ...n, credits: e.target.value })} />
          <input className="input" type="number" placeholder="赠送" value={n.bonus} onChange={(e) => setN({ ...n, bonus: e.target.value })} />
          <button className="btn-primary">新增</button>
        </form>
      </Panel>
      <Panel title="支付币种（NOWPayments）">
        <table className="data"><thead><tr><th>代码</th><th>名称</th><th>网络</th><th>NP 可用</th><th>推荐</th><th>启用</th></tr></thead>
          <tbody>{cur?.items.map((c: any) => (
            <tr key={c.code}><td className="font-mono">{c.code}</td><td>{c.label}</td><td>{c.network}</td><td>{c.available_at_nowpayments ? '✓' : <span className="text-amber-300">未确认</span>}</td>
              <td><input type="checkbox" checked={c.featured} onChange={(e) => act(() => api(`/admin/currencies/${c.code}`, { method: 'PUT', body: cb(c, { featured: e.target.checked }) }), rc)} /></td>
              <td><input type="checkbox" checked={c.enabled} onChange={(e) => act(() => api(`/admin/currencies/${c.code}`, { method: 'PUT', body: cb(c, { enabled: e.target.checked }) }), rc)} /></td></tr>
          ))}</tbody></table>
      </Panel>
    </div>
  );
}
