'use client';
import Link from 'next/link';
import { Bars, PageTitle, Panel, Pill, Stat, useLoad, usd } from '@/components/admin/kit';

export default function Dashboard() {
  const { data: d, error } = useLoad<any>('/admin/dashboard');
  if (error) return <p className="text-rose-300">{error}</p>;
  if (!d) return <p className="text-muted">加载中…</p>;
  const gen = Object.fromEntries(d.generations_24h.map((r: any) => [r.status, r.n]));
  const overdue = d.reports.reduce((s: number, r: any) => s + r.overdue, 0);
  return (
    <div className="space-y-5">
      <PageTitle>仪表盘</PageTitle>
      {overdue > 0 && <Link href="/admin/moderation" className="block rounded-lg bg-rose-500/15 px-4 py-2 text-sm text-rose-300">⚠ {overdue} 个举报已超过处理时限，请立即处理</Link>}
      {d.revenue.stale_pending > 0 && <Link href="/admin/orders?status=pending" className="block rounded-lg bg-amber-500/10 px-4 py-2 text-sm text-amber-300">{d.revenue.stale_pending} 个订单 pending 超过 2 小时</Link>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="用户总数" value={d.users.total} sub={`24h 新增 ${d.users.new_24h} · DAU ${d.users.dau}`} />
        <Stat label="已年龄验证" value={d.users.age_verified} sub={`邮箱已验证 ${d.users.email_verified} · 受限 ${d.users.restricted}`} />
        <Stat label="充值（24h / 30天）" value={usd(d.revenue.usd_24h)} sub={`30天 ${usd(d.revenue.usd_30d)} · 付费用户 ${d.revenue.paying_users}`} />
        <Stat label="生成（24h）" value={Object.values(gen).reduce((a: any, b: any) => a + b, 0) as number} sub={`拦截率 ${(d.block_rate_24h * 100).toFixed(1)}%`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="14 天充值（USD）"><Bars rows={d.daily} k="revenue" label={(r) => r.day.slice(5, 10)} /></Panel>
        <Panel title="14 天生成量"><Bars rows={d.daily} k="generations" label={(r) => r.day.slice(5, 10)} /></Panel>
        <Panel title="14 天注册"><Bars rows={d.daily} k="signups" label={(r) => r.day.slice(5, 10)} /></Panel>
        <Panel title="14 天安全拦截"><Bars rows={d.daily} k="blocks" label={(r) => r.day.slice(5, 10)} /></Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Provider（7 天）">
          <table className="data"><thead><tr><th>Provider</th><th>任务</th><th>成功率</th><th>P95</th></tr></thead><tbody>
            {d.providers.map((p: any) => <tr key={p.key}><td>{p.display_name} {!p.enabled && <Pill v="disabled" />} {!p.health_ok && <Pill v="failed" />}</td><td>{p.jobs_7d}</td><td>{p.jobs_7d ? Math.round((p.ok_7d / p.jobs_7d) * 100) + '%' : '—'}</td><td>{Number(p.p95_sec ?? 0).toFixed(1)}s</td></tr>)}
          </tbody></table>
        </Panel>
        <Panel title="币种分布"><table className="data"><tbody>{d.currencies.map((c: any) => <tr key={c.pay_currency}><td>{c.pay_currency}</td><td>{c.n} 单</td><td>{usd(c.usd)}</td></tr>)}</tbody></table></Panel>
        <Panel title="积分 & 举报">
          <p className="text-sm">发行 {d.credits.issued.toLocaleString()} · 消耗 {d.credits.consumed.toLocaleString()} · 赠送 {d.credits.promo.toLocaleString()}</p>
          <table className="data mt-3"><tbody>{d.reports.map((r: any) => <tr key={r.severity}><td>严重度 {r.severity}</td><td>{r.n} 未结</td><td className={r.overdue ? 'text-rose-300' : ''}>{r.overdue} 超时</td></tr>)}</tbody></table>
        </Panel>
      </div>
    </div>
  );
}
