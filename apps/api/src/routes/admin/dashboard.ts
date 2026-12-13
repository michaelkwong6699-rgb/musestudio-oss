import type { FastifyInstance } from 'fastify';
import { one, q } from '../../lib/db.js';
import { staff } from './guard.js';

export async function adminDashboard(app: FastifyInstance) {
  app.get('/admin/dashboard', async (req) => {
    staff(req, 'dashboard');
    const [users, gens, gen24, revenue, currencies, providers, reports, credits, daily] = await Promise.all([
      one(`SELECT COUNT(*)::int total,
                  COUNT(*) FILTER (WHERE created_at > now() - interval '24 hours')::int new_24h,
                  COUNT(*) FILTER (WHERE last_login_at > now() - interval '24 hours')::int dau,
                  COUNT(*) FILTER (WHERE email_verified_at IS NOT NULL)::int email_verified,
                  COUNT(*) FILTER (WHERE status IN ('limited','suspended','banned'))::int restricted
           FROM users WHERE role='user'`),
      one(`SELECT COUNT(*) FILTER (WHERE id IN (SELECT DISTINCT user_id FROM age_verifications WHERE result='passed'))::int FROM users`),
      q(`SELECT status, COUNT(*)::int n FROM generation_jobs WHERE created_at > now() - interval '24 hours' GROUP BY status`),
      one(`SELECT COALESCE(SUM(price_amount) FILTER (WHERE paid_at > now() - interval '24 hours'),0)::float usd_24h,
                  COALESCE(SUM(price_amount) FILTER (WHERE paid_at > now() - interval '30 days'),0)::float usd_30d,
                  COUNT(*) FILTER (WHERE status IN ('paid','partial'))::int paid_orders,
                  COUNT(DISTINCT user_id) FILTER (WHERE status IN ('paid','partial'))::int paying_users,
                  COUNT(*) FILTER (WHERE status='pending' AND updated_at < now() - interval '2 hours')::int stale_pending
           FROM payment_orders`),
      q(`SELECT pay_currency, COUNT(*)::int n, SUM(price_amount)::float usd FROM payment_orders WHERE status IN ('paid','partial') GROUP BY pay_currency ORDER BY usd DESC`),
      q(`SELECT p.key, p.display_name, p.enabled, p.health_ok, p.cost_per_image_usd::float cost,
                COUNT(j.*)::int jobs_7d,
                COUNT(j.*) FILTER (WHERE j.status IN ('succeeded','partial'))::int ok_7d,
                COALESCE(percentile_cont(0.95) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (j.finished_at - j.started_at))),0)::float p95_sec,
                COALESCE(SUM((j.safety_report->>'passed')::int),0)::int images_7d
         FROM providers p LEFT JOIN generation_jobs j ON j.provider_key=p.key AND j.created_at > now() - interval '7 days'
         GROUP BY p.key ORDER BY p.priority`),
      q(`SELECT severity, COUNT(*)::int n, COUNT(*) FILTER (WHERE sla_due_at < now())::int overdue FROM reports WHERE status IN ('open','in_review') GROUP BY severity ORDER BY severity`),
      one(`SELECT COALESCE(SUM(-balance) FILTER (WHERE kind='issuance'),0)::bigint issued, COALESCE(SUM(balance) FILTER (WHERE kind='revenue'),0)::bigint consumed,
                  COALESCE(SUM(-balance) FILTER (WHERE kind='promo'),0)::bigint promo FROM credit_accounts WHERE owner_type='system'`),
      q(`SELECT d::date AS day,
                (SELECT COUNT(*) FROM generation_jobs WHERE created_at::date=d::date)::int generations,
                (SELECT COUNT(*) FROM moderation_events WHERE created_at::date=d::date AND gate IN ('input','output'))::int blocks,
                (SELECT COALESCE(SUM(price_amount),0) FROM payment_orders WHERE paid_at::date=d::date)::float revenue,
                (SELECT COUNT(*) FROM users WHERE created_at::date=d::date AND role='user')::int signups
         FROM generate_series(now() - interval '13 days', now(), interval '1 day') d ORDER BY d`),
    ]);
    const total24 = gen24.reduce((s: number, r: any) => s + r.n, 0);
    const blocked24 = gen24.filter((r: any) => r.status.startsWith('blocked')).reduce((s: number, r: any) => s + r.n, 0);
    return {
      users: { ...users, age_verified: gens?.count ?? 0 }, generations_24h: gen24, block_rate_24h: total24 ? blocked24 / total24 : 0,
      revenue, currencies, providers, reports, credits, daily,
    };
  });
}
