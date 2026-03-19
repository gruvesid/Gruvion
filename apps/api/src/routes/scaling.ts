/**
 * Phase 4.2 — Scaling Management Routes.
 * Cache stats, tenant usage, and system health endpoints.
 */

import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import {
  getCacheStats,
  isCacheConnected,
  invalidateTenantCache,
  CacheNamespace,
  cacheDeletePattern,
} from '../services/cache';
import {
  getTenantContext,
  getTenantUsage,
  getTenantQuota,
  checkTenantQuota,
  getUserTenants,
} from '../services/tenant';

const scaling = new Hono();

/** GET /v1/scaling/cache/stats — Get cache statistics. */
scaling.get('/scaling/cache/stats', authMiddleware, requirePermission('metrics:read'), async (c) => {
  const stats = await getCacheStats();
  const connected = await isCacheConnected();

  return c.json({
    redis: {
      connected,
      ...stats,
    },
    namespaces: Object.values(CacheNamespace),
  });
});

/** POST /v1/scaling/cache/invalidate — Invalidate cache. */
scaling.post('/scaling/cache/invalidate', authMiddleware, requirePermission('metrics:read'), async (c) => {
  const { namespace, pattern, tenantId } = await c.req.json<{
    namespace?: string;
    pattern?: string;
    tenantId?: string;
  }>();

  const user = c.get('user') as { orgId?: string };
  const effectiveTenantId = tenantId || user.orgId;

  if (!effectiveTenantId) {
    return c.json({ error: 'tenantId is required' }, 400);
  }

  let deleted = 0;

  if (namespace && pattern) {
    const ns = namespace as (typeof CacheNamespace)[keyof typeof CacheNamespace];
    deleted = await cacheDeletePattern(ns, pattern, effectiveTenantId);
  } else {
    deleted = await invalidateTenantCache(effectiveTenantId);
  }

  return c.json({ invalidated: true, keysDeleted: deleted });
});

/** GET /v1/scaling/tenant/usage — Get tenant usage statistics. */
scaling.get('/scaling/tenant/usage', authMiddleware, async (c) => {
  const tenant = getTenantContext(c);
  const since = c.req.query('since');

  if (!tenant.tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  const usage = await getTenantUsage(tenant.tenantId, since || undefined);

  return c.json(usage);
});

/** GET /v1/scaling/tenant/quota — Get tenant quota information. */
scaling.get('/scaling/tenant/quota', authMiddleware, async (c) => {
  const tenant = getTenantContext(c);
  const plan = c.req.query('plan') || 'free';

  const quota = getTenantQuota(plan);

  return c.json({
    tenantId: tenant.tenantId,
    plan,
    quota,
  });
});

/** GET /v1/scaling/tenant/quota/check — Check if tenant is within quota. */
scaling.get('/scaling/tenant/quota/check', authMiddleware, async (c) => {
  const tenant = getTenantContext(c);
  const resource = c.req.query('resource') as string;
  const current = parseInt(c.req.query('current') || '0');
  const plan = c.req.query('plan') || 'free';

  if (!tenant.tenantId) {
    return c.json({ error: 'No tenant context' }, 400);
  }

  if (!resource) {
    return c.json({ error: 'resource parameter is required' }, 400);
  }

  const result = await checkTenantQuota(
    tenant.tenantId,
    resource as any,
    current,
    plan
  );

  return c.json({
    tenantId: tenant.tenantId,
    resource,
    ...result,
  });
});

/** GET /v1/scaling/tenants — Get all tenants user has access to. */
scaling.get('/scaling/tenants', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const tenants = await getUserTenants(user.id);

  return c.json({ tenants });
});

/** GET /v1/scaling/health — System health check. */
scaling.get('/scaling/health', async (c) => {
  const cacheConnected = await isCacheConnected();
  const cacheStats = await getCacheStats();

  const memoryUsage = process.memoryUsage();
  const heapUsedMB = Math.round(memoryUsage.heapUsed / 1024 / 1024);
  const heapTotalMB = Math.round(memoryUsage.heapTotal / 1024 / 1024);
  const heapPercent = Math.round((memoryUsage.heapUsed / memoryUsage.heapTotal) * 100);

  const uptimeSeconds = Math.round(process.uptime());
  const uptimeHours = Math.round(uptimeSeconds / 3600 * 10) / 10;

  return c.json({
    status: cacheConnected ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    services: {
      api: { status: 'up' },
      cache: {
        status: cacheConnected ? 'up' : 'down',
        keyCount: cacheStats.keyCount,
        memoryUsed: cacheStats.memoryUsed,
      },
    },
    process: {
      memory: {
        heapUsedMB,
        heapTotalMB,
        heapPercent,
      },
      uptime: {
        seconds: uptimeSeconds,
        hours: uptimeHours,
      },
    },
  });
});

/** GET /v1/scaling/rate-limits — Get rate limit tiers. */
scaling.get('/scaling/rate-limits', authMiddleware, async (c) => {
  const { RATE_LIMIT_TIERS } = await import('../middleware/distributed-rate-limit');

  return c.json({
    tiers: RATE_LIMIT_TIERS,
    description: {
      global: 'Default limit for all requests',
      authenticated: 'Limit for authenticated users',
      search: 'Limit for search operations',
      chat: 'Limit for chat/ask operations',
      agent: 'Limit for agent runs',
      workflow: 'Limit for workflow executions',
      expensive: 'Limit for expensive operations',
    },
  });
});

/** GET /v1/scaling/metrics — Get scaling metrics. */
scaling.get('/scaling/metrics', authMiddleware, requirePermission('metrics:read'), async (c) => {
  const cacheStats = await getCacheStats();
  const memoryUsage = process.memoryUsage();

  return c.json({
    cache: {
      connected: cacheStats.connected,
      keyCount: cacheStats.keyCount,
      memoryUsed: cacheStats.memoryUsed,
      uptime: cacheStats.uptime,
    },
    process: {
      memoryUsage: {
        heapUsed: memoryUsage.heapUsed,
        heapTotal: memoryUsage.heapTotal,
        external: memoryUsage.external,
        rss: memoryUsage.rss,
      },
      uptime: process.uptime(),
      pid: process.pid,
      nodeVersion: process.version,
    },
    timestamp: new Date().toISOString(),
  });
});

export default scaling;
