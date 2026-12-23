import { NextResponse, type NextRequest } from 'next/server';

const API = process.env.API_INTERNAL_URL ?? 'http://localhost:4000';
const GEO_HEADER = (process.env.GEO_COUNTRY_HEADER ?? 'cf-ipcountry').toLowerCase();
// Proof that the request came through our CDN / proxy. Passed through untouched; the API verifies it.
const PROXY_SECRET_HEADER = (process.env.PROXY_SECRET_HEADER ?? 'x-origin-auth').toLowerCase();
const CLIENT_IP_HEADER = (process.env.CLIENT_IP_HEADER ?? 'cf-connecting-ip').toLowerCase();
const DEV_OVERRIDE = process.env.NODE_ENV !== 'production' && process.env.GEO_DEV_OVERRIDE !== 'false';
// Pages reachable before the 18+ gate: the gate itself, the 451 page and text-only legal pages.
const GATE_FREE = [/^\/age-gate/, /^\/blocked/, /^\/legal\//, /^\/admin/, /^\/robots\.txt$/];

/**
 * Runs before every page (dev guide §3 "进站年龄门实现"):
 *  1. region check → 451 for blocked regions (mainland China etc.)
 *  2. 18+ gate: without the age_gate cookie NOTHING but the gate page is rendered — crawlers included.
 */
export async function middleware(req: NextRequest) {
  const url = req.nextUrl;
  const path = url.pathname;
  const res = NextResponse.next();

  let devCountry = req.cookies.get('dev_country')?.value;
  if (DEV_OVERRIDE && url.searchParams.get('__country')) {
    devCountry = url.searchParams.get('__country')!.toUpperCase();
    res.cookies.set('dev_country', devCountry, { path: '/' });
  }

  if (!path.startsWith('/admin')) {
    try {
      const headers: Record<string, string> = {};
      const c = req.headers.get(GEO_HEADER);
      if (c) headers[GEO_HEADER] = c;
      const sub = req.headers.get('cf-region-code');
      if (sub) headers['cf-region-code'] = sub;
      for (const h of [CLIENT_IP_HEADER, 'x-forwarded-for', PROXY_SECRET_HEADER]) { const v = req.headers.get(h); if (v) headers[h] = v; }
      if (DEV_OVERRIDE && devCountry) headers['x-dev-country'] = devCountry;
      const r = await fetch(`${API}/api/v1/geo`, { headers, cache: 'no-store' });
      const geo = r.status === 451 ? { blocked: true } : await r.json();
      if (!r.ok && r.status !== 451) throw new Error('geo lookup failed');
      if (geo.blocked) {
        if (path.startsWith('/blocked')) return res;
        return NextResponse.rewrite(new URL('/blocked', req.url), { status: 451 });
      }
    } catch {
      // Fail closed for content: if we cannot determine the region, only the gate page is shown.
      if (!path.startsWith('/age-gate') && !path.startsWith('/legal/')) return NextResponse.rewrite(new URL('/age-gate?unavailable=1', req.url));
    }
  }

  if (!GATE_FREE.some((r) => r.test(path)) && req.cookies.get('age_gate')?.value !== '1') {
    const to = new URL('/age-gate', req.url);
    if (path !== '/') to.searchParams.set('next', path + url.search);
    return NextResponse.redirect(to);
  }
  return res;
}

export const config = { matcher: ['/((?!api/|_next/|favicon\\.ico|.*\\.(?:png|svg|webp|ico|txt)$).*)'] };
