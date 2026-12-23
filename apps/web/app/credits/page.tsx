'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, useChargeOnce } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useDemo } from '@/lib/demo';
import { useMe } from '@/lib/me';
import { Chip } from '@/components/Chip';
import { ErrorText, useAction } from '@/components/Form';

const STATUS_COLOR: Record<string, string> = { paid: 'text-emerald-300', pending: 'text-amber-300', partial: 'text-amber-300', created: 'text-muted', expired: 'text-muted', failed: 'text-rose-300', refunded: 'text-rose-300', review: 'text-amber-300' };

export default function Credits() {
  const { t } = useI18n();
  const { me } = useMe();
  const [pkgs, setPkgs] = useState<any[]>([]);
  const [curs, setCurs] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [bal, setBal] = useState<any>(null);
  const [pkg, setPkg] = useState<string>('');
  const [cur, setCur] = useState('usdttrc20');
  const demo = useDemo();
  const a = useAction();
  const chargeOnce = useChargeOnce();
  const failed = (e: Error) => a.setError(e.message);
  useEffect(() => {
    api('/payments/packages').then((r) => { setPkgs(r.items); setPkg(r.items[1]?.id ?? r.items[0]?.id); }).catch(failed);
    api('/payments/currencies').then((r) => setCurs(r.items)).catch(failed);
    if (me) { api('/payments/orders').then((r) => setOrders(r.items)).catch(failed); api('/credits/ledger').then((r) => setLedger(r.items)).catch(failed); api('/credits/balance').then(setBal).catch(failed); }
  }, [me?.id]);
  if (!me) return <p className="text-muted"><Link href="/login" className="text-accent">{t('nav.login')}</Link></p>;
  const pay = () => a.run(async () => {
    const o = await chargeOnce('/payments/orders', { package_id: pkg, pay_currency: cur, mode: 'invoice' });
    window.location.href = o.invoice_url;
  });
  const selected = curs.find((c) => c.code === cur);
  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5"><p className="text-xs text-muted">{t('cr.balance')}</p><p className="font-display text-3xl text-gold">◆ {me.credits.available.toLocaleString()}</p>{me.credits.promo_available > 0 && <p className="text-xs text-muted">{t('cr.bonus')}: {me.credits.promo_available}</p>}</div>
        <div className="card p-5"><p className="text-xs text-muted">{t('cr.held')}</p><p className="font-display text-3xl">{me.credits.held}</p></div>
        <div className="card p-5 text-xs text-muted">{bal?.expiring_soon?.length ? bal.expiring_soon.map((e: any, i: number) => <p key={i}>{e.remaining} expire on {new Date(e.expires_at).toLocaleDateString()}</p>) : <p>{t('cr.nature')}</p>}</div>
      </div>
      {demo ? <p className="card p-5 text-sm text-white/80">{t('demo.pay')}</p> : <section className="card space-y-5 p-5">
        <h2 className="font-display text-2xl">{t('cr.buy')}</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          {pkgs.map((p) => (
            <button key={p.id} onClick={() => setPkg(p.id)} className={`rounded-xl border p-4 text-left transition ${pkg === p.id ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50'}`}>
              <p className="text-sm text-muted">{p.name}</p><p className="font-display text-2xl">${p.price_usd}</p>
              <p className="text-sm text-gold">◆ {(Number(p.credits) + Number(p.bonus)).toLocaleString()}</p>{p.bonus > 0 && <p className="text-xs text-emerald-300">+{p.bonus} bonus</p>}
            </button>
          ))}
        </div>
        <div>
          <span className="label">{t('cr.network')}</span>
          <div className="flex flex-wrap gap-1.5">{curs.map((c) => <Chip key={c.code} on={cur === c.code} onClick={() => setCur(c.code)}>{c.label} · {c.network}{c.featured ? ' ★' : ''}</Chip>)}</div>
          {selected && <p className="mt-2 text-xs text-amber-300">⚠ {t('cr.warn')} {selected.network}: {selected.address_hint}</p>}
        </div>
        <ErrorText error={a.error} />
        <button className="btn-primary px-6 py-3" onClick={pay} disabled={a.busy || !pkg || !me.email_verified}>{t('cr.pay')} (NOWPayments)</button>
        <p className="text-xs text-muted">{t('cr.nature')}</p>
      </section>}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h3 className="mb-3 font-semibold">{t('cr.orders')}</h3>
          <table className="data"><tbody>{orders.map((o) => (
            <tr key={o.id}><td><Link className="text-accent" href={`/credits/orders/${o.id}`}>{new Date(o.created_at).toLocaleString()}</Link></td><td>${o.price_amount}</td><td>{o.pay_currency}</td><td className={STATUS_COLOR[o.status]}>{o.status}</td><td>+{o.credits_granted}</td></tr>
          ))}</tbody></table>
        </section>
        <section className="card p-5">
          <h3 className="mb-3 font-semibold">{t('cr.ledger')}</h3>
          <table className="data"><tbody>{ledger.map((l) => (
            <tr key={l.id}><td className="text-xs text-muted">{new Date(l.created_at).toLocaleString()}</td><td>{l.type}</td><td className={l.amount > 0 ? 'text-emerald-300' : 'text-rose-300'}>{l.amount > 0 ? '+' : ''}{l.amount}</td><td className="text-xs text-muted">{l.memo}</td></tr>
          ))}</tbody></table>
        </section>
      </div>
    </div>
  );
}
