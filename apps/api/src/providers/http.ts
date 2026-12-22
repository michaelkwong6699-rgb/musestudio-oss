import type { GenerateResult } from './types.js';

export async function fetchJson(url: string, init: RequestInit & { timeoutMs?: number }) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(init.timeoutMs ?? 120_000) });
  const text = await res.text();
  let body: any;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 500) }; }
  return { status: res.status, ok: res.ok, body };
}

const NOT_ABOUT_CONTENT = new Set([401, 402, 404, 408, 429]);
/**
 * Map an HTTP failure to our result codes. 400-class content refusals are NOT retryable and must not fail over.
 * Outages, bad keys and rate limits are never refusals, whatever words the error page contains: a refusal
 * raises the user's risk score.
 */
export function httpFailure(status: number, body: any, contentRefusal: (b: any) => boolean): GenerateResult {
  if (status >= 400 && status < 500 && !NOT_ABOUT_CONTENT.has(status) && contentRefusal(body)) return { status: 'rejected_by_provider', error: { code: 'PROVIDER_CONTENT_REFUSAL', message: JSON.stringify(body).slice(0, 300), retryable: false } };
  const retryable = status === 429 || status >= 500 || status === 408;
  return { status: 'failed', error: { code: `HTTP_${status}`, message: JSON.stringify(body).slice(0, 300), retryable } };
}

export async function download(url: string): Promise<{ bytes: Buffer; mime: string }> {
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`download ${r.status}`);
  return { bytes: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') ?? 'image/png' };
}

export const timeoutResult = (e: unknown): GenerateResult => ({ status: 'failed', error: { code: 'TIMEOUT_OR_NETWORK', message: (e as Error).message, retryable: true } });
