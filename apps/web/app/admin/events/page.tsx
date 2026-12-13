'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle, Panel, Pill, fmt, useLoad } from '@/components/admin/kit';

export default function Events() {
  const [f, setF] = useState({ gate: '', category: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data } = useLoad<any>(`/admin/moderation/events?${qs}`);
  return (
    <div className="space-y-4">
      <PageTitle>拦截日志</PageTitle>
      <Panel title="近 7 天分类统计"><div className="flex flex-wrap gap-2">{data?.stats.map((s: any) => <button key={s.category} className={`chip ${f.category === s.category ? 'chip-on' : ''}`} onClick={() => setF({ ...f, category: f.category === s.category ? '' : s.category })}>{s.category} · {s.n}</button>)}</div></Panel>
      <div className="flex gap-2">{[['', '全部'], ['input', '输入'], ['upload', '上传'], ['output', '输出']].map(([v, l]) => <button key={v} className={`chip ${f.gate === v ? 'chip-on' : ''}`} onClick={() => setF({ ...f, gate: v })}>{l}</button>)}</div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>#</th><th>闸门</th><th>分类</th><th>用户</th><th>详情</th><th>时间</th></tr></thead>
        <tbody>{data?.items.map((e: any) => <tr key={e.id}><td>{e.id}</td><td><Pill v={e.gate} /></td><td>{e.category}</td><td className="text-xs">{e.user_id ? <Link className="hover:text-accent" href={`/admin/users/${e.user_id}`}>{e.email}</Link> : '—'}</td><td className="max-w-lg truncate font-mono text-[11px] text-muted">{JSON.stringify(e.detail)}</td><td className="text-xs">{fmt(e.created_at)}</td></tr>)}</tbody></table></div>
    </div>
  );
}
