/**
 * Phase 4.2 — Distributed Rate Limiting.
 * Redis-backed rate limiting with per-user, per-tenant, and per-endpoint limits.
 */

import { Context, Next } from 'hono';
import {
  checkRateLimit,
  checkTenantRateLimit,
  checkUserRateLimit,
} from '../services/cache';

/** Rate limit configuration. */
export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
  keyGenerator?: (c: Context) => string;
  skipFailedRequests?: boolean;
  message?: string;
}

/** Default rate limit configurations by tier. */
export const RATE_LIMIT_TIERS = {
  global: { maxRequests: 1000, windowMs: 60000 },
  authenticated: { maxRequests: 500, windowMs: 60000 },
  search: { maxRequests: 100, windowMs: 60000 },
  chat: { maxRequests: 60, windowMs: 60000 },
  agent: { maxRequests: 30, windowMs: 60000 },
  workflow: { maxRequests: 20, windowMs: 60000 },
  expensive: { maxRequests: 10, windowMs: 60000 },
} as const;

/** Distributed rate limit middleware. */
export function distributedRateLimit(config: RateLimitConfig) {
  return async (c: Context, next: Next) => {
    const identifier = config.keyGenerator
      ? config.keyGenerator(c)
      : c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || 'unknown';

    const result = await checkRateLimit(
      identifier,
      config.maxRequests,
      config.windowMs
    );

    c.header('X-RateLimit-Limit', config.maxRequests.toString());
    c.header('X-RateLimit-Remaining', result.remaining.toString());
    c.header('X-RateLimit-Reset', Math.ceil(result.resetAt / 1000).toString());

    if (!result.allowed) {
      return c.json(
        {
          error: config.message || 'Too many requests',
          retryAfter: Math.ceil((result.resetAt - Date.now()) / 1000),
        },
        429
      );
    }

    await next();
  };
}

/** Per-user rate limit middleware. */
export function userRateLimit(config: Partial<RateLimitConfig> = {}) {
  const maxRequests = config.maxRequests ?? RATE_LIMIT_TIERS.authenticated.maxRequests;
  const windowMs = config.windowMs ?? RATE_LIMIT_TIERS.authenticated.windowMs;

  return async (c: Context, next: Next) => {
    const user = c.get('user') as { id?: string } | undefined;
    if (!user?.id) {
      return await next();
    }

    const endpoint = c.req.path.split('/').slice(0, 4).join('/');
    const result = await checkUserRateLimit(user.id, endpoint, maxRequests, windowMs);

    c.header('X-RateLimit-Limit', maxRequests.toString());
    c.header('X-RateLimit-Remaining', result.remaining.toString());

    if (!result.allowed) {
      return c.json(
        {
          error: config.message || 'User rate limit exceeded',
          remaining: result.remaining,
        },
        429
      );
    }

    await next();
  };
}

/** Per-tenant rate limit middleware. */
export function tenantRateLimit(config: Partial<RateLimitConfig> = {}) {
  const maxRequests = config.maxRequests ?? RATE_LIMIT_TIERS.global.maxRequests;
  const windowMs = config.windowMs ?? RATE_LIMIT_TIERS.global.windowMs;

  return async (c: Context, next: Next) => {
    const user = c.get('user') as { orgId?: string } | undefined;
    const tenantId = user?.orgId || c.req.header('X-Org-Id');
    if (!tenantId) {
      return await next();
    }

    const endpoint = c.req.path.split('/').slice(0, 4).join('/');
    const result = await checkTenantRateLimit(tenantId, endpoint, maxRequests, windowMs);

    c.header('X-RateLimit-Limit', maxRequests.toString());
    c.header('X-RateLimit-Remaining', result.remaining.toString());

    if (!result.allowed) {
      return c.json(
        {
          error: config.message || 'Organization rate limit exceeded',
          remaining: result.remaining,
        },
        429
      );
    }

    await next();
  };
}

