import { Worker, UnrecoverableError } from 'bullmq';
import { config, assertProductionSafety } from './lib/config.js';
import { one, q, tx, pool } from './lib/db.js';
import { newRedis } from './lib/redis.js';
import { GEN_QUEUE, MAINT_QUEUE, maintQueue, publishJobEvent } from './lib/queue.js';
import { route } from './providers/router.js';
import { download } from './providers/http.js';
import { instantiate } from './providers/registry.js';
import { processOutput } from './domain/imagePipeline.js';
import { quarantineImages } from './storage/quarantine.js';
import { settle, expireLots, reconcile } from './domain/ledger.js';
import { recordEvent, applyRisk } from './safety/gates.js';
import { RESOLUTIONS } from './domain/taxonomy.js';
import { storage } from './storage/storage.js';
import { syncStalePayments } from './payments/service.js';
import { sendMail } from './lib/mailer.js';
import { allProviderRows } from './providers/registry.js';

assertProductionSafety();

async function finalize(jobId: string, status: string, charged: number, error?: string, extra: Record<string, unknown> = {}) {
  await tx(async (c) => {
    const job = await one('SELECT * FROM generation_jobs WHERE id=$1 FOR UPDATE', [jobId], c);
    if (!job || ['succeeded', 'partial', 'failed', 'blocked_output', 'refunded'].includes(job.status)) return;
    await settle(c, job.user_id, jobId, job.credits_cost, charged, job.rating);
    await q(`UPDATE generation_jobs SET status=$2, error=$3, finished_at=now(), safety_report = safety_report || $4::jsonb WHERE id=$1`,
      [jobId, status, error ?? null, JSON.stringify({ ...extra, charged })], c);
  });
  await publishJobEvent(jobId, { status, charged });
}

export async function runGeneration(jobId: string, attempt: number, maxAttempts: number) {
  const job = await one('SELECT * FROM generation_jobs WHERE id=$1', [jobId]);
  if (!job || !['queued', 'running'].includes(job.status)) return;
  const owner = await one("SELECT status FROM users WHERE id=$1", [job.user_id]);
  if (!['active', 'limited'].includes(owner?.status)) return finalize(jobId, 'failed', 0, 'ACCOUNT_RESTRICTED');
  // A worker that died after storing pictures but before settling: charge for those instead of generating them again.
  const delivered = await one<{ n: number }>("SELECT COUNT(*)::int n FROM images WHERE job_id=$1 AND status <> 'quarantined'", [jobId]);
  if (delivered?.n) return finalize(jobId, delivered.n >= job.image_count ? 'succeeded' : 'partial', Math.min(delivered.n, job.image_count) * job.credits_per_image, undefined, { recovered: delivered.n });
  await q("UPDATE generation_jobs SET status='running', started_at=COALESCE(started_at, now()), attempts=attempts+1 WHERE id=$1", [jobId]);
  await publishJobEvent(jobId, { status: 'running' });
  const recipe = job.recipe;
  const decision = await route({ ethnicity: recipe.identity.ethnicity, style: recipe.style, rating: job.rating, resolution: RESOLUTIONS[recipe.output.resolution], aspect: recipe.output.aspect });
  if (!decision.candidates.length) return finalize(jobId, 'failed', 0, 'NO_PROVIDER_AVAILABLE', { skipped: decision.skipped });

  const dims = (await import('./domain/recipe.js')).dims(recipe.output.aspect, recipe.output.resolution);
  let poseSkeleton: Buffer | undefined;
  if (recipe.pose.upload_id) {
    const up = await one('SELECT storage_key FROM uploads WHERE id=$1', [recipe.pose.upload_id]);
    if (up) poseSkeleton = await storage.get('main', up.storage_key).catch(() => undefined);
  }
  const errors: unknown[] = [];
  let retryable = true;
  for (const row of decision.candidates) {
    const provider = instantiate(row);
    await q('UPDATE generation_jobs SET provider_key=$2 WHERE id=$1', [jobId, row.key]);
    const res = await provider.generate({
      jobId, prompt: job.compiled_prompt, negativePrompt: job.negative_prompt, width: dims.width, height: dims.height,
      count: job.image_count, seed: recipe.output.seed ?? null, rating: job.rating, timeoutMs: config.GENERATION_TIMEOUT_MS, poseSkeleton,
    });
    if (res.providerJobRef) await q('UPDATE generation_jobs SET provider_job_ref=$2 WHERE id=$1', [jobId, res.providerJobRef]);
    if (res.status === 'rejected_by_provider') {
      // Content signal: never fail over to another provider to bypass its filter (dev guide §8.3, T&S §9).
      await recordEvent({ userId: job.user_id, jobId, gate: 'output', category: 'provider_rejected', detail: { provider: row.key, error: res.error } });
      await applyRisk(job.user_id, 'provider_rejected');
      return finalize(jobId, 'blocked_output', 0, 'PROVIDER_REJECTED', { provider: row.key });
    }
    if (res.status !== 'succeeded' || !res.images?.length) {
      errors.push({ provider: row.key, error: res.error });
      if (res.error && !res.error.retryable) { retryable = false; break; }
      continue;
    }
    const allowed = job.safety_report?.allowed ?? ['sfw'];
    let passed = 0;
    const blocked: string[] = [];
    let broken = 0;
    for (const im of res.images.slice(0, job.image_count)) {
      try {
        const bytes = im.bytes ?? (im.url ? (await download(im.url)).bytes : null);
        if (!bytes) { broken++; continue; }
        const out = await processOutput(bytes, im.mime, { userId: job.user_id, jobId, requested: job.rating, allowed, provider: row.key, recipe: { ...recipe, output: { ...recipe.output, seed: im.seed ?? recipe.output.seed } } });
        if (out.passed) passed++; else blocked.push(out.category!);
      } catch (e) {
        // One unusable picture must not cost the user the others.
        broken++;
        console.error('[worker] picture could not be processed', jobId, (e as Error).message);
      }
    }
    // The account is frozen by then, but pictures later in the same job were stored after that: isolate them too.
    if (blocked.includes('csam_suspect')) await tx((c) => quarantineImages(c, "job_id=$1", [jobId]));
    const charged = passed * job.credits_per_image;
    const status = passed === job.image_count ? 'succeeded' : passed > 0 ? 'partial' : blocked.length ? 'blocked_output' : 'failed';
    return finalize(jobId, status, charged, blocked.length ? `BLOCKED:${blocked.join(',')}` : broken ? 'UNUSABLE_OUTPUT' : undefined, { provider: row.key, passed, blocked: blocked.length, broken });
  }
  if (retryable && attempt + 1 < maxAttempts) {
    await q("UPDATE generation_jobs SET status='queued', error=$2 WHERE id=$1", [jobId, JSON.stringify(errors).slice(0, 1000)]);
    throw new Error('all providers failed (retryable)');
  }
  return finalize(jobId, 'failed', 0, JSON.stringify(errors).slice(0, 1000));
}

