'use client';
import { useRef } from 'react';

export class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}

/**
 * The demo site can run in several copies, each with its own accounts, and a request may reach any of them.
 * While a demo account is open in this browser, "not signed in" is tried again: another try usually reaches the right copy.
 * If none does, that copy is gone or out of reach: open a new demo account instead of leaving the visitor signed out.
 */
export const DEMO_TRIES = 12;
const demoOpen = (open?: boolean) => {
  try {
    if (open === undefined) return localStorage.getItem('demo') === '1';
    if (open) localStorage.setItem('demo', '1'); else localStorage.removeItem('demo');
  } catch { /* storage switched off */ }
  return !!open;
};

let renewing: Promise<boolean> | null = null;
const renewDemo = () => (renewing ??= fetch('/api/v1/auth/demo', { method: 'POST', headers: { 'x-ms-csrf': '1', 'content-type': 'application/json' }, credentials: 'same-origin', body: '{}' })
  .then((r) => r.ok, () => false).finally(() => { setTimeout(() => { renewing = null; }, 10_000); }));

export async function api<T = any>(path: string, opts: { method?: string; body?: any; idem?: string; raw?: boolean } = {}, tries = 0): Promise<T> {
  const headers: Record<string, string> = { 'x-ms-csrf': '1' };
  if (opts.body !== undefined && !(opts.body instanceof FormData)) headers['content-type'] = 'application/json';
  if (opts.idem) headers['idempotency-key'] = opts.idem;
  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers, credentials: 'same-origin',
    body: opts.body === undefined ? undefined : opts.body instanceof FormData ? opts.body : JSON.stringify(opts.body),
  });
  if (path === '/auth/demo' && res.ok) demoOpen(true);
  if (path === '/auth/logout' || (path.startsWith('/auth/') && path.endsWith('login') && res.ok)) demoOpen(false);
  if (res.status === 401 && !path.startsWith('/auth/') && tries < 2 * DEMO_TRIES && demoOpen() && (tries !== DEMO_TRIES || await renewDemo())) {
    await new Promise((r) => setTimeout(r, Math.min(60 + 20 * (tries % DEMO_TRIES), 250)));
    return api<T>(path, opts, tries + 1);
  }
  if (opts.raw) return res as any;
  const text = await res.text();
  const data = text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : null;
  if (!res.ok) {
    const e = data?.error ?? {};
    if (e.code === 'AGE_GATE_REQUIRED' && typeof window !== 'undefined') window.location.href = `/age-gate?next=${encodeURIComponent(location.pathname)}`;
    throw new ApiErr(res.status, e.code ?? 'ERROR', e.message ?? res.statusText, e.details);
  }
  return data as T;
}

/**
 * Send a request that costs money or credits. While the answer to an earlier try is unknown (connection lost,
 * server error) the same key is sent again for the same content, so pressing the button twice cannot charge twice.
 */
export function useChargeOnce() {
  const last = useRef({ content: '', key: '' });
  return async <T = any>(path: string, body: any): Promise<T> => {
    const content = path + JSON.stringify(body);
    if (last.current.content !== content) last.current = { content, key: uid() };
    try {
      const r = await api<T>(path, { body, idem: last.current.key });
      last.current.content = '';
      return r;
    } catch (e) {
      if (e instanceof ApiErr && e.status < 500) last.current.content = '';
      throw e;
    }
  };
}

export const uid = () => (crypto as any).randomUUID?.() ?? Math.random().toString(36).slice(2);
