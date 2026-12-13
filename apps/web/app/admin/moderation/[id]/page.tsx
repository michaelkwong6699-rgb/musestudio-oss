'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { PageTitle, Panel, Pill, act, fmt, useLoad } from '@/components/admin/kit';
import { ImageReview } from '@/components/admin/ImageReview';

const ACTIONS: Record<string, [string, string][]> = {
  image: [['dismiss', '无违规，驳回'], ['hide', '隐藏'], ['remove', '删除'], ['quarantine', '隔离'], ['escalate_legal', '上报法务']],
  character: [['dismiss', '无违规，驳回'], ['hide', '隐藏'], ['remove', '删除']],
  user: [['dismiss', '无违规，驳回'], ['warn', '警告'], ['limit', '限制'], ['suspend', '暂停'], ['ban', '封禁']],
  likeness: [['dismiss', '驳回'], ['escalate_legal', '上报法务']],
};

export default function Report() {
  const { id } = useParams<{ id: string }>();
  const { data: d, reload } = useLoad<any>(`/admin/reports/${id}`);
  const [reason, setReason] = useState('');
  if (!d) return <p className="text-muted">加载中…</p>;
  const r = d.report; const t = d.target;
  const run = (action: string, target_type = r.target_type, target_id = r.target_id, resolve = true) =>
    act(() => api('/admin/moderation/actions', { body: { target_type, target_id, action, reason: reason || action, report_id: r.id, resolve_report: resolve } }), reload);
  return (
    <div className="space-y-4">
      <PageTitle actions={<Link href="/admin/moderation" className="btn-ghost">← 队列</Link>}>举报 · {r.reason} <Pill v={r.status} /></PageTitle>
      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Panel title={`对象：${r.target_type}`}>
          {r.target_type === 'image' && t && <ImageReview id={t.id} />}
          {t ? <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-panel2 p-3 text-xs">{JSON.stringify(t, null, 2)}</pre> : <p className="text-muted">{r.target_type === 'likeness' ? '肖像权申诉（无站内对象）' : '对象已不存在'}</p>}
          {t?.user_id && <Link className="mt-2 inline-block text-sm text-accent" href={`/admin/users/${t.user_id}`}>查看发布者 →</Link>}
        </Panel>
        <div className="space-y-4">
          <Panel title="举报详情">
            <dl className="space-y-1 text-sm"><div>严重度 S{r.severity} · SLA {fmt(r.sla_due_at)}</div><div>举报人：{r.reporter_email ?? r.reporter_id ?? '匿名'}</div><div>提交：{fmt(r.created_at)}</div></dl>
            {r.detail && <p className="mt-2 whitespace-pre-wrap rounded-lg bg-panel2 p-2 text-sm">{r.detail}</p>}
            {r.resolution && <p className="mt-2 text-sm text-muted">处理结果：{r.resolution}</p>}
          </Panel>
          <Panel title="处置">
            <textarea className="input mb-2 min-h-20" placeholder="处置原因（必填，会写入审计日志并通知举报人结果）" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="flex flex-wrap gap-2">{(ACTIONS[r.target_type] ?? []).map(([a, l]) => <button key={a} disabled={reason.length < 3} className={['remove', 'ban', 'suspend', 'quarantine', 'escalate_legal'].includes(a) ? 'btn-danger' : 'btn-ghost'} onClick={() => run(a)}>{l}</button>)}</div>
            {t?.user_id && r.target_type !== 'user' && <div className="mt-3 border-t border-line pt-3"><p className="label">同时处置发布者</p><div className="flex flex-wrap gap-2">{[['warn', '警告'], ['limit', '限制'], ['suspend', '暂停'], ['ban', '封禁']].map(([a, l]) => <button key={a} disabled={reason.length < 3} className="btn-ghost" onClick={() => run(a, 'user', t.user_id, false)}>{l}</button>)}</div></div>}
          </Panel>
          <Panel title="处置历史"><ul className="space-y-1 text-xs">{d.actions.map((a: any) => <li key={a.id}><b>{a.action}</b> · {a.actor} · {a.reason} <span className="text-muted">{fmt(a.created_at)}</span></li>)}</ul>{!d.actions.length && <p className="text-xs text-muted">无</p>}</Panel>
        </div>
      </div>
    </div>
  );
}