export function startWorkers() {
  const gen = new Worker(GEN_QUEUE, async (j) => {
    try {
      await runGeneration(j.data.jobId, j.attemptsMade, j.opts.attempts ?? 1);
    } catch (e) {
      if ((e as Error).message.includes('retryable')) throw e;
      console.error('[worker] job crashed', j.data.jobId, e);
      await finalize(j.data.jobId, 'failed', 0, 'INTERNAL_ERROR');
      throw new UnrecoverableError((e as Error).message);
    }
  }, { connection: newRedis(), concurrency: Number(process.env.WORKER_CONCURRENCY ?? 4) });
  gen.on('failed', (j, e) => console.warn('[worker] generation failed', j?.id, e.message));

  const maint = new Worker(MAINT_QUEUE, async (j) => {
    switch (j.name) {
      case 'payments.sync': return syncStalePayments();
      case 'credits.expire': {
        await q('DELETE FROM sessions WHERE expires_at < now()');
        await q("DELETE FROM email_tokens WHERE expires_at < now() - interval '1 day'");
        return tx((c) => expireLots(c));
      }
      case 'ledger.reconcile': {
        const diffs = await reconcile();
        if (diffs.length) await sendMail(config.SAFETY_ALERT_EMAIL, '[ALERT] Ledger reconciliation mismatch', JSON.stringify(diffs, null, 2));
        return diffs.length;
      }
      case 'providers.health': {
        for (const row of await allProviderRows()) {
          if (!row.enabled) continue;
          const ok = await instantiate(row).healthCheck().catch(() => false);
          await q('UPDATE providers SET health_ok=$2, health_checked_at=now() WHERE key=$1', [row.key, ok]);
        }
        return;
      }
      case 'jobs.stuck': {
        // Jobs running > 10 min are failed and refunded.
        const stuck = await q("SELECT id FROM generation_jobs WHERE status IN ('running','queued') AND updated_at < now() - interval '10 minutes'");
        for (const s of stuck) await finalize(s.id, 'failed', 0, 'TIMEOUT');
        return stuck.length;
      }
    }
  }, { connection: newRedis(), concurrency: 1 });
  maint.on('failed', (j, e) => console.warn('[maint] failed', j?.name, e.message));
  return [gen, maint];
}

export async function scheduleMaintenance() {
  await maintQueue.upsertJobScheduler('payments.sync', { every: 5 * 60_000 }, { name: 'payments.sync' });
  await maintQueue.upsertJobScheduler('credits.expire', { pattern: '15 3 * * *' }, { name: 'credits.expire' });
  await maintQueue.upsertJobScheduler('ledger.reconcile', { pattern: '30 3 * * *' }, { name: 'ledger.reconcile' });
  await maintQueue.upsertJobScheduler('providers.health', { every: 5 * 60_000 }, { name: 'providers.health' });
  await maintQueue.upsertJobScheduler('jobs.stuck', { every: 2 * 60_000 }, { name: 'jobs.stuck' });
}

if (process.argv[1]?.match(/worker\.(ts|js)$/)) {
  const workers = startWorkers();
  scheduleMaintenance().then(() => console.log('[worker] started'));
  // Finish the pictures in progress before leaving; a second signal leaves at once.
  let stopping = false;
  const stop = async () => {
    if (stopping) process.exit(1);
    stopping = true;
    await Promise.all(workers.map((w) => w.close()));
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
}
