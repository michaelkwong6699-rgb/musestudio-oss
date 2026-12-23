import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import crypto from 'node:crypto';
import { one, q } from '../lib/db.js';
import { access, idemKey, requireAgeGate, requireUser } from '../http/context.js';
import { createGeneration, createVariation, prepare } from '../domain/generation.js';
import { RecipeSchema } from '../domain/recipe.js';
import { serializeImage } from './catalog.js';
import { config } from '../lib/config.js';
import { onJobEvent } from '../lib/queue.js';
import { badRequest, notFound } from '../lib/errors.js';
import { checkPoseUpload } from '../safety/upload.js';
import { storage } from '../storage/storage.js';
import { recordEvent, applyRisk, inputGate } from '../safety/gates.js';
import { contentPolicy } from '../lib/errors.js';

async function jobView(job: any, forceCensor: boolean) {
  const imgs = await q("SELECT * FROM images WHERE job_id=$1 AND status='visible' ORDER BY created_at", [job.id]);
  return {
    id: job.id, status: job.status, rating: job.rating, credits_cost: job.credits_cost, credits_charged: job.safety_report?.charged ?? null,
    image_count: job.image_count, recipe: job.recipe, created_at: job.created_at, finished_at: job.finished_at,
    // never reveal which safety rule fired
    error: job.status === 'blocked_input' || job.status === 'blocked_output' ? 'CONTENT_POLICY' : job.status === 'failed' ? 'GENERATION_FAILED' : null,
    blocked_count: job.safety_report?.blocked ?? 0,
    images: await Promise.all(imgs.map((i) => serializeImage(i, forceCensor))),
  };
}

/** Demo site: a later question about this job may reach another copy (see domain/demo.ts), so wait and answer with the pictures themselves. */
async function finishedJob(id: string, forceCensor: boolean) {
  let job: any;
  for (const end = Date.now() + 30_000; ; await new Promise((r) => setTimeout(r, 100))) {
    job = await one('SELECT * FROM generation_jobs WHERE id=$1', [id]);
    if (!['queued', 'running'].includes(job.status) || Date.now() > end) break;
  }
  const view = await jobView(job, forceCensor);
  const inline = async (url: string) => {
    const key = decodeURIComponent(new URL(url, 'http://x').pathname.split('/files/')[1] ?? '');
    return key.endsWith('.webp') ? `data:image/webp;base64,${(await storage.get('main', key)).toString('base64')}` : url;
  };
  view.images = await Promise.all(view.images.map(async (i) => ({ ...i, url: await inline(i.url), thumb_url: await inline(i.thumb_url) })));
  return { status: job.status, job: view };
}

