'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle, Pill, fmt, useLoad } from '@/components/admin/kit';

const REASON: Record<string, string> = { minor: '疑似未成年', real_person: '真人肖像', non_consensual: '非自愿', illegal: '违法', likeness_claim: '肖像权申诉', other: '其他' };

export default function Queue() {
  const [status, setStatus] = useState('open');
  const { data } = useLoad<any>(`/admin/moderation/queue?status=${status}`);
  return (
    <div>
      <PageTitle>审核队列</PageTitle>
      <p className="mb-3 text-sm text-muted">按严重度排序：未成年 &gt; 真人 / 非自愿 &gt; 违法 &gt; 其他。SLA：严重度 1 为 1 小时，2 为 24 小时，其余 72 小时。</p>
      <div className="mb-3 flex gap-2">{[['open', '未结'], ['actioned', '已处置'], ['dismissed', '已驳回'], ['escalated', '已上报']].map(([v, l]) => <button key={v} className={`chip ${status === v ? 'chip-on' : ''}`} onClick={() => setStatus(v)}>{l}</button>)}</div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>严重度</th><th>原因</th><th>对象</th><th>举报人</th><th>状态</th><th>SLA 截止</th><th>提交</th></tr></thead>
        <tbody>{data?.items.map((r: any) => (
          <tr key={r.id} className={r.overdue && ['open', 'in_review'].includes(r.status) ? 'bg-rose-500/10' : ''}>
            <td><span className={`badge ${r.severity === 1 ? 'bg-rose-500/30 text-rose-200' : r.severity === 2 ? 'bg-amber-500/20 text-amber-200' : 'bg-white/10'}`}>S{r.severity}</span></td>
            <td><Link href={`/admin/moderation/${r.id}`} className="hover:text-accent">{REASON[r.reason] ?? r.reason}</Link><p className="max-w-xs truncate text-xs text-muted">{r.detail}</p></td>
            <td className="text-xs">{r.target_type}:{r.target_id.slice(0, 8)}</td><td className="text-xs">{r.reporter ?? r.reporter_email ?? '匿名'}</td><td><Pill v={r.status} /></td>
            <td className={`text-xs ${r.overdue ? 'text-rose-300' : ''}`}>{fmt(r.sla_due_at)}</td><td className="text-xs">{fmt(r.created_at)}</td></tr>
        ))}</tbody></table>{!data?.items.length && <p className="p-4 text-muted">队列为空 🎉</p>}</div>
    </div>
  );
}
