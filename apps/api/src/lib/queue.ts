import { Queue } from 'bullmq';
import { newRedis, redis } from './redis.js';

export const GEN_QUEUE = 'generation';
export const MAINT_QUEUE = 'maintenance';
export const genQueue = new Queue(GEN_QUEUE, { connection: newRedis() });
export const maintQueue = new Queue(MAINT_QUEUE, { connection: newRedis() });

export async function enqueueGeneration(jobId: string) {
  await genQueue.add('generate', { jobId }, { jobId, attempts: 3, backoff: { type: 'exponential', delay: 3000 }, removeOnComplete: 1000, removeOnFail: 5000 });
}

export const jobChannel = (id: string) => `gen:${id}`;
/** One Redis connection serves every open progress stream; each viewer only adds a listener. */
let sub: ReturnType<typeof newRedis> | null = null;
const listeners = new Map<string, Set<(msg: string) => void>>();
export async function onJobEvent(id: string, fn: (msg: string) => void): Promise<() => void> {
  if (!sub) {
    sub = newRedis();
    sub.on('message', (ch, msg) => { for (const l of [...(listeners.get(ch) ?? [])]) l(msg); });
  }
  const ch = jobChannel(id);
  const set = listeners.get(ch) ?? new Set();
  listeners.set(ch, set.add(fn));
  const off = () => {
    if (!set.delete(fn) || set.size || listeners.get(ch) !== set) return;
    listeners.delete(ch);
    sub!.unsubscribe(ch).catch(() => {});
  };
  try { await sub.subscribe(ch); } catch (e) { off(); throw e; }
  return off;
}
export async function publishJobEvent(id: string, payload: unknown) {
  await redis.publish(jobChannel(id), JSON.stringify(payload));
}