/** Endpoint-specific rate limit middleware. */
export function endpointRateLimit(
  tier: keyof typeof RATE_LIMIT_TIERS,
  overrides?: Partial<RateLimitConfig>
) {
  const tierConfig = RATE_LIMIT_TIERS[tier];
  const maxRequests = overrides?.maxRequests ?? tierConfig.maxRequests;
  const windowMs = overrides?.windowMs ?? tierConfig.windowMs;

  return async (c: Context, next: Next) => {
    const user = c.get('user') as { id?: string; orgId?: string } | undefined;
    const ip = c.req.header('x-forwarded-for') || 'unknown';

    const identifier = user?.id
      ? `user:${user.id}:${tier}`
      : user?.orgId
      ? `org:${user.orgId}:${tier}`
      : `ip:${ip}:${tier}`;

    const result = await checkRateLimit(identifier, maxRequests, windowMs);

    c.header('X-RateLimit-Limit', maxRequests.toString());
    c.header('X-RateLimit-Remaining', result.remaining.toString());
    c.header('X-RateLimit-Reset', Math.ceil(result.resetAt / 1000).toString());

    if (!result.allowed) {
      return c.json(
        {
          error: overrides?.message || `Rate limit exceeded for ${tier} operations`,
          retryAfter: Math.ceil((result.resetAt - Date.now()) / 1000),
        },
        429
      );
    }

    await next();
  };
}

/** Combined rate limit: checks multiple limits. */
export function combinedRateLimit(
  limits: Array<{
    type: 'global' | 'user' | 'tenant' | 'endpoint';
    tier?: keyof typeof RATE_LIMIT_TIERS;
    config?: Partial<RateLimitConfig>;
  }>
) {
  return async (c: Context, next: Next) => {
    for (const limit of limits) {
      let middleware;

      switch (limit.type) {
        case 'global':
          middleware = distributedRateLimit({
            maxRequests: limit.config?.maxRequests ?? RATE_LIMIT_TIERS.global.maxRequests,
            windowMs: limit.config?.windowMs ?? RATE_LIMIT_TIERS.global.windowMs,
          });
          break;
        case 'user':
          middleware = userRateLimit(limit.config);
          break;
        case 'tenant':
          middleware = tenantRateLimit(limit.config);
          break;
        case 'endpoint':
          middleware = endpointRateLimit(limit.tier || 'authenticated', limit.config);
          break;
      }

      let blocked = false;
      await middleware(c, async () => {
        blocked = false;
      });

      if (c.res.status === 429) {
        return;
      }
    }

    await next();
  };
}

/** Adaptive rate limit: adjusts based on server load. */
export function adaptiveRateLimit(
  baseConfig: RateLimitConfig,
  loadThresholds: { high: number; critical: number } = { high: 0.7, critical: 0.9 }
) {
  let currentLoad = 0;

  setInterval(() => {
    const usage = process.memoryUsage();
    const heapUsed = usage.heapUsed / usage.heapTotal;
    currentLoad = heapUsed;
  }, 5000);

  return async (c: Context, next: Next) => {
    let effectiveMax = baseConfig.maxRequests;

    if (currentLoad > loadThresholds.critical) {
      effectiveMax = Math.floor(baseConfig.maxRequests * 0.25);
    } else if (currentLoad > loadThresholds.high) {
      effectiveMax = Math.floor(baseConfig.maxRequests * 0.5);
    }

    const identifier =
      baseConfig.keyGenerator?.(c) ||
      c.req.header('x-forwarded-for') ||
      'unknown';

    const result = await checkRateLimit(identifier, effectiveMax, baseConfig.windowMs);

    c.header('X-RateLimit-Limit', effectiveMax.toString());
    c.header('X-RateLimit-Remaining', result.remaining.toString());
    c.header('X-Server-Load', currentLoad.toFixed(2));

    if (!result.allowed) {
      return c.json(
        {
          error: 'Server is under heavy load. Please try again later.',
          retryAfter: Math.ceil((result.resetAt - Date.now()) / 1000),
        },
        429
      );
    }

    await next();
  };
}
