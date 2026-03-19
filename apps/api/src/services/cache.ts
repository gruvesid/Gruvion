/**
 * Phase 4.2 — Multi-Tenant Caching Layer.
 * Redis-backed caching with TTL, namespaces, and tenant isolation.
 */

import { redis } from './redis';

/** Default TTL in seconds (5 minutes). */
const DEFAULT_TTL = 300;

/** Cache key prefixes for different data types. */
export const CacheNamespace = {
  SEARCH: 'search',
  EMBEDDING: 'embedding',
  USER: 'user',
  ORG: 'org',
  AGENT: 'agent',
  WORKFLOW: 'workflow',
  DOCUMENT: 'document',
  PERMISSION: 'permission',
  MODEL: 'model',
  RATE_LIMIT: 'rate',
  PULSE: 'pulse',
} as const;

type CacheNamespaceType = (typeof CacheNamespace)[keyof typeof CacheNamespace];

/** Build a cache key with namespace and optional tenant. */
export function buildCacheKey(
  namespace: CacheNamespaceType,
  key: string,
  tenantId?: string
): string {
  const parts = ['gruveon', namespace];
  if (tenantId) parts.push(tenantId);
  parts.push(key);
  return parts.join(':');
}

/** Set a value in cache with TTL. */
export async function cacheSet<T>(
  namespace: CacheNamespaceType,
  key: string,
  value: T,
  options?: { ttl?: number; tenantId?: string }
): Promise<void> {
  const cacheKey = buildCacheKey(namespace, key, options?.tenantId);
  const ttl = options?.ttl ?? DEFAULT_TTL;
  
  try {
    await redis.setex(cacheKey, ttl, JSON.stringify(value));
  } catch (e) {
    console.warn('[cache] Set failed:', (e as Error).message);
  }
}

/** Get a value from cache. */
export async function cacheGet<T>(
  namespace: CacheNamespaceType,
  key: string,
  tenantId?: string
): Promise<T | null> {
  const cacheKey = buildCacheKey(namespace, key, tenantId);
  
  try {
    const value = await redis.get(cacheKey);
    if (value) {
      return JSON.parse(value) as T;
    }
  } catch (e) {
    console.warn('[cache] Get failed:', (e as Error).message);
  }
  
  return null;
}

/** Delete a value from cache. */
export async function cacheDelete(
  namespace: CacheNamespaceType,
  key: string,
  tenantId?: string
): Promise<boolean> {
  const cacheKey = buildCacheKey(namespace, key, tenantId);
  
  try {
    const deleted = await redis.del(cacheKey);
    return deleted > 0;
  } catch (e) {
    console.warn('[cache] Delete failed:', (e as Error).message);
    return false;
  }
}

/** Delete all keys matching a pattern. */
export async function cacheDeletePattern(
  namespace: CacheNamespaceType,
  pattern: string,
  tenantId?: string
): Promise<number> {
  const cachePattern = buildCacheKey(namespace, pattern, tenantId);
  
  try {
    const keys = await redis.keys(cachePattern);
    if (keys.length > 0) {
      return await redis.del(...keys);
    }
  } catch (e) {
    console.warn('[cache] Delete pattern failed:', (e as Error).message);
  }
  
  return 0;
}

/** Invalidate all cache for a tenant. */
export async function invalidateTenantCache(tenantId: string): Promise<number> {
  let total = 0;
  
  for (const namespace of Object.values(CacheNamespace)) {
    const pattern = buildCacheKey(namespace, '*', tenantId);
    try {
      const keys = await redis.keys(pattern);
      if (keys.length > 0) {
        total += await redis.del(...keys);
      }
    } catch (e) {
      console.warn('[cache] Tenant invalidation failed:', (e as Error).message);
    }
  }
  
  return total;
}

/** Cache-through pattern: get from cache or compute and cache. */
export async function cacheThrough<T>(
  namespace: CacheNamespaceType,
  key: string,
  compute: () => Promise<T>,
  options?: { ttl?: number; tenantId?: string; forceRefresh?: boolean }
): Promise<T> {
  if (!options?.forceRefresh) {
    const cached = await cacheGet<T>(namespace, key, options?.tenantId);
    if (cached !== null) {
      return cached;
    }
  }
  
  const value = await compute();
  await cacheSet(namespace, key, value, options);
  return value;
}

