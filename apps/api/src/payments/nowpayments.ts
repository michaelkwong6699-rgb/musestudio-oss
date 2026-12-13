import { config } from '../lib/config.js';
import { hmacHex, safeEqualHex } from '../lib/crypto.js';
import { redis } from '../lib/redis.js';

/** Recursively sort object keys (NOWPayments IPN signature scheme). */
export function sortKeys(v: any): any {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.keys(v).sort().reduce((o: any, k) => { o[k] = sortKeys(v[k]); return o; }, {});
  return v;
}
export const signIpn = (payload: unknown, secret = config.NOWPAYMENTS_IPN_SECRET) => hmacHex('sha512', secret, JSON.stringify(sortKeys(payload)));
export function verifyIpn(rawBody: string, signature: string | undefined): { ok: boolean; payload: any } {
  let payload: any;
  try { payload = JSON.parse(rawBody); } catch { return { ok: false, payload: { raw: rawBody.slice(0, 2000) } }; }
  if (!signature) return { ok: false, payload };
  return { ok: safeEqualHex(signIpn(payload), signature.toLowerCase()), payload };
}

const base = () => config.NOWPAYMENTS_BASE_URL ?? (config.NOWPAYMENTS_MODE === 'sandbox' ? 'https://api-sandbox.nowpayments.io/v1' : 'https://api.nowpayments.io/v1');

async function api(path: string, init: RequestInit = {}) {
  const res = await fetch(base() + path, {
    ...init,
    headers: { 'x-api-key': config.NOWPAYMENTS_API_KEY ?? '', 'content-type': 'application/json', ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(20_000),
  });
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`NOWPayments ${path} ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
  return body;
}

export interface InvoiceReq { price_amount: number; price_currency: string; pay_currency?: string; order_id: string; order_description: string; ipn_callback_url: string; success_url: string; cancel_url: string }
export interface PaymentReq { price_amount: number; price_currency: string; pay_currency: string; order_id: string; order_description: string; ipn_callback_url: string }

export const np = {
  mode: () => config.NOWPAYMENTS_MODE,
  async status() { return config.NOWPAYMENTS_MODE === 'mock' ? { message: 'OK (mock)' } : api('/status'); },
  async merchantCoins(): Promise<string[]> {
    if (config.NOWPAYMENTS_MODE === 'mock') return ['usdttrc20', 'usdtbsc', 'usdterc20', 'usdtmatic', 'usdtsol', 'usdc', 'btc', 'eth', 'ltc'];
    const cached = await redis.get('np:coins');
    if (cached) return JSON.parse(cached);
    const r = await api('/merchant/coins');
    const coins = (r.selectedCurrencies ?? r.currencies ?? []).map((c: any) => String(typeof c === 'string' ? c : c.code).toLowerCase());
    await redis.set('np:coins', JSON.stringify(coins), 'EX', 600);
    return coins;
  },
  async minAmount(currency: string): Promise<number> {
    if (config.NOWPAYMENTS_MODE === 'mock') return 1;
    const r = await api(`/min-amount?currency_from=${currency}&currency_to=${currency}&fiat_equivalent=usd`);
    return Number(r.fiat_equivalent ?? 0);
  },
  async createInvoice(req: InvoiceReq): Promise<{ id: string; invoice_url: string }> {
    if (config.NOWPAYMENTS_MODE === 'mock') {
      const id = `mockinv_${req.order_id.slice(0, 8)}`;
      return { id, invoice_url: `${config.PUBLIC_BASE_URL}/pay/mock/${req.order_id}` };
    }
    const r = await api('/invoice', { method: 'POST', body: JSON.stringify(req) });
    return { id: String(r.id), invoice_url: r.invoice_url };
  },
  async createPayment(req: PaymentReq) {
    if (config.NOWPAYMENTS_MODE === 'mock') {
      const payment_id = String(Date.now()) + Math.floor(Math.random() * 1000);
      const pay_amount = Number((req.price_amount * 1.005).toFixed(6));
      const state = { payment_id, payment_status: 'waiting', pay_address: req.pay_currency.includes('trc20') ? 'TMockAddr' + payment_id.slice(-10) : '0xmock' + payment_id.padStart(36, '0'), pay_amount, actually_paid: 0, pay_currency: req.pay_currency, price_amount: req.price_amount, price_currency: req.price_currency, order_id: req.order_id };
      await redis.set(`np:mock:${payment_id}`, JSON.stringify(state), 'EX', 86400);
      return { ...state, expiration_estimate_date: new Date(Date.now() + 20 * 60_000).toISOString() };
    }
    return api('/payment', { method: 'POST', body: JSON.stringify(req) });
  },
  async getPayment(paymentId: string): Promise<any> {
    if (config.NOWPAYMENTS_MODE === 'mock') {
      const s = await redis.get(`np:mock:${paymentId}`);
      if (!s) throw new Error('unknown mock payment');
      return JSON.parse(s);
    }
    return api(`/payment/${paymentId}`);
  },
};

/** DEV/MOCK ONLY: remember the simulated remote state so the "re-fetch on finished" defence works in mock mode too. */
export async function mockRemember(state: any) {
  await redis.set(`np:mock:${state.payment_id}`, JSON.stringify(state), 'EX', 86400);
}
