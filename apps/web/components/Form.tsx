'use client';
import { useState, type ReactNode } from 'react';
import { ApiErr } from '@/lib/api';

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<any>) => {
    setBusy(true); setError('');
    try { return await fn(); } catch (e) { setError(e instanceof ApiErr ? `${e.message}${e.details?.issues ? ' — ' + e.details.issues.map((i: any) => `${i.path}: ${i.message}`).join('; ') : ''}` : String(e)); } finally { setBusy(false); }
  };
  return { busy, error, setError, run };
}
export const ErrorText = ({ error }: { error: string }) => (error ? <p className="rounded-lg bg-rose-500/10 px-3 py-2 text-sm text-rose-300">{error}</p> : null);
export const Field = ({ label, children }: { label: string; children: ReactNode }) => (<label className="block"><span className="label">{label}</span>{children}</label>);
export const AuthCard = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="mx-auto max-w-md"><div className="card space-y-4 p-6"><h1 className="font-display text-2xl">{title}</h1>{children}</div></div>
);
