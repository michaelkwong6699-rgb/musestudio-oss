'use client';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';

function Magic() {
  const sp = useSearchParams();
  const [msg, setMsg] = useState('Signing you in…');
  useEffect(() => { api('/auth/magic-login', { body: { token: sp.get('token') } }).then(() => (window.location.href = '/studio')).catch((e) => setMsg(e.message)); }, [sp]);
  return <p className="text-center text-muted">{msg}</p>;
}
export default function Page() { return <Suspense><Magic /></Suspense>; }
