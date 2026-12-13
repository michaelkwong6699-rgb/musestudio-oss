'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, Pill, act, fmt, useLoad } from '@/components/admin/kit';

const MACROS = [
  ['积分未到账', '您好，我们已核实您的充值记录。链上确认通常需要 10–60 分钟，确认后积分会自动到账。如超过 2 小时仍未到账，请回复本工单并附上交易哈希。'],
  ['退款政策', '您好，根据服务条款，已消耗的积分无法退款；未使用的积分可在购买后 14 天内申请退款（加密货币按退款时汇率结算，扣除网络手续费）。'],
  ['年龄验证', '您好，所在地区法律要求通过第三方年龄验证后才能查看成人内容。请在「账户 → 年龄验证」完成验证，我们不会保存您的证件影像。'],
];

export default function Ticket() {
  const { id } = useParams<{ id: string }>();
  const { data: t, reload } = useLoad<any>(`/admin/tickets/${id}`);
  const [body, setBody] = useState(''); const [internal, setInternal] = useState(false);
  if (!t) return <p className="text-muted">加载中…</p>;
  const patch = (b: any) => act(() => api(`/admin/tickets/${id}`, { method: 'PATCH', body: b }), reload);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
      <div className="space-y-3">
        <PageTitle actions={<Link href="/admin/tickets" className="btn-ghost">← 工单</Link>}>#{t.number} {t.subject}</PageTitle>
        {t.messages.map((m: any) => (
          <div key={m.id} className={`card p-3 ${m.internal ? 'border-amber-500/40 bg-amber-500/5' : m.author_kind === 'staff' ? 'ml-10' : 'mr-10'}`}>
            <p className="mb-1 text-xs text-muted">{m.internal ? '🔒 内部备注 · ' : ''}{m.author_kind === 'staff' ? m.author_email : t.email} · {fmt(m.created_at)}</p>
            <p className="whitespace-pre-wrap text-sm">{m.body}</p>
          </div>
        ))}
        <div className="card space-y-2 p-3">
          <div className="flex flex-wrap gap-1">{MACROS.map(([l, b]) => <button key={l} className="chip" onClick={() => setBody(b)}>{l}</button>)}</div>
          <textarea className="input min-h-32" value={body} onChange={(e) => setBody(e.target.value)} placeholder={internal ? '内部备注（用户不可见）' : '回复用户（会同时发送邮件）'} />
          <div className="flex items-center justify-between"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} />内部备注</label>
            <button className="btn-primary" disabled={!body} onClick={() => act(() => api(`/admin/tickets/${id}/messages`, { body: { body, internal } }), () => { setBody(''); reload(); })}>{internal ? '保存备注' : '发送回复'}</button></div>
        </div>
      </div>
      <Panel title="工单信息">
        <dl className="space-y-3 text-sm">
          <div><dt className="label">用户</dt><dd>{t.user_id ? <Link className="text-accent" href={`/admin/users/${t.user_id}`}>{t.email}</Link> : t.email}</dd></div>
          <div><dt className="label">分类</dt><dd>{t.category}</dd></div>
          <div><dt className="label">状态</dt><dd><select className="input" value={t.status} onChange={(e) => patch({ status: e.target.value })}>{['open', 'pending_user', 'pending_internal', 'resolved', 'closed'].map((s) => <option key={s}>{s}</option>)}</select></dd></div>
          <div><dt className="label">优先级</dt><dd><select className="input" value={t.priority} onChange={(e) => patch({ priority: e.target.value })}>{['low', 'normal', 'high', 'urgent'].map((s) => <option key={s}>{s}</option>)}</select></dd></div>
          <div><dt className="label">负责人</dt><dd><select className="input" value={t.assignee_id ?? ''} onChange={(e) => patch({ assignee_id: e.target.value || null })}><option value="">未分配</option>{t.staff.map((s: any) => <option key={s.id} value={s.id}>{s.email}</option>)}</select></dd></div>
          <div><dt className="label">创建</dt><dd>{fmt(t.created_at)} <Pill v={t.status} /></dd></div>
        </dl>
      </Panel>
    </div>
  );
}
