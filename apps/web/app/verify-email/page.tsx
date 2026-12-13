'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useMe } from '@/lib/me';

function V() {
  const sp = useSearchParams();
  const { refresh } = useMe();
  const [state, setState] = useState<'wait' | 'ok' | string>('wait');
  useEffect(() => { api('/auth/verify-email', { body: { token: sp.get('token') } }).then(() => { setState('ok'); refresh(); }).catch((e) => setState(e.message)); }, [sp]);
  return (
    <div className="mx-auto max-w-md card p-6 text-center">
      {state === 'wait' ? 'Verifying…' : state === 'ok' ? (<><p className="text-lg">Email verified ✓</p><Link href="/studio" className="btn-primary mt-4">Open the studio</Link></>) : <p className="text-rose-300">{state}</p>}
    </div>
  );
}
export default function Page() { return <Suspense><V /></Suspense>; }
