'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from './api';

export type Me = {
  id: string; email: string; display_name: string | null; role: string; status: string; email_verified: boolean; birth_year_declared: boolean;
  country_code: string | null; totp_enabled: boolean; age_verified: 'L2' | 'L3' | null; nsfw_enabled: boolean; nsfw_eligible: boolean; nsfw_allowed: boolean;
  allowed_ratings: string[]; needs: string[]; region: { country: string; mode: string; av_required: boolean; nsfw_min_level: string; force_censor: boolean; warning_label: string | null };
  credits: { available: number; held: number; promo_available: number };
};
const Ctx = createContext<{ me: Me | null; loading: boolean; refresh: () => Promise<void> }>({ me: null, loading: true, refresh: async () => {} });

export function MeProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try { setMe(await api<Me>('/me')); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);
  return <Ctx.Provider value={{ me, loading, refresh }}>{children}</Ctx.Provider>;
}
export const useMe = () => useContext(Ctx);

export function useTaxonomy() {
  const [tx, setTx] = useState<any>(null);
  useEffect(() => { api('/taxonomy').then(setTx).catch(() => {}); }, []);
  return tx;
}
