'use client';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';

export function useLoad<T = any>(path: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const latest = useRef(0);
  const reload = useCallback(async () => {
    if (!path) return;
    const n = ++latest.current; // a slow answer for an earlier filter must not replace the current one
    try { const r = await api<T>(path); if (n === latest.current) { setData(r); setError(''); } } catch (e: any) { if (n !== latest.current) return; setError(e.message); if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('admin-error', { detail: `${e.message} (${path.split('?')[0]})` })); }
  }, [path]);
  useEffect(() => { reload(); }, [reload, ...deps]);
  return { data, error, reload, setData };
}

export const PageTitle = ({ children, actions }: { children: ReactNode; actions?: ReactNode }) => (
  <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><h1 className="text-xl font-semibold">{children}</h1><div className="flex gap-2">{actions}</div></div>
);
export const Panel = ({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) => (
  <section className="card p-4">{title && <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold text-white/90">{title}</h2>{actions}</div>}{children}</section>
);
export const Stat = ({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) => (
  <div className="card p-4"><p className="text-xs text-muted">{label}</p><p className="mt-1 text-2xl font-semibold">{value}</p>{sub && <p className="mt-1 text-xs text-muted">{sub}</p>}</div>
);
const TONE: Record<string, string> = {
  active: 'bg-emerald-500/15 text-emerald-300', paid: 'bg-emerald-500/15 text-emerald-300', succeeded: 'bg-emerald-500/15 text-emerald-300', visible: 'bg-emerald-500/15 text-emerald-300', resolved: 'bg-emerald-500/15 text-emerald-300', actioned: 'bg-emerald-500/15 text-emerald-300', approved: 'bg-emerald-500/15 text-emerald-300', passed: 'bg-emerald-500/15 text-emerald-300',
  pending: 'bg-amber-500/15 text-amber-300', partial: 'bg-amber-500/15 text-amber-300', limited: 'bg-amber-500/15 text-amber-300', open: 'bg-amber-500/15 text-amber-300', in_review: 'bg-amber-500/15 text-amber-300', review: 'bg-amber-500/15 text-amber-300', hidden: 'bg-amber-500/15 text-amber-300', pending_user: 'bg-sky-500/15 text-sky-300', pending_internal: 'bg-amber-500/15 text-amber-300',
  suspended: 'bg-rose-500/15 text-rose-300', banned: 'bg-rose-500/20 text-rose-300', failed: 'bg-rose-500/15 text-rose-300', quarantined: 'bg-rose-500/20 text-rose-300', blocked_input: 'bg-rose-500/15 text-rose-300', blocked_output: 'bg-rose-500/15 text-rose-300', refunded: 'bg-rose-500/15 text-rose-300', escalated: 'bg-rose-500/20 text-rose-300', rejected: 'bg-rose-500/15 text-rose-300', blocked: 'bg-rose-500/20 text-rose-300',
};
export const Pill = ({ v }: { v: string | null | undefined }) => <span className={`badge ${TONE[v ?? ''] ?? 'bg-white/10 text-white/70'}`}>{v ?? '—'}</span>;
export const fmt = (d: any) => (d ? new Date(d).toLocaleString('zh-CN', { hour12: false }) : '—');
export const coin = (n: any) => (n == null ? '—' : String(Number(n)));
export const usd = (n: any) => `$${Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
export function Bars({ rows, k, label }: { rows: any[]; k: string; label: (r: any) => string }) {
  const max = Math.max(1, ...rows.map((r) => Number(r[k]) || 0));
  return (
    <div className="flex h-32 items-end gap-1">
      {rows.map((r, i) => (
        <div key={i} className="group relative flex-1" title={`${label(r)}: ${r[k]}`}>
          <div className="rounded-t bg-accent/70 transition group-hover:bg-accent" style={{ height: `${(Number(r[k]) / max) * 120 + 2}px` }} />
          <p className="mt-1 truncate text-center text-[9px] text-muted">{label(r)}</p>
        </div>
      ))}
    </div>
  );
}
export function Confirm({ onConfirm, children, className = 'btn-ghost', ask = '请填写原因（会写入审计日志）' }: { onConfirm: (reason: string) => Promise<any>; children: ReactNode; className?: string; ask?: string }) {
  const [busy, setBusy] = useState(false);
  return <button disabled={busy} className={className} onClick={async () => { const r = prompt(ask); if (!r || r.length < 3) return; setBusy(true); try { await onConfirm(r); } catch (e: any) { alert(e.message); } finally { setBusy(false); } }}>{children}</button>;
}
export async function act(fn: () => Promise<any>, ok?: () => void) { try { await fn(); ok?.(); } catch (e: any) { alert(e.message); } }

/** Shows any failed admin data load at the top of the page, so a broken endpoint never looks like an empty list. */
export function ErrorBanner() {
  const [msgs, setMsgs] = useState<string[]>([]);
  useEffect(() => {
    const on = (e: Event) => setMsgs((m) => [...new Set([...m, (e as CustomEvent).detail as string])].slice(-3));
    window.addEventListener('admin-error', on);
    return () => window.removeEventListener('admin-error', on);
  }, []);
  if (!msgs.length) return null;
  return <div data-testid="admin-error" className="mb-4 flex items-start justify-between rounded-lg bg-rose-500/15 px-4 py-2 text-sm text-rose-200"><div>{msgs.map((m) => <p key={m}>加载失败：{m}</p>)}</div><button onClick={() => setMsgs([])}>×</button></div>;
}
