'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle, Pill, fmt, useLoad } from '@/components/admin/kit';

export default function Tickets() {
  const [f, setF] = useState({ status: 'active', assignee: '', q: '' });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
  const { data } = useLoad<any>(`/admin/tickets?${qs}`);
  return (
    <div>
      <PageTitle>客服工单</PageTitle>
      <div className="mb-3 flex flex-wrap gap-2">
        {[['active', '待处理'], ['pending_user', '等待用户'], ['resolved', '已解决'], ['closed', '已关闭'], ['', '全部']].map(([v, l]) => <button key={v} className={`chip ${f.status === v ? 'chip-on' : ''}`} onClick={() => setF({ ...f, status: v })}>{l}</button>)}
        <span className="mx-2 border-l border-line" />
        {[['', '所有人'], ['me', '分配给我'], ['none', '未分配']].map(([v, l]) => <button key={v} className={`chip ${f.assignee === v ? 'chip-on' : ''}`} onClick={() => setF({ ...f, assignee: v })}>{l}</button>)}
        <input className="input ml-auto w-60" placeholder="主题 / 邮箱" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>#</th><th>主题</th><th>用户</th><th>分类</th><th>优先级</th><th>状态</th><th>负责人</th><th>最后消息</th></tr></thead>
        <tbody>{data?.items.map((t: any) => (
          <tr key={t.id}><td>{t.number}</td><td><Link href={`/admin/tickets/${t.id}`} className="hover:text-accent">{t.subject}</Link><p className="max-w-md truncate text-xs text-muted">{t.last_message}</p></td><td className="text-xs">{t.email}</td><td>{t.category}</td>
            <td className={t.priority === 'urgent' ? 'text-rose-300' : t.priority === 'high' ? 'text-amber-300' : ''}>{t.priority}</td><td><Pill v={t.status} /></td><td className="text-xs">{t.assignee_email ?? '—'}</td><td className="text-xs">{fmt(t.last_message_at)}</td></tr>
        ))}</tbody></table>{!data?.items.length && <p className="p-4 text-muted">暂无工单</p>}</div>
    </div>
  );
}
