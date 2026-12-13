'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Pill, act, fmt, useLoad } from '@/components/admin/kit';
import { useStaff } from '@/components/admin/staff';

export default function Adjustments() {
  const staff = useStaff();
  const [status, setStatus] = useState('pending');
  const { data, reload } = useLoad<any>(`/admin/credit-adjustments${status ? `?status=${status}` : ''}`);
  const decide = (id: string, d: 'approve' | 'reject') => act(() => api(`/admin/credit-adjustments/${id}/${d}`, { body: {} }), reload);
  return (
    <div>
      <PageTitle>积分调整（双人复核）</PageTitle>
      <p className="mb-3 text-sm text-muted">申请人不能复核自己的申请。批准后才会写入账本（credit_ledger），并记入审计日志。</p>
      <div className="mb-3 flex gap-2">{['pending', 'approved', 'rejected', ''].map((s) => <button key={s} className={`chip ${status === s ? 'chip-on' : ''}`} onClick={() => setStatus(s)}>{s || '全部'}</button>)}</div>
      <div className="card overflow-x-auto"><table className="data"><thead><tr><th>用户</th><th>数量</th><th>原因</th><th>状态</th><th>申请人</th><th>复核人</th><th>时间</th><th /></tr></thead>
        <tbody>{data?.items.map((a: any) => (
          <tr key={a.id}><td><Link href={`/admin/users/${a.user_id}`} className="hover:text-accent">{a.user_email}</Link></td><td className={a.amount < 0 ? 'text-rose-300' : 'text-emerald-300'}>{a.amount > 0 ? '+' : ''}{a.amount}</td><td>{a.reason}</td><td><Pill v={a.status} /></td>
            <td className="text-xs">{a.requested_by_email}</td><td className="text-xs">{a.reviewed_by_email ?? '—'}</td><td className="text-xs">{fmt(a.created_at)}</td>
            <td className="whitespace-nowrap">{a.status === 'pending' && staff?.perms.includes('credits.approve') && a.requested_by !== staff.id && <><button className="btn-primary mr-1" onClick={() => decide(a.id, 'approve')}>批准</button><button className="btn-ghost" onClick={() => decide(a.id, 'reject')}>驳回</button></>}</td></tr>
        ))}</tbody></table>{!data?.items.length && <p className="p-4 text-muted">暂无记录</p>}</div>
    </div>
  );
}
