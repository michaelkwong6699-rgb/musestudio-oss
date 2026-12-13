'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, Pill, act, fmt, useLoad } from '@/components/admin/kit';

export default function Legal() {
  const { data, reload } = useLoad<any>('/admin/legal-holds');
  const [open, setOpen] = useState<string | null>(null);
  const { data: h } = useLoad<any>(open ? `/admin/legal-holds/${open}` : null);
  const [rep, setRep] = useState({ reported_to: 'NCMEC CyberTipline', reported_ref: '' });
  return (
    <div className="space-y-4">
      <PageTitle>法律保全</PageTitle>
      <p className="rounded-lg bg-rose-500/10 px-4 py-3 text-sm text-rose-200">疑似 CSAM：账号已自动冻结，证据已保全（不复制图像本体）。请按 SOP 在 24 小时内向 NCMEC / 当地 INHOPE 热线报告并记录回执号。严禁下载、转发或在本后台查看原图。</p>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>创建</th><th>分类</th><th>用户</th><th>状态</th><th>上报对象</th><th>回执号</th><th /></tr></thead>
        <tbody>{data?.items.map((x: any) => <tr key={x.id}><td className="text-xs">{fmt(x.created_at)}</td><td>{x.category}</td><td className="text-xs">{x.user_id ? <Link className="hover:text-accent" href={`/admin/users/${x.user_id}`}>{x.email}</Link> : '—'}</td><td><Pill v={x.status} /></td><td>{x.reported_to ?? '—'}</td><td>{x.reported_ref ?? '—'}</td><td><button className="btn-ghost" onClick={() => setOpen(x.id)}>详情</button></td></tr>)}</tbody></table>{!data?.items.length && <p className="p-4 text-muted">无保全记录</p>}</div>
      {h && (
        <Panel title={`保全 ${h.id.slice(0, 8)}`} actions={<button className="text-muted" onClick={() => setOpen(null)}>×</button>}>
          <pre className="max-h-80 overflow-auto rounded-lg bg-panel2 p-3 text-xs">{JSON.stringify(h.evidence, null, 2)}</pre>
          {h.status === 'open' && <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input className="input" placeholder="上报机构" value={rep.reported_to} onChange={(e) => setRep({ ...rep, reported_to: e.target.value })} />
            <input className="input" placeholder="回执 / 案件号" value={rep.reported_ref} onChange={(e) => setRep({ ...rep, reported_ref: e.target.value })} />
            <button className="btn-danger" onClick={() => act(() => api(`/admin/legal-holds/${h.id}`, { method: 'PATCH', body: { status: 'reported', ...rep } }), () => { setOpen(null); reload(); })}>标记已上报</button>
          </div>}
          {h.status === 'reported' && <button className="btn-ghost mt-3" onClick={() => act(() => api(`/admin/legal-holds/${h.id}`, { method: 'PATCH', body: { status: 'closed' } }), () => { setOpen(null); reload(); })}>结案</button>}
        </Panel>
      )}
    </div>
  );
}
