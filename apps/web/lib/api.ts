'use client';
export class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) { super(message); }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any; idem?: string; raw?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { 'x-ms-csrf': '1' };
  if (opts.body !== undefined && !(opts.body instanceof FormData)) headers['content-type'] = 'application/json';
  if (opts.idem) headers['idempotency-key'] = opts.idem;
  const res = await fetch(`/api/v1${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers, credentials: 'same-origin',
    body: opts.body === undefined ? undefined : opts.body instanceof FormData ? opts.body : JSON.stringify(opts.body),
  });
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

export const uid = () => (crypto as any).randomUUID?.() ?? Math.random().toString(36).slice(2);
