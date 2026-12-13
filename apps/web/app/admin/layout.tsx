'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { StaffCtx, type Staff } from '@/components/admin/staff';
import { ErrorBanner } from '@/components/admin/kit';
import { api, ApiErr } from '@/lib/api';


const NAV: [string, string, string][] = [
  ['/admin', '仪表盘', 'dashboard'],
  ['/admin/users', '用户 CRM', 'users.read'], ['/admin/tickets', '客服工单', 'tickets'], ['/admin/adjustments', '积分调整（双人复核）', 'credits.request'],
  ['/admin/orders', '充值订单', 'orders'], ['/admin/pricing', '套餐与币种', 'pricing'],
  ['/admin/moderation', '审核队列', 'moderation'], ['/admin/images', '图片与图库', 'moderation'], ['/admin/events', '拦截日志', 'moderation'], ['/admin/legal', '法律保全', 'legal'], ['/admin/blocklist', '违规词库', 'blocklist'],
  ['/admin/providers', 'Provider 与路由', 'providers'], ['/admin/assets', '素材库', 'catalog'], ['/admin/regions', '地区策略', 'regions'], ['/admin/settings', '站点与主体设置', 'settings'], ['/admin/audit', '审计日志', 'audit'],
];

function Enroll2fa() {
  const [s, setS] = useState<any>(null); const [code, setCode] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { api('/me/2fa/setup', { body: {} }).then(setS).catch((e) => setErr(e.message)); }, []);
  const enable = async () => { try { await api('/me/2fa/enable', { body: { code } }); location.reload(); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="card mx-auto mt-20 max-w-sm space-y-3 p-6 text-center">
      <h1 className="text-lg font-semibold">管理后台必须开启两步验证</h1>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {s && <><img src={s.qr_data_url} alt="QR" className="mx-auto h-44 w-44 rounded bg-white p-2" /><p className="font-mono text-xs text-muted">{s.secret}</p></>}
      <input className="input text-center tracking-[0.4em]" maxLength={6} value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
      <button className="btn-primary w-full" onClick={enable}>启用</button>{err && <p className="text-sm text-rose-300">{err}</p>}
    </div>
  );
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [staff, setStaff] = useState<Staff | null>(null);
  const [state, setState] = useState<'loading' | 'ok' | 'login' | 'enroll' | 'relogin' | 'denied'>('loading');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    api<Staff & { totp_enabled: boolean; mfa_passed: boolean }>('/admin/me').then((s) => {
      setStaff(s);
      setState(!s.totp_enabled ? 'enroll' : !s.mfa_passed ? 'relogin' : 'ok');
    }).catch((e: ApiErr) => { setMsg(e.message); setState(e.status === 401 ? 'login' : 'denied'); });
  }, []);
  if (state === 'loading') return <p className="p-10 text-muted">加载中…</p>;
  if (state === 'login') { if (typeof window !== 'undefined') location.href = '/login'; return null; }
  if (state === 'denied') return <p className="p-10 text-rose-300">无权访问：{msg}</p>;
  if (state === 'enroll') return <Enroll2fa />;
  if (state === 'relogin') return <div className="p-10 text-center"><p>请使用两步验证码重新登录。</p><button className="btn-primary mt-4" onClick={async () => { await api('/auth/logout', { body: {} }); location.href = '/login'; }}>重新登录</button></div>;
  const nav = NAV.filter(([, , p]) => staff!.perms.includes(p));
  return (
    <StaffCtx.Provider value={staff}>
      <div className="flex min-h-screen">
        <aside className="hidden w-56 shrink-0 border-r border-line bg-panel md:block">
          <div className="px-4 py-4"><Link href="/admin" className="font-display text-lg">Muse<span className="text-accent">Admin</span></Link><p className="text-[11px] text-muted">{staff!.email} · {staff!.role}</p></div>
          <nav className="space-y-0.5 px-2 pb-6">
            {nav.map(([href, label]) => <Link key={href} href={href} className={`block rounded-lg px-3 py-1.5 text-sm ${(href === '/admin' ? path === href : path.startsWith(href)) ? 'bg-panel2 text-white' : 'text-muted hover:text-white'}`}>{label}</Link>)}
            <Link href="/" className="mt-4 block px-3 py-1.5 text-xs text-muted">← 返回前台</Link>
          </nav>
        </aside>
        <div className="min-w-0 flex-1">
          <div className="border-b border-line px-4 py-2 md:hidden"><select className="input" value={path} onChange={(e) => (location.href = e.target.value)}>{nav.map(([h, l]) => <option key={h} value={h}>{l}</option>)}</select></div>
          <main className="p-5"><ErrorBanner key={path} />{children}</main>
        </div>
      </div>
    </StaffCtx.Provider>
  );
}
