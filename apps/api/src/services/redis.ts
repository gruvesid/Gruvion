import 'dotenv/config';

let _redisClient: any = null;
let _redisAvailable = false;
let _connectionAttempted = false;

function createRedisClient() {
  if (_connectionAttempted) return _redisClient;
  _connectionAttempted = true;

  const url = process.env.REDIS_URL || 'redis://localhost:6379';

  try {
    const net = require('net');
    const parsed = new URL(url);
    const host = parsed.hostname || '127.0.0.1';
    const port = parseInt(parsed.port || '6379');

    const sock = net.createConnection({ host, port, timeout: 1500 });
    sock.on('connect', () => {
      sock.destroy();
      initIoredis(url);
    });
    sock.on('error', () => {
      sock.destroy();
      console.warn('Redis unavailable — running without cache (in-memory fallback)');
    });
    sock.on('timeout', () => {
      sock.destroy();
      console.warn('Redis unavailable — running without cache (in-memory fallback)');
    });
  } catch {
    console.warn('Redis unavailable — running without cache (in-memory fallback)');
  }

  return null;
}

function initIoredis(url: string) {
  try {
    const Redis = require('ioredis');
    _redisClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      retryStrategy(times: number) {
        if (times > 3) return null;
        return Math.min(times * 200, 2000);
      },
      enableOfflineQueue: false,
    });

    _redisClient.on('connect', () => {
      _redisAvailable = true;
      console.log('Redis connected');
    });

    _redisClient.on('error', () => {
      _redisAvailable = false;
    });

    _redisClient.on('close', () => {
      _redisAvailable = false;
    });
  } catch {
    _redisAvailable = false;
  }
}

createRedisClient();

const noopRedis: Record<string, any> = {
  get: async () => null,
  set: async () => 'OK',
  setex: async () => 'OK',
  del: async () => 0,
  keys: async () => [],
  incr: async () => 1,
  expire: async () => 1,
  ttl: async () => -2,
  ping: async () => { throw new Error('Redis not available'); },
  info: async () => { throw new Error('Redis not available'); },
  zadd: async () => 0,
  zcard: async () => 0,
  zremrangebyscore: async () => 0,
  pexpire: async () => 0,
  publish: async () => 0,
  subscribe: async () => {},
  xadd: async () => '0-0',
  xgroup: async () => 'OK',
  xreadgroup: async () => null,
  multi: () => ({
    zremrangebyscore: function() { return this; },
    zadd: function() { return this; },
    zcard: function() { return this; },
    pexpire: function() { return this; },
    incr: function() { return this; },
    expire: function() { return this; },
    exec: async () => [[null, 0], [null, 0], [null, 0], [null, 0]],
  }),
  eval: async () => 0,
  status: 'end',
};

function getRedis() {
  if (_redisClient && _redisAvailable) return _redisClient;
  return noopRedis;
}

const handler: ProxyHandler<any> = {
  get(_target, prop) {
    const client = getRedis();
    const value = client[prop];
    if (typeof value === 'function') {
      return value.bind(client);
    }
    return value;
  },
};

export const redis = new Proxy({}, handler) as any;

export function isRedisAvailable(): boolean {
  return _redisAvailable;
}
