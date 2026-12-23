'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { useAction } from '@/components/Form';
import { api } from './api';

/** True on the public demo site (DEMO_MODE=1 on the server). */
const Ctx = createContext(false);
export const DemoProvider = ({ demo, children }: { demo: boolean; children: ReactNode }) => <Ctx.Provider value={demo}>{children}</Ctx.Provider>;
export const useDemo = () => useContext(Ctx);

/** Signs the visitor in with a throw-away account and opens the studio. */
export function useDemoLogin() {
  const a = useAction();
  return { ...a, start: () => a.run(async () => { await api('/auth/demo', { body: {} }); window.location.href = '/studio'; }) };
}
