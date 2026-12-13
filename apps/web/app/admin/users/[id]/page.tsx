'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Confirm, PageTitle, Panel, Pill, act, fmt, useLoad, usd } from '@/components/admin/kit';
import { useStaff } from '@/components/admin/staff';

const TABS = ['概览', '订单', '生成', '工单', '安全', '会话', '积分调整'] as const;

export default function UserDetail() {
  const { id } = useParams<{ id: string }>();
  const staff = useStaff();
  const can = (p: string) => staff?.perms.includes(p);
  const { data: d, error, reload } = useLoad<any>(`/admin/users/${id}`);
  const [tab, setTab] = useState<(typeof TABS)[number]>('概览');
  const [note, setNote] = useState(''); const [tag, setTag] = useState('');
  const [adj, setAdj] = useState({ amount: '', reason: '' });
  if (error) return <p className="text-rose-300">{error}</p>;
  if (!d) return <p className="text-muted">加载中…</p>;
  const u = d.user;
  const patch = (body: any) => api(`/admin/users/${id}`, { method: 'PATCH', body }).then(reload);
  return (
    <div className="space-y-4">
      <PageTitle actions={<Link href="/admin/users" className="btn-ghost">← 列表</Link>}>{u.email} <Pill v={u.status} /> {u.role !== 'user' && <Pill v={u.role} />}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {[['LTV', usd(u.ltv_usd)], ['可用积分', d.balances.available], ['赠送积分（仅 SFW）', d.balances.promo ?? 0], ['生成次数', u.generations], ['风险分', u.risk_score]].map(([l, v]) => (
          <div key={l as string} className="card p-3"><p className="text-xs text-muted">{l}</p><p className="text-lg font-semibold">{v as any}</p></div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">{TABS.map((t) => <button key={t} className={`chip ${tab === t ? 'chip-on' : ''}`} onClick={() => setTab(t)}>{t}</button>)}</div>

      {tab === '概览' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="资料">
            <dl className="grid grid-cols-[7rem_1fr] gap-y-1 text-sm">
              {[['ID', <span key="i" className="font-mono text-xs">{u.id}</span>], ['昵称', u.display_name], ['国家（申报 / IP）', `${u.country_code ?? '—'} / ${u.last_ip_country ?? '—'}`], ['语言', u.locale], ['出生年份', u.birth_year ?? '—'],
                ['年龄验证', d.age_verified ? <Pill key="a" v="passed" /> : '未验证'], ['NSFW 开关', u.nsfw_enabled ? '开' : '关'], ['邮箱验证', fmt(u.email_verified_at)], ['2FA', u.totp_enabled ? '已开启' : '未开启'],
                ['注册', fmt(u.created_at)], ['最近登录', fmt(u.last_login_at)]].map(([k, v]) => <><dt key={`k${k}`} className="text-muted">{k}</dt><dd key={`v${k}`}>{v as any}</dd></>)}
            </dl>
            {can('users.write') && (
              <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
                {u.status !== 'active' && <Confirm onConfirm={(reason) => patch({ status: 'active', reason })}>恢复</Confirm>}
                {u.status === 'active' && <Confirm onConfirm={(reason) => patch({ status: 'limited', reason })}>限制</Confirm>}
                {u.status !== 'suspended' && <Confirm className="btn-danger" onConfirm={(reason) => patch({ status: 'suspended', reason })}>暂停</Confirm>}
                {u.status !== 'banned' && <Confirm className="btn-danger" onConfirm={(reason) => patch({ status: 'banned', reason })}>封禁</Confirm>}
                {u.nsfw_enabled && <Confirm onConfirm={(reason) => patch({ nsfw_enabled: false, reason })}>关闭 NSFW</Confirm>}
                {can('users.roles') && <select className="input w-auto" value={u.role} onChange={(e) => { const reason = prompt('原因'); if (reason) act(() => patch({ role: e.target.value, reason })); }}>{['user', 'moderator', 'support', 'finance', 'admin', 'superadmin'].map((r) => <option key={r}>{r}</option>)}</select>}
              </div>
            )}
          </Panel>
          <Panel title="标签 & 备注">
            <div className="mb-2 flex flex-wrap gap-1">{u.tags?.map((t: string) => (
              <span key={t} className="badge bg-white/10">{t}{can('crm') && <button className="ml-1 text-muted hover:text-white" onClick={() => act(() => api(`/admin/users/${id}/tags/${encodeURIComponent(t)}`, { method: 'DELETE' }), reload)}>×</button>}</span>))}</div>
            {can('crm') && <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); act(() => api(`/admin/users/${id}/tags`, { body: { tag } }), () => { setTag(''); reload(); }); }}><input className="input" placeholder="添加标签，如 vip" value={tag} onChange={(e) => setTag(e.target.value)} /><button className="btn-ghost">添加</button></form>}
            {can('crm') && <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); act(() => api(`/admin/users/${id}/notes`, { body: { body: note } }), () => { setNote(''); reload(); }); }}><textarea className="input min-h-20" placeholder="内部备注（用户不可见）" value={note} onChange={(e) => setNote(e.target.value)} /><button className="btn-ghost">保存备注</button></form>}
            <ul className="mt-3 space-y-2">{d.notes.map((n: any) => <li key={n.id} className="rounded-lg bg-panel2 p-2 text-sm"><p className="whitespace-pre-wrap">{n.pinned && '📌 '}{n.body}</p><p className="mt-1 text-[11px] text-muted">{n.author} · {fmt(n.created_at)}</p></li>)}</ul>
          </Panel>
          <Panel title="年龄验证记录">
            <ul className="space-y-2 text-sm">{d.age_verifications.length ? d.age_verifications.map((a: any, i: number) => <li key={i} className="flex justify-between"><span>{a.vendor} · {a.method} · {a.level}</span><span><Pill v={a.result} /> <span className="text-xs text-muted">{fmt(a.verified_at ?? a.created_at)}</span></span></li>) : <li className="text-muted">无</li>}</ul>
          </Panel>
        </div>
      )}
      {tab === '订单' && <Panel><table className="data"><thead><tr><th>订单</th><th>金额</th><th>币种</th><th>状态</th><th>NP 状态</th><th>积分</th><th>时间</th></tr></thead><tbody>{d.orders.map((o: any) => <tr key={o.id}><td><Link className="font-mono text-xs hover:text-accent" href={`/admin/orders/${o.id}`}>{o.id.slice(0, 8)}</Link></td><td>{usd(o.price_amount)}</td><td>{o.pay_currency}</td><td><Pill v={o.status} /></td><td>{o.np_status ?? '—'}</td><td>{o.credits_granted}</td><td className="text-xs">{fmt(o.created_at)}</td></tr>)}</tbody></table></Panel>}
      {tab === '生成' && <Panel><table className="data"><thead><tr><th>任务</th><th>状态</th><th>分级</th><th>积分</th><th>Provider</th><th>时间</th></tr></thead><tbody>{d.jobs.map((j: any) => <tr key={j.id}><td className="font-mono text-xs">{j.id.slice(0, 8)}</td><td><Pill v={j.status} /></td><td>{j.rating}</td><td>{j.credits_cost}</td><td>{j.provider_key ?? '—'}</td><td className="text-xs">{fmt(j.created_at)}</td></tr>)}</tbody></table><Link href={`/admin/images?user_id=${id}`} className="mt-3 inline-block text-sm text-accent">查看该用户的图片 →</Link></Panel>}
      {tab === '工单' && <Panel><table className="data"><tbody>{d.tickets.map((t: any) => <tr key={t.id}><td>#{t.number}</td><td><Link className="hover:text-accent" href={`/admin/tickets/${t.id}`}>{t.subject}</Link></td><td><Pill v={t.status} /></td><td>{t.priority}</td><td className="text-xs">{fmt(t.last_message_at)}</td></tr>)}</tbody></table>{!d.tickets.length && <p className="text-muted">无工单</p>}</Panel>}
      {tab === '安全' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Panel title="拦截事件"><ul className="space-y-1 text-xs">{d.moderation_events.map((e: any, i: number) => <li key={i}><Pill v={e.gate} /> {e.category} <span className="text-muted">{fmt(e.created_at)}</span></li>)}</ul></Panel>
          <Panel title="处置记录"><ul className="space-y-1 text-xs">{d.moderation_actions.map((a: any, i: number) => <li key={i}><b>{a.action}</b> — {a.reason} <span className="text-muted">{fmt(a.created_at)}</span></li>)}</ul></Panel>
          <Panel title="相关举报"><ul className="space-y-1 text-xs">{d.reports.map((r: any) => <li key={r.id}><Link href={`/admin/moderation/${r.id}`} className="hover:text-accent">{r.reason}</Link> <Pill v={r.status} /></li>)}</ul></Panel>
        </div>
      )}
      {tab === '会话' && <Panel actions={can('users.write') && <Confirm className="btn-danger" ask="强制下线该用户的所有会话？输入原因" onConfirm={() => api(`/admin/users/${id}/sessions`, { method: 'DELETE' }).then(reload)}>强制下线</Confirm>}><table className="data"><thead><tr><th>IP</th><th>UA</th><th>创建</th><th>过期</th></tr></thead><tbody>{d.sessions.map((s: any) => <tr key={s.id}><td>{s.ip}</td><td className="max-w-md truncate text-xs">{s.user_agent}</td><td className="text-xs">{fmt(s.created_at)}</td><td className="text-xs">{fmt(s.expires_at)}</td></tr>)}</tbody></table></Panel>}
      {tab === '积分调整' && (
        <Panel title="积分调整（需另一位财务/管理员复核后生效）">
          {can('credits.request') && <form className="mb-4 grid gap-2 sm:grid-cols-[8rem_1fr_auto]" onSubmit={(e) => { e.preventDefault(); act(() => api('/admin/credit-adjustments', { body: { user_id: id, amount: Number(adj.amount), reason: adj.reason } }), () => { setAdj({ amount: '', reason: '' }); reload(); }); }}>
            <input className="input" type="number" placeholder="±积分" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} />
            <input className="input" placeholder="原因（例如：工单 #123 补偿）" value={adj.reason} onChange={(e) => setAdj({ ...adj, reason: e.target.value })} />
            <button className="btn-primary">提交申请</button></form>}
          <table className="data"><thead><tr><th>数量</th><th>原因</th><th>状态</th><th>申请人</th><th>复核人</th><th>时间</th></tr></thead><tbody>{d.adjustments.map((a: any) => <tr key={a.id}><td>{a.amount > 0 ? '+' : ''}{a.amount}</td><td>{a.reason}</td><td><Pill v={a.status} /></td><td className="text-xs">{a.requested_by}</td><td className="text-xs">{a.reviewed_by ?? '—'}</td><td className="text-xs">{fmt(a.created_at)}</td></tr>)}</tbody></table>
        </Panel>
      )}
    </div>
  );
}
