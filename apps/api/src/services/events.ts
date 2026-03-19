/**
 * Phase 3.1 — Platform Event Bus (Redis Streams).
 * Publish and subscribe to platform events across Orbit, Shift, Sense, Connectors.
 * Gracefully degrades to no-op when Redis is unavailable.
 */
import { randomUUID } from 'crypto';
import 'dotenv/config';

const STREAM_KEY = 'platform_events';
const GROUP_NAME = 'platform_consumers';
const CONSUMER_PREFIX = 'events_';

export type SourceApp = 'orbit' | 'shift' | 'sense' | 'pulse' | 'system';

export interface PlatformEvent {
  id: string;
  type: string;
  source_app: SourceApp;
  org_id: string;
  user_id: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let redisEmit: any = null;
let redisSub: any = null;
const handlers: { eventType: string; handler: (event: PlatformEvent) => Promise<void> }[] = [];
let subscriberLoopRunning = false;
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
      sock.on('error', () => { sock.destroy(); resolve(false); });
      sock.on('timeout', () => { sock.destroy(); resolve(false); });
    });
  } catch {
    return false;
  }
}

function getEmitClient(): any {
  if (redisEmit) return redisEmit;
  if (!redisReachable) return null;
  try {
    const Redis = require('ioredis');
    redisEmit = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 200, 2000)),
    });
    redisEmit.on('error', () => {});
    redisEmit.connect().catch(() => { redisEmit = null; });
    return redisEmit;
  } catch {
    return null;
  }
}

function parseStreamEntry(entry: string[]): PlatformEvent | null {
  const obj: Record<string, string> = {};
  for (let i = 0; i < entry.length; i += 2) {
    obj[entry[i]] = entry[i + 1];
  }
  try {
    return {
      id: obj.id ?? '',
      type: obj.type ?? '',
      source_app: (obj.source_app as SourceApp) ?? 'system',
      org_id: obj.org_id ?? '',
      user_id: obj.user_id ?? '',
      payload: typeof obj.payload === 'string' ? (JSON.parse(obj.payload) as Record<string, unknown>) : {},
      timestamp: obj.timestamp ?? new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function ensureConsumerGroup(client: any): Promise<boolean> {
  try {
    await client.xgroup('CREATE', STREAM_KEY, GROUP_NAME, '0', 'MKSTREAM').catch((err: Error) => {
      if (!err.message?.includes('BUSYGROUP')) throw err;
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Publish a platform event. No-op if Redis is unavailable.
 */
export async function emit(event: Omit<PlatformEvent, 'id' | 'timestamp'>): Promise<boolean> {
  if (!redisChecked) await checkRedisReachable();
  const client = getEmitClient();
  if (!client) return false;
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  const payloadStr = JSON.stringify(event.payload ?? {});
  try {
    await client.xadd(
      STREAM_KEY, '*',
      'id', id,
      'type', event.type,
      'source_app', event.source_app,
      'org_id', event.org_id,
      'user_id', event.user_id,
      'payload', payloadStr,
      'timestamp', timestamp
    );
    return true;
  } catch {
    return false;
  }
}

/**
 * Subscribe to events of a given type (or pattern). Handler is invoked for each matching event.
 */
export async function subscribe(
  eventType: string,
  handler: (event: PlatformEvent) => Promise<void>
): Promise<void> {
  handlers.push({ eventType, handler });

  if (subscriberLoopRunning) return;
  subscriberLoopRunning = true;

  const reachable = await checkRedisReachable();
  if (!reachable) {
    subscriberLoopRunning = false;
    return;
  }

  try {
    const Redis = require('ioredis');
    redisSub = new Redis(REDIS_URL, {
      maxRetriesPerRequest: 1,
      lazyConnect: true,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => (times > 3 ? null : Math.min(times * 200, 2000)),
    });
    redisSub.on('error', () => {});
    await redisSub.connect();
  } catch {
    subscriberLoopRunning = false;
    return;
  }

  const ok = await ensureConsumerGroup(redisSub!);
  if (!ok) {
    subscriberLoopRunning = false;
    return;
  }

  const consumerName = `${CONSUMER_PREFIX}${process.pid}_${randomUUID().slice(0, 8)}`;
  const blockMs = 5000;

  async function readLoop() {
    const client = redisSub!;
    while (subscriberLoopRunning && client.status === 'ready') {
      try {
        const result = await client.call(
          'XREADGROUP', 'GROUP', GROUP_NAME, consumerName,
          'BLOCK', blockMs,
          'STREAMS', STREAM_KEY, '>'
        ) as [string, [string, [string, string[]][]][]][] | null;
        if (!result || !Array.isArray(result)) continue;
        for (const [, entries] of result) {
          if (!Array.isArray(entries)) continue;
          for (const [messageId, entry] of entries) {
            const event = parseStreamEntry(entry);
            if (!event) continue;
            const matching = handlers.filter(
              (h) => event.type === h.eventType || (h.eventType.endsWith('*') && event.type.startsWith(h.eventType.slice(0, -1)))
            );
            for (const { handler: fn } of matching) {
              try { await fn(event); } catch {}
            }
            await client.xack(STREAM_KEY, GROUP_NAME, messageId);
          }
        }
      } catch {
        if (subscriberLoopRunning) await new Promise((r) => setTimeout(r, 1000));
      }
    }
  }

  readLoop().catch(() => {});
}

export const EventTypes = {
  ORBIT_WORKFLOW_COMPLETED: 'orbit.workflow.completed',
  ORBIT_INDEX_FINISHED: 'orbit.index.finished',
  AGENT_RUN_COMPLETED: 'agent.run.completed',
  CONNECTOR_STATUS_CHANGED: 'connector.status.changed',
  SENSE_REPORT_READY: 'sense.report.ready',
  PULSE_HEALTH_CHANGED: 'pulse.health.changed',
} as const;

export function isEventBusAvailable(): boolean {
  return getEmitClient() !== null;
}
