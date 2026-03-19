/**
 * Phase 4.5 — Analytics API Routes.
 * Endpoints for search, agent, token, and knowledge gap analytics.
 */

import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import {
  getSearchAnalytics,
  getAgentAnalytics,
  getTokenCostAnalytics,
  getKnowledgeGaps,
  getActivitySummary,
  getTrendingQueries,
  getOrgCostSummary,
  getOrgCostComparison,
  getUsageTrends,
  type TimeRange,
} from '../services/analytics';

import {
  recordActivity,
  recordClickSignal,
  getPersonalizationSignals,
  calculatePersonalizationBoosts,
  deleteUserActivity,
  cleanupOldActivity,
  type ActivityType,
  type ResourceType,
} from '../services/activity';

const analytics = new Hono();

/** GET /v1/analytics/search — Search analytics. */
analytics.get('/analytics/search', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const range = (c.req.query('range') || '30d') as TimeRange;
  const orgId = c.req.query('orgId') || user.orgId;

  const data = await getSearchAnalytics(orgId, range);

  return c.json({
    range,
    orgId,
    ...data,
  });
});

/** GET /v1/analytics/agents — Agent analytics. */
analytics.get('/analytics/agents', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const range = (c.req.query('range') || '30d') as TimeRange;
  const orgId = c.req.query('orgId') || user.orgId;

  const data = await getAgentAnalytics(orgId, range);

  return c.json({
    range,
    orgId,
    ...data,
  });
});

/** GET /v1/analytics/tokens — Token cost analytics. */
analytics.get('/analytics/tokens', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const range = (c.req.query('range') || '30d') as TimeRange;
  const orgId = c.req.query('orgId') || user.orgId;

  const data = await getTokenCostAnalytics(orgId, range);

  return c.json({
    range,
    orgId,
    ...data,
  });
});

/** GET /v1/analytics/knowledge-gaps — Knowledge gap analysis. */
analytics.get('/analytics/knowledge-gaps', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const range = (c.req.query('range') || '30d') as TimeRange;
  const limit = parseInt(c.req.query('limit') || '20');
  const orgId = c.req.query('orgId') || user.orgId;

  const gaps = await getKnowledgeGaps(orgId, range, limit);

  return c.json({
    range,
    orgId,
    gaps,
    count: gaps.length,
  });
});

/** GET /v1/analytics/activity — Activity summary. */
analytics.get('/analytics/activity', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const range = (c.req.query('range') || '7d') as TimeRange;
  const orgId = c.req.query('orgId') || user.orgId;

  const summary = await getActivitySummary(orgId, range);

  return c.json(summary);
});

/** GET /v1/analytics/trending — Trending queries. */
analytics.get('/analytics/trending', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const limit = parseInt(c.req.query('limit') || '10');
  const orgId = c.req.query('orgId') || user.orgId;

  const trending = await getTrendingQueries(orgId, limit);

  return c.json({
    trending,
    count: trending.length,
  });
});

/** GET /v1/analytics/dashboard — Combined dashboard data. */
analytics.get('/analytics/dashboard', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const range = (c.req.query('range') || '30d') as TimeRange;
  const orgId = c.req.query('orgId') || user.orgId;

  const [activity, search, agents, tokens, gaps, trending] = await Promise.all([
    getActivitySummary(orgId, range),
    getSearchAnalytics(orgId, range),
    getAgentAnalytics(orgId, range),
    getTokenCostAnalytics(orgId, range),
    getKnowledgeGaps(orgId, range, 10),
    getTrendingQueries(orgId, 5),
  ]);

  return c.json({
    range,
    orgId,
    activity,
    search: {
      total: search.totalSearches,
      uniqueUsers: search.uniqueUsers,
      avgResults: search.avgResultCount,
      zeroResultRate: search.zeroResultRate,
    },
    agents: {
      total: agents.totalRuns,
      uniqueAgents: agents.uniqueAgents,
      successRate: agents.successRate,
      avgDuration: agents.avgDurationMs,
    },
    tokens: {
      total: tokens.totalTokens,
      cost: tokens.totalCost,
      input: tokens.inputTokens,
      output: tokens.outputTokens,
    },
    knowledgeGaps: gaps.slice(0, 5),
    trending,
  });
});

