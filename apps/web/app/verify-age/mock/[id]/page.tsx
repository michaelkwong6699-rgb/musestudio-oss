'use client';
import { use, useState } from 'react';
import { api } from '@/lib/api';

/** DEV ONLY: stands in for the third-party age-verification vendor's hosted page. */
export default function MockVendor({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [msg, setMsg] = useState('');
  const go = async (result: 'passed' | 'failed') => {
    try { await api(`/age-verification/mock/${id}/complete`, { body: { result } }); window.location.href = '/account?av=' + result; } catch (e: any) { setMsg(e.message); }
  };
  return (
    <div className="mx-auto max-w-md card space-y-4 p-6 text-center">
      <p className="badge mx-auto bg-amber-500/20 text-amber-300">Mock vendor · development only</p>
      <h1 className="text-xl">Age check</h1>
      <p className="text-sm text-muted">In production this is the age-verification provider (facial age estimation or ID + liveness). The site receives only a signed pass/fail webhook.</p>
      <div className="flex justify-center gap-3"><button className="btn-primary" onClick={() => go('passed')}>Simulate pass</button><button className="btn-ghost" onClick={() => go('failed')}>Simulate fail</button></div>
      {msg && <p className="text-rose-300">{msg}</p>}
    </div>
  );
}