/** Get cache statistics. */
export async function getCacheStats(): Promise<{
  connected: boolean;
  keyCount: number;
  memoryUsed: string;
  uptime: number;
}> {
  try {
    const info = await redis.info();
    const keyCount = parseInt(info.match(/db0:keys=(\d+)/)?.[1] || '0');
    const memoryUsed = info.match(/used_memory_human:(\S+)/)?.[1] || '0B';
    const uptime = parseInt(info.match(/uptime_in_seconds:(\d+)/)?.[1] || '0');
    
    return {
      connected: true,
      keyCount,
      memoryUsed,
      uptime,
    };
  } catch {
    return {
      connected: false,
      keyCount: 0,
      memoryUsed: '0B',
      uptime: 0,
    };
  }
}

/** Check if Redis is connected. */
export async function isCacheConnected(): Promise<boolean> {
  try {
    await redis.ping();
    return true;
  } catch {
    return false;
  }
}

/** Hash-based cache key for complex objects (queries, embeddings). */
export function hashKey(data: unknown): string {
  const str = JSON.stringify(data);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(36);
}

/** Cache search results. */
export async function cacheSearchResult(
  query: string,
  filters: Record<string, unknown>,
  results: unknown[],
  tenantId: string,
  ttl: number = 60
): Promise<void> {
  const key = hashKey({ query, filters });
  await cacheSet(CacheNamespace.SEARCH, key, results, { ttl, tenantId });
}

/** Get cached search results. */
export async function getCachedSearchResult(
  query: string,
  filters: Record<string, unknown>,
  tenantId: string
): Promise<unknown[] | null> {
  const key = hashKey({ query, filters });
  return cacheGet<unknown[]>(CacheNamespace.SEARCH, key, tenantId);
}

/** Cache embedding vector. */
export async function cacheEmbedding(
  text: string,
  model: string,
  vector: number[],
  ttl: number = 3600
): Promise<void> {
  const key = hashKey({ text, model });
  await cacheSet(CacheNamespace.EMBEDDING, key, vector, { ttl });
}

/** Get cached embedding. */
export async function getCachedEmbedding(
  text: string,
  model: string
): Promise<number[] | null> {
  const key = hashKey({ text, model });
  return cacheGet<number[]>(CacheNamespace.EMBEDDING, key);
}

/** Distributed lock using Redis. */
export async function acquireLock(
  lockName: string,
  ttlMs: number = 30000
): Promise<string | null> {
  const lockKey = `lock:${lockName}`;
  const lockValue = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  
  try {
    const result = await redis.set(lockKey, lockValue, 'PX', ttlMs, 'NX');
    return result === 'OK' ? lockValue : null;
  } catch {
    return null;
  }
}

/** Release a distributed lock. */
export async function releaseLock(lockName: string, lockValue: string): Promise<boolean> {
  const lockKey = `lock:${lockName}`;
  
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  
  try {
    const result = await redis.eval(script, 1, lockKey, lockValue);
    return result === 1;
  } catch {
    return false;
  }
}

/** Rate limit check using Redis (sliding window). */
export async function checkRateLimit(
  identifier: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const key = buildCacheKey(CacheNamespace.RATE_LIMIT, identifier);
  const now = Date.now();
  const windowStart = now - windowMs;
  
  try {
    const multi = redis.multi();
    multi.zremrangebyscore(key, 0, windowStart);
    multi.zadd(key, now, `${now}-${Math.random()}`);
    multi.zcard(key);
    multi.pexpire(key, windowMs);
    
    const results = await multi.exec();
    const count = (results?.[2]?.[1] as number) || 0;
    
    return {
      allowed: count <= maxRequests,
      remaining: Math.max(0, maxRequests - count),
      resetAt: now + windowMs,
    };
  } catch {
    return { allowed: true, remaining: maxRequests, resetAt: now + windowMs };
  }
}

/** Per-tenant rate limit. */
export async function checkTenantRateLimit(
  tenantId: string,
  endpoint: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number }> {
  const identifier = `tenant:${tenantId}:${endpoint}`;
  const result = await checkRateLimit(identifier, maxRequests, windowMs);
  return { allowed: result.allowed, remaining: result.remaining };
}

/** Per-user rate limit. */
export async function checkUserRateLimit(
  userId: string,
  endpoint: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number }> {
  const identifier = `user:${userId}:${endpoint}`;
  const result = await checkRateLimit(identifier, maxRequests, windowMs);
  return { allowed: result.allowed, remaining: result.remaining };
}
