/**
 * Phase 4.2 — Cache Middleware.
 * HTTP response caching with tenant awareness.
 */

import { Context, Next } from 'hono';
import {
  cacheGet,
  cacheSet,
  CacheNamespace,
  hashKey,
} from '../services/cache';

interface CacheOptions {
  ttl?: number;
  keyGenerator?: (c: Context) => string;
  varyByUser?: boolean;
  varyByOrg?: boolean;
  namespace?: (typeof CacheNamespace)[keyof typeof CacheNamespace];
}

/** Response cache middleware. */
export function responseCache(options: CacheOptions = {}) {
  const ttl = options.ttl ?? 60;
  const namespace = options.namespace ?? CacheNamespace.SEARCH;

  return async (c: Context, next: Next) => {
    if (c.req.method !== 'GET') {
      return await next();
    }

    const user = c.get('user') as { id?: string; orgId?: string } | undefined;
    const tenantId = user?.orgId;

    let cacheKey: string;
    if (options.keyGenerator) {
      cacheKey = options.keyGenerator(c);
    } else {
      const parts: string[] = [c.req.path];
      const query = c.req.query();
      if (Object.keys(query).length > 0) {
        parts.push(hashKey(query));
      }
      if (options.varyByUser && user?.id) {
        parts.push(`u:${user.id}`);
      }
      if (options.varyByOrg && tenantId) {
        parts.push(`o:${tenantId}`);
      }
      cacheKey = parts.join(':');
    }

    const cached = await cacheGet<{
      status: number;
      body: unknown;
      headers: Record<string, string>;
    }>(namespace, cacheKey, tenantId);

    if (cached) {
      c.header('X-Cache', 'HIT');
      for (const [key, value] of Object.entries(cached.headers || {})) {
        c.header(key, value);
      }
      return c.json(cached.body, cached.status as 200);
    }

    c.header('X-Cache', 'MISS');
    await next();

    if (c.res.status >= 200 && c.res.status < 300) {
      try {
        const clonedRes = c.res.clone();
        const body = await clonedRes.json();
        await cacheSet(
          namespace,
          cacheKey,
          {
            status: c.res.status,
            body,
            headers: {
              'Content-Type': 'application/json',
            },
          },
          { ttl, tenantId }
        );
      } catch {
        // Response not JSON or already consumed
      }
    }
  };
}

/** Cache invalidation middleware (for POST/PUT/DELETE). */
export function cacheInvalidate(
  patterns: string[],
  options?: { namespace?: (typeof CacheNamespace)[keyof typeof CacheNamespace] }
) {
  const namespace = options?.namespace ?? CacheNamespace.SEARCH;

  return async (c: Context, next: Next) => {
    await next();

    if (c.res.status >= 200 && c.res.status < 300) {
      const user = c.get('user') as { orgId?: string } | undefined;
      const tenantId = user?.orgId;

      for (const pattern of patterns) {
        const cacheKey = pattern
          .replace(':id', c.req.param('id') || '*')
          .replace(':userId', c.req.param('userId') || '*');

        const { cacheDeletePattern } = await import('../services/cache');
        await cacheDeletePattern(namespace, cacheKey, tenantId);
      }
    }
  };
}

/** Conditional cache based on query parameter. */
export function conditionalCache(options: CacheOptions = {}) {
  return async (c: Context, next: Next) => {
    const noCache = c.req.query('noCache') === 'true';
    const refresh = c.req.query('refresh') === 'true';

    if (noCache) {
      c.header('X-Cache', 'BYPASS');
      return await next();
    }

    if (refresh) {
      c.header('X-Cache', 'REFRESH');
      const user = c.get('user') as { orgId?: string } | undefined;
      const tenantId = user?.orgId;
      const cacheKey = options.keyGenerator?.(c) || c.req.path;
      const { cacheDelete } = await import('../services/cache');
      await cacheDelete(options.namespace ?? CacheNamespace.SEARCH, cacheKey, tenantId);
    }

    return responseCache(options)(c, next);
  };
}
