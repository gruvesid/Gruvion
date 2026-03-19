import { Context, Next } from 'hono';

const requestCounts = new Map<string, { count: number; resetAt: number }>();
const orbitExpensiveCounts = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests = 100, windowMs = 60000) {
  return async (c: Context, next: Next) => {
    const ip = c.req.header('x-forwarded-for') || 'unknown';
    const now = Date.now();

    const entry = requestCounts.get(ip);

    if (!entry || now > entry.resetAt) {
      requestCounts.set(ip, { count: 1, resetAt: now + windowMs });
    } else {
      entry.count++;
      if (entry.count > maxRequests) {
        return c.json({ error: 'Too many requests' }, 429);
      }
    }

    await next();
  };
}

/** Stricter limit for expensive Orbit endpoints: search, ask, workflow run. 60/min per IP. */
export function orbitExpensiveRateLimit(maxRequests = 60, windowMs = 60000) {
  return async (c: Context, next: Next) => {
    const path = c.req.path;
    const method = c.req.method;
    if (method !== 'POST') return await next();
    const isExpensive =
      path === '/api/orbit/search' ||
      path === '/api/orbit/ask' ||
      /^\/api\/orbit\/workflows\/[^/]+\/run$/.test(path);
    if (!isExpensive) return await next();

    const ip = c.req.header('x-forwarded-for') || 'unknown';
    const key = `orbit:${ip}`;
    const now = Date.now();
    const entry = orbitExpensiveCounts.get(key);

    if (!entry || now > entry.resetAt) {
      orbitExpensiveCounts.set(key, { count: 1, resetAt: now + windowMs });
    } else {
      entry.count++;
      if (entry.count > maxRequests) {
        return c.json({ error: 'Too many requests. Please slow down.' }, 429);
      }
    }

    await next();
  };
}
