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
export async function publishJobEvent(id: string, payload: unknown) {
  await redis.publish(jobChannel(id), JSON.stringify(payload));
}