/** GET /v1/analytics/export — Export analytics data. */
analytics.get('/analytics/export', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const type = c.req.query('type') || 'search';
  const range = (c.req.query('range') || '30d') as TimeRange;
  const format = c.req.query('format') || 'json';
  const orgId = c.req.query('orgId') || user.orgId;

  let data: unknown;

  switch (type) {
    case 'search':
      data = await getSearchAnalytics(orgId, range);
      break;
    case 'agents':
      data = await getAgentAnalytics(orgId, range);
      break;
    case 'tokens':
      data = await getTokenCostAnalytics(orgId, range);
      break;
    case 'gaps':
      data = await getKnowledgeGaps(orgId, range);
      break;
    default:
      return c.json({ error: 'Invalid type' }, 400);
  }

  if (format === 'csv') {
    const rows: string[] = [];
    if (Array.isArray(data)) {
      if (data.length > 0) {
        rows.push(Object.keys(data[0]).join(','));
        for (const row of data) {
          rows.push(Object.values(row as Record<string, unknown>).map((v) => `"${v}"`).join(','));
        }
      }
    }
    c.header('Content-Type', 'text/csv');
    c.header('Content-Disposition', `attachment; filename="${type}-${range}.csv"`);
    return c.body(rows.join('\n'));
  }

  return c.json({
    type,
    range,
    orgId,
    exportedAt: new Date().toISOString(),
    data,
  });
});

// ─── Org Cost Tracking (Phase D.2) ───

/** GET /v1/analytics/costs/org — Cost summary for an organization. */
analytics.get('/analytics/costs/org', authMiddleware, requirePermission('analytics:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const orgId = c.req.query('orgId') || user.orgId;
  const range = (c.req.query('range') || '30d') as TimeRange;

  if (!orgId) {
    return c.json({ error: 'orgId required' }, 400);
  }

  const summary = await getOrgCostSummary(orgId, range);
  return c.json(summary);
});

/** GET /v1/analytics/costs/comparison — Cost comparison across orgs (admin). */
analytics.get('/analytics/costs/comparison', authMiddleware, requirePermission('admin:read'), async (c) => {
  const range = (c.req.query('range') || '30d') as TimeRange;
  const limit = parseInt(c.req.query('limit') || '20');

  const comparison = await getOrgCostComparison(range, limit);
  return c.json({ organizations: comparison, count: comparison.length });
});

/** GET /v1/analytics/costs/trends — Week-over-week usage trends. */
analytics.get('/analytics/costs/trends', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const orgId = c.req.query('orgId') || user.orgId;

  const trends = await getUsageTrends(orgId || undefined);
  return c.json(trends);
});

// ─── Personalization Activity Tracking (Phase B.2) ───

/** POST /v1/analytics/activity/record — Record user activity for personalization. */
analytics.post('/analytics/activity/record', authMiddleware, async (c) => {
  try {
    const user = c.get('user') as { id: string; orgId?: string };
    const body = await c.req.json().catch(() => ({}));

    const {
      activityType,
      resourceType,
      resourceId,
      resourceTitle,
      sourceType,
      collectionName,
      metadata,
    } = body;

    if (!activityType || !resourceType || !resourceId) {
      return c.json({ error: 'activityType, resourceType, and resourceId are required' }, 400);
    }

    await recordActivity(user.id, {
      activityType: activityType as ActivityType,
      resourceType: resourceType as ResourceType,
      resourceId,
      resourceTitle,
      sourceType,
      collectionName,
      orgId: user.orgId,
      metadata,
    });

    return c.json({ success: true });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to record activity' }, 500);
  }
});

/** POST /v1/analytics/activity/click — Record search click-through for personalization. */
analytics.post('/analytics/activity/click', authMiddleware, async (c) => {
  try {
    const user = c.get('user') as { id: string };
    const body = await c.req.json().catch(() => ({}));

    const { query, clickedId, clickedRank, sourceType } = body;

    if (!query || !clickedId) {
      return c.json({ error: 'query and clickedId are required' }, 400);
    }

    await recordClickSignal(
      user.id,
      query,
      clickedId,
      clickedRank ?? 0,
      sourceType
    );

    return c.json({ success: true });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to record click' }, 500);
  }
});

/** GET /v1/analytics/personalization/signals — Get personalization signals for current user. */
analytics.get('/analytics/personalization/signals', authMiddleware, async (c) => {
  try {
    const user = c.get('user') as { id: string };
    const queryText = c.req.query('query');

    const signals = await getPersonalizationSignals(user.id, queryText);
    const boosts = calculatePersonalizationBoosts(signals);

    return c.json({
      signals,
      boosts,
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to get signals' }, 500);
  }
});

/** DELETE /v1/analytics/personalization/clear — Clear user's personalization data (GDPR). */
analytics.delete('/analytics/personalization/clear', authMiddleware, async (c) => {
  try {
    const user = c.get('user') as { id: string };

    await deleteUserActivity(user.id);

    return c.json({ success: true, message: 'Activity data cleared' });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to clear data' }, 500);
  }
});

/** POST /v1/analytics/personalization/cleanup — Admin: Clean up old activity data. */
analytics.post('/analytics/personalization/cleanup', authMiddleware, requirePermission('admin:write'), async (c) => {
  try {
    const body = await c.req.json().catch(() => ({}));
    const daysOld = body.daysOld ?? 90;

    const deleted = await cleanupOldActivity(daysOld);

    return c.json({ success: true, deleted });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to cleanup' }, 500);
  }
});

export default analytics;
