'use client';
import { useState } from 'react';
import { PageTitle, fmt, useLoad } from '@/components/admin/kit';

export default function Audit() {
  const [f, setF] = useState({ actor: '', action: '', target: '' });
  const [before, setBefore] = useState<number | null>(null);
  const qs = new URLSearchParams(Object.entries({ ...f, before: before ?? '' }).filter(([, v]) => v !== '').map(([k, v]) => [k, String(v)])).toString();
  const { data } = useLoad<any>(`/admin/audit-logs?${qs}`);
  const items = data?.items ?? [];
  return (
    <div>
      <PageTitle>审计日志</PageTitle>
      <p className="mb-3 text-sm text-muted">只追加，不可修改或删除。</p>
      <div className="mb-3 grid gap-2 sm:grid-cols-3">
        <input className="input" placeholder="操作人邮箱" value={f.actor} onChange={(e) => { setBefore(null); setF({ ...f, actor: e.target.value }); }} />
        <input className="input" placeholder="动作，如 credits." value={f.action} onChange={(e) => { setBefore(null); setF({ ...f, action: e.target.value }); }} />
        <input className="input" placeholder="对象，如 user:..." value={f.target} onChange={(e) => { setBefore(null); setF({ ...f, target: e.target.value }); }} />
      </div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>#</th><th>时间</th><th>操作人</th><th>动作</th><th>对象</th><th>IP</th><th>详情</th></tr></thead>
        <tbody>{items.map((l: any) => <tr key={l.id}><td>{l.id}</td><td className="whitespace-nowrap text-xs">{fmt(l.created_at)}</td><td className="text-xs">{l.actor_email ?? 'system'}</td><td className="font-mono text-xs">{l.action}</td><td className="font-mono text-xs">{l.target}</td><td className="text-xs">{l.ip}</td>
          <td className="max-w-md"><details><summary className="cursor-pointer text-xs text-muted">查看</summary><pre className="overflow-x-auto text-[11px]">{JSON.stringify(l.diff ?? l.detail ?? l.meta, null, 2)}</pre></details></td></tr>)}</tbody></table></div>
      {items.length === 200 && <button className="btn-ghost mt-3" onClick={() => setBefore(items[items.length - 1].id)}>更早</button>}
    </div>
  );
}