export async function studioRoutes(app: FastifyInstance) {
  app.post('/studio/estimate', async (req) => {
    const u = requireUser(req);
    requireAgeGate(req);
    const a = await access(req);
    const p = await prepare(u, a, req.body as any);
    return {
      credits: p.price.total, per_image: p.price.perImage, provider_hint: p.decision.candidates[0]?.display_name ?? null,
      warnings: [...p.warnings, ...(p.gate.ok ? [] : ['CONTENT_POLICY'])],
    };
  });

  app.post('/generations', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    requireAgeGate(req);
    const a = await access(req);
    const r = await createGeneration(u, a, req.body as any, idemKey(req), req.geo.country);
    return reply.code(202).send(config.DEMO_MODE ? { ...r, ...(await finishedJob(r.job_id, a.policy.force_censor)) } : r);
  });

  app.get('/generations', async (req) => {
    const u = requireUser(req);
    const a = await access(req);
    const { cursor } = z.object({ cursor: z.string().optional() }).parse(req.query);
    const rows = await q(`SELECT * FROM generation_jobs WHERE user_id=$1 ${cursor ? 'AND created_at < $2' : ''} ORDER BY created_at DESC LIMIT 20`, cursor ? [u.id, new Date(cursor)] : [u.id]);
    return { items: await Promise.all(rows.map((j) => jobView(j, a.policy.force_censor))), next_cursor: rows.length === 20 ? rows[19].created_at.toISOString() : null };
  });

  app.get('/generations/:id', async (req) => {
    const u = requireUser(req);
    const a = await access(req);
    const job = await one('SELECT * FROM generation_jobs WHERE id=$1 AND user_id=$2', [(req.params as any).id, u.id]);
    if (!job) throw notFound();
    return jobView(job, a.policy.force_censor);
  });

  /** SSE progress (falls back to polling GET /generations/:id on the client). */
  app.get('/generations/:id/events', async (req, reply) => {
    const u = requireUser(req);
    const id = (req.params as any).id;
    const current = () => one('SELECT id, status FROM generation_jobs WHERE id=$1 AND user_id=$2', [id, u.id]);
    if (!(await current())) throw notFound();
    reply.raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    let off: (() => void) | undefined;
    let done = false;
    const ping = setInterval(() => reply.raw.write(': ping\n\n'), 15_000);
    const close = () => { done = true; clearInterval(ping); off?.(); };
    const send = (msg: string) => {
      if (done) return;
      reply.raw.write(`data: ${msg}\n\n`);
      if (!['queued', 'running'].includes(JSON.parse(msg).status)) { close(); reply.raw.end(); }
    };
    reply.raw.on('close', close);
    try {
      off = await onJobEvent(id, send);
      if (done) { off(); return reply; } // the viewer left while we were subscribing
      // Read the status only now: a job that finished before we listened will not announce it again.
      send(JSON.stringify({ status: (await current())?.status ?? 'failed' }));
    } catch (e) {
      req.log.error(e);
      close();
      reply.raw.end();
    }
    return reply;
  });

  // ── Characters ──
  const CharBody = z.object({ name: z.string().min(1).max(60), recipe: z.any() });
  app.get('/characters', async (req) => {
    const u = requireUser(req);
    return { items: await q("SELECT id, name, recipe, visibility, created_at FROM characters WHERE user_id=$1 AND status='active' ORDER BY created_at DESC", [u.id]) };
  });
  app.post('/characters', async (req) => {
    const u = requireUser(req);
    const b = CharBody.parse(req.body);
    const recipe = RecipeSchema.parse(b.recipe); // age 21–60 etc. enforced here too
    const g = await inputGate({ extra: `${b.name} ${recipe.extra_text ?? ''}` });
    if (!g.ok) { await recordEvent({ userId: u.id, gate: 'input', category: g.category, detail: g.detail }); await applyRisk(u.id, g.category); throw contentPolicy(); }
    return one('INSERT INTO characters(user_id, name, recipe) VALUES ($1,$2,$3) RETURNING id, name, recipe, created_at', [u.id, b.name, JSON.stringify(recipe)]);
  });
  app.patch('/characters/:id', async (req) => {
    const u = requireUser(req);
    const b = CharBody.partial().parse(req.body);
    const recipe = b.recipe ? RecipeSchema.parse(b.recipe) : null;
    const g = await inputGate({ extra: `${b.name ?? ''} ${recipe?.extra_text ?? ''}`.trim() });
    if (!g.ok) { await recordEvent({ userId: u.id, gate: 'input', category: g.category, detail: g.detail }); await applyRisk(u.id, g.category); throw contentPolicy(); }
    const r = await one("UPDATE characters SET name=COALESCE($3,name), recipe=COALESCE($4,recipe) WHERE id=$1 AND user_id=$2 AND status='active' RETURNING id, name, recipe",
      [(req.params as any).id, u.id, b.name ?? null, recipe ? JSON.stringify(recipe) : null]);
    if (!r) throw notFound();
    return r;
  });
  app.delete('/characters/:id', async (req) => {
    const u = requireUser(req);
    await q("UPDATE characters SET status='removed' WHERE id=$1 AND user_id=$2 AND status='active'", [(req.params as any).id, u.id]);
    return { ok: true };
  });

  // ── Pose skeleton upload (line art only; real faces rejected) ──
  app.post('/uploads/pose', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req) => {
    const u = requireUser(req);
    const file = await req.file();
    if (!file) throw badRequest('NO_FILE');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) throw badRequest('UNSUPPORTED_TYPE', 'PNG, JPEG or WebP only');
    const buf = await file.toBuffer();
    const r = await checkPoseUpload(buf);
    if (!r.ok) {
      await recordEvent({ userId: u.id, gate: 'upload', category: r.reason === 'real_face' ? 'real_person' : 'upload_rejected', detail: r.report ?? {} });
      if (r.reason === 'real_face') await applyRisk(u.id, 'real_person');
      throw badRequest('UPLOAD_REJECTED', 'Only skeleton or line-art pose references are accepted. Photos of people are not allowed.');
    }
    const key = `uploads/${u.id}/${crypto.randomUUID()}.png`;
    await storage.put('main', key, r.png, 'image/png');
    return one("INSERT INTO uploads(user_id, kind, storage_key, check_report) VALUES ($1,'pose_skeleton',$2,$3) RETURNING id, created_at", [u.id, key, JSON.stringify(r.report)]);
  });

  // ── My images ──
  app.get('/images/mine', async (req) => {
    const u = requireUser(req);
    const a = await access(req);
    const rows = await q("SELECT * FROM images WHERE user_id=$1 AND status='visible' AND rating = ANY($2) ORDER BY created_at DESC LIMIT 200", [u.id, a.allowed]);
    return { items: await Promise.all(rows.map((r) => serializeImage(r, a.policy.force_censor, { recipe: r.recipe }))) };
  });
  app.post('/images/:id/variations', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const u = requireUser(req);
    requireAgeGate(req);
    const a = await access(req);
    return reply.code(202).send(await createVariation(u, a, (req.params as any).id, req.geo.country, idemKey(req)));
  });
  app.delete('/images/:id', async (req) => {
    const u = requireUser(req);
    await q("UPDATE images SET status='removed', visibility='private' WHERE id=$1 AND user_id=$2 AND status='visible'", [(req.params as any).id, u.id]);
    return { ok: true };
  });
}
