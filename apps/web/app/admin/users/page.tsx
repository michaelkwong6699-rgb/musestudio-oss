'use client';
import Link from 'next/link';
import { useState } from 'react';
import { PageTitle, Pill, fmt, useLoad, usd } from '@/components/admin/kit';
import { useStaff } from '@/components/admin/staff';

const SEG: Record<string, string> = { paying: '付费用户', never_paid: '未付费', whales: '高价值（≥$200）', dormant_payers: '沉睡付费用户', unverified_email: '邮箱未验证', age_verified: '已年龄验证', high_risk: '高风险', new_7d: '7 天新用户' };

export default function Users() {
  const staff = useStaff();
  const [f, setF] = useState({ q: '', segment: '', status: '', country: '', tag: '', role: '', sort: 'created', page: 1 });
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v !== '' && v != null).map(([k, v]) => [k, String(v)])).toString();
  const { data } = useLoad<any>(`/admin/users?${qs}`);
  const { data: tags } = useLoad<any>('/admin/tags');
  const set = (k: string, v: any) => setF((s) => ({ ...s, [k]: v, page: k === 'page' ? v : 1 }));
  return (
    <div>
      <PageTitle actions={staff?.perms.includes('crm') && <a className="btn-ghost" href={`/api/v1/admin/users?${qs}&format=csv`} download="users.csv">导出 CSV</a>}>用户 CRM {data && <span className="text-sm text-muted">（{data.total}）</span>}</PageTitle>
      <div className="mb-3 flex flex-wrap gap-2">
        <button className={`chip ${!f.segment ? 'chip-on' : ''}`} onClick={() => set('segment', '')}>全部</button>
        {Object.entries(SEG).map(([k, l]) => <button key={k} className={`chip ${f.segment === k ? 'chip-on' : ''}`} onClick={() => set('segment', k)}>{l}</button>)}
      </div>
      <div className="mb-4 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <input className="input lg:col-span-2" placeholder="邮箱 / 昵称 / ID" value={f.q} onChange={(e) => set('q', e.target.value)} />
        <select className="input" value={f.status} onChange={(e) => set('status', e.target.value)}><option value="">所有状态</option>{['active', 'limited', 'suspended', 'banned'].map((s) => <option key={s}>{s}</option>)}</select>
        <input className="input" placeholder="国家 (JP)" maxLength={2} value={f.country} onChange={(e) => set('country', e.target.value)} />
        <select className="input" value={f.tag} onChange={(e) => set('tag', e.target.value)}><option value="">所有标签</option>{tags?.items.map((t: any) => <option key={t.tag} value={t.tag}>{t.tag} ({t.n})</option>)}</select>
        <select className="input" value={f.sort} onChange={(e) => set('sort', e.target.value)}><option value="created">最新注册</option><option value="ltv">LTV</option><option value="last_login">最近登录</option><option value="risk">风险分</option></select>
      </div>
      <div className="card overflow-x-auto">
        <table className="data"><thead><tr><th>用户</th><th>状态</th><th>国家</th><th>LTV</th><th>积分</th><th>生成</th><th>风险</th><th>标签</th><th>注册</th><th>最近登录</th></tr></thead>
          <tbody>{data?.items.map((u: any) => (
            <tr key={u.id}>
              <td><Link className="hover:text-accent" href={`/admin/users/${u.id}`}>{u.email}</Link><p className="text-[11px] text-muted">{u.display_name} {u.role !== 'user' && <Pill v={u.role} />}</p></td>
              <td><Pill v={u.status} /></td><td>{u.country_code ?? '—'}{u.last_ip_country && u.last_ip_country !== u.country_code && <span className="text-muted"> / IP {u.last_ip_country}</span>}</td>
              <td>{usd(u.ltv_usd)}</td><td>{u.credits ?? 0}</td><td>{u.generations}</td><td className={u.risk_score >= 25 ? 'text-rose-300' : ''}>{u.risk_score}</td>
              <td className="max-w-40">{u.tags?.map((t: string) => <span key={t} className="badge mr-1 bg-white/10">{t}</span>)}</td>
              <td className="whitespace-nowrap text-xs">{fmt(u.created_at)}</td><td className="whitespace-nowrap text-xs">{fmt(u.last_login_at)}</td>
            </tr>))}</tbody></table>
      </div>
      <div className="mt-3 flex justify-end gap-2">
        <button className="btn-ghost" disabled={f.page <= 1} onClick={() => set('page', f.page - 1)}>上一页</button>
        <button className="btn-ghost" disabled={!data || f.page * 50 >= data.total} onClick={() => set('page', f.page + 1)}>下一页</button>
      </div>
    </div>
  );
}
