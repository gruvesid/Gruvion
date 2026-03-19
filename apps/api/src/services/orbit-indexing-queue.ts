/**
 * BullMQ queue for Orbit indexing jobs.
 * Phase 1.1 of Implementation Roadmap — async indexing with retry + backoff.
 * Falls back to direct run if Redis unavailable (graceful degradation).
 */
import { runOrbitIndexing, type OrbitIndexingPayload } from './orbit-indexer';

const QUEUE_NAME = 'orbit-indexing';
const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let queue: any = null;
let worker: any = null;
let redisChecked = false;
let redisReachable = false;

async function checkRedisReachable(): Promise<boolean> {
  if (redisChecked) return redisReachable;
  redisChecked = true;
  try {
    const net = require('net');
    const url = new URL(REDIS_URL);
    const host = url.hostname || '127.0.0.1';
    const port = parseInt(url.port || '6379');
    return await new Promise<boolean>((resolve) => {
      const sock = net.createConnection({ host, port, timeout: 1500 }, () => {
        sock.destroy();
        redisReachable = true;
        resolve(true);
      });
      sock.on('error', () => {
        sock.destroy();
        resolve(false);
      });
      sock.on('timeout', () => {
        sock.destroy();
        resolve(false);
      });
    });
  } catch {
    return false;
  }
}

function getQueue(): any {
  if (queue) return queue;
  if (!redisReachable) return null;
  try {
    const { Queue } = require('bullmq');
    queue = new Queue(QUEUE_NAME, { connection: { url: REDIS_URL } });
    return queue;
  } catch (e: any) {
    console.warn('[orbit-queue] Redis unavailable, using direct indexing:', e?.message);
    return null;
  }
}

export async function addOrbitIndexingJob(payload: OrbitIndexingPayload): Promise<boolean> {
  if (!redisChecked) await checkRedisReachable();
  const q = getQueue();
  if (!q) return false;
  try {
    await q.add('index', payload, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 2000 },
      removeOnComplete: { count: 500 },
    });
    return true;
  } catch {
    return false;
  }
}

export function isQueueAvailable(): boolean {
  return getQueue() !== null;
}

export async function startOrbitIndexingWorker(): Promise<void> {
  if (worker) return;
  const reachable = await checkRedisReachable();
  if (!reachable) {
    console.log('[orbit-queue] Redis not available — worker disabled, using direct indexing');
    return;
  }
  try {
    const { Worker } = require('bullmq');
    worker = new Worker(
      QUEUE_NAME,
      async (job: any) => {
        await runOrbitIndexing(job.data);
      },
      {
        connection: { url: REDIS_URL },
        concurrency: 3,
      }
    );
    worker.on('failed', (job: any, err: any) => {
      console.error('[orbit-queue] Job failed:', job?.id, err?.message);
    });
    worker.on('error', () => {});
    console.log('[orbit-queue] Worker started (concurrency: 3)');
  } catch (e: any) {
    console.warn('[orbit-queue] Worker start failed:', e?.message);
  }
}
