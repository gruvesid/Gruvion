/**
 * Phase 4.5 — Rate limiting per API key (Redis sliding window). Falls back to no-op if Redis unavailable.
 */
import type { Context, Next } from 'hono';
import { redis } from '../services/redis';

const WINDOW_SEC = 60; // 1-minute window

export async function rateLimitByApiKey(c: Context, next: Next) {
  const apiKey = c.get('apiKey');
  const limit = apiKey.rateLimit > 0 ? apiKey.rateLimit : 1000;
  const key = `ratelimit:apikey:${apiKey.keyId}`;

  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, WINDOW_SEC);
    }
    const resetAt = Math.floor(Date.now() / 1000) + WINDOW_SEC;
    c.header('X-RateLimit-Limit', String(limit));
    c.header('X-RateLimit-Remaining', String(Math.max(0, limit - count)));
    c.header('X-RateLimit-Reset', String(resetAt));

    if (count > limit) {
      return c.json(
        { error: 'rate_limit_exceeded', retry_after_seconds: WINDOW_SEC },
        429
      );
    }
  } catch {
    // Redis unavailable: skip rate limiting
  }
  await next();
}
