/**
 * Phase 4.5 — Analytics Dashboard.
 * Search analytics, agent analytics, token cost tracking, and knowledge gaps.
 */

import { query, getDb } from './database';

/** Time range for analytics queries. */
export type TimeRange = '24h' | '7d' | '30d' | '90d' | 'all';

/** Convert time range to SQL date filter. */
function getDateFilter(range: TimeRange): string {
  switch (range) {
    case '24h':
      return "datetime('now', '-1 day')";
    case '7d':
      return "datetime('now', '-7 days')";
    case '30d':
      return "datetime('now', '-30 days')";
    case '90d':
      return "datetime('now', '-90 days')";
    case 'all':
      return "datetime('1970-01-01')";
    default:
      return "datetime('now', '-30 days')";
  }
}

/** Search analytics summary. */
export interface SearchAnalytics {
  totalSearches: number;
  uniqueUsers: number;
  avgResultCount: number;
  zeroResultSearches: number;
  zeroResultRate: number;
  popularQueries: Array<{ query: string; count: number }>;
  zeroResultQueries: Array<{ query: string; count: number }>;
  searchesByDay: Array<{ date: string; count: number }>;
}

/** Get search analytics. */
export async function getSearchAnalytics(
  orgId?: string,
  range: TimeRange = '30d'
): Promise<SearchAnalytics> {
  const dateFilter = getDateFilter(range);
  const orgFilter = orgId ? `AND (user_id IN (SELECT user_id FROM org_members WHERE org_id = '${orgId}'))` : '';

  const db = getDb();

  let totalSearches = 0;
  let uniqueUsers = 0;
  let avgResultCount = 0;
  let zeroResultSearches = 0;
  const popularQueries: Array<{ query: string; count: number }> = [];
  const zeroResultQueries: Array<{ query: string; count: number }> = [];
  const searchesByDay: Array<{ date: string; count: number }> = [];

  try {
    const totals = db.prepare(`
      SELECT COUNT(*) as total, 
             COUNT(DISTINCT user_id) as unique_users,
             AVG(result_count) as avg_results,
             SUM(CASE WHEN result_count = 0 THEN 1 ELSE 0 END) as zero_results
      FROM orbit_search_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
    `).get() as any;

    totalSearches = totals?.total || 0;
    uniqueUsers = totals?.unique_users || 0;
    avgResultCount = Math.round((totals?.avg_results || 0) * 10) / 10;
    zeroResultSearches = totals?.zero_results || 0;

    const popular = db.prepare(`
      SELECT query, COUNT(*) as count 
      FROM orbit_search_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY LOWER(query) 
      ORDER BY count DESC 
      LIMIT 10
    `).all() as any[];
    popularQueries.push(...popular.map((r: any) => ({ query: r.query, count: r.count })));

    const zeroResults = db.prepare(`
      SELECT query, COUNT(*) as count 
      FROM orbit_search_logs 
      WHERE result_count = 0 AND created_at >= ${dateFilter} ${orgFilter}
      GROUP BY LOWER(query) 
      ORDER BY count DESC 
      LIMIT 10
    `).all() as any[];
    zeroResultQueries.push(...zeroResults.map((r: any) => ({ query: r.query, count: r.count })));

    const byDay = db.prepare(`
      SELECT date(created_at) as date, COUNT(*) as count 
      FROM orbit_search_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY date(created_at) 
      ORDER BY date DESC 
      LIMIT 30
    `).all() as any[];
    searchesByDay.push(...byDay.map((r: any) => ({ date: r.date, count: r.count })));

  } catch (e) {
    console.warn('[analytics] Search analytics error:', (e as Error).message);
  }

  return {
    totalSearches,
    uniqueUsers,
    avgResultCount,
    zeroResultSearches,
    zeroResultRate: totalSearches > 0 ? Math.round((zeroResultSearches / totalSearches) * 100) : 0,
    popularQueries,
    zeroResultQueries,
    searchesByDay: searchesByDay.reverse(),
  };
}

/** Agent analytics summary. */
export interface AgentAnalytics {
  totalRuns: number;
  uniqueAgents: number;
  uniqueUsers: number;
  successRate: number;
  avgDurationMs: number;
  runsByStatus: Record<string, number>;
  topAgents: Array<{ agentId: string; agentName: string; runs: number; successRate: number }>;
  runsByDay: Array<{ date: string; count: number; successCount: number }>;
}

/** Get agent analytics. */
export async function getAgentAnalytics(
  orgId?: string,
  range: TimeRange = '30d'
): Promise<AgentAnalytics> {
  const dateFilter = getDateFilter(range);
  const orgFilter = orgId ? `AND org_id = '${orgId}'` : '';

  const db = getDb();

  let totalRuns = 0;
  let uniqueAgents = 0;
  let uniqueUsers = 0;
  let successCount = 0;
  let avgDurationMs = 0;
  const runsByStatus: Record<string, number> = {};
  const topAgents: AgentAnalytics['topAgents'] = [];
  const runsByDay: AgentAnalytics['runsByDay'] = [];

  try {
    const totals = db.prepare(`
      SELECT COUNT(*) as total,
             COUNT(DISTINCT agent_id) as unique_agents,
             COUNT(DISTINCT user_id) as unique_users,
             SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as success_count,
             AVG(CASE WHEN completed_at IS NOT NULL THEN 
               (julianday(completed_at) - julianday(started_at)) * 86400000 
             END) as avg_duration
      FROM orbit_agent_runs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
    `).get() as any;

    totalRuns = totals?.total || 0;
    uniqueAgents = totals?.unique_agents || 0;
    uniqueUsers = totals?.unique_users || 0;
    successCount = totals?.success_count || 0;
    avgDurationMs = Math.round(totals?.avg_duration || 0);

    const byStatus = db.prepare(`
      SELECT status, COUNT(*) as count 
      FROM orbit_agent_runs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY status
    `).all() as any[];
    for (const row of byStatus) {
      runsByStatus[row.status || 'unknown'] = row.count;
    }

    const agents = db.prepare(`
      SELECT r.agent_id, a.name as agent_name, 
             COUNT(*) as runs,
             SUM(CASE WHEN r.status = 'completed' THEN 1 ELSE 0 END) as success_count
      FROM orbit_agent_runs r
      LEFT JOIN orbit_agents a ON a.id = r.agent_id
      WHERE r.created_at >= ${dateFilter} ${orgFilter.replace('org_id', 'r.org_id')}
      GROUP BY r.agent_id
      ORDER BY runs DESC
      LIMIT 10
    `).all() as any[];
    topAgents.push(...agents.map((r: any) => ({
      agentId: r.agent_id,
      agentName: r.agent_name || 'Unknown',
      runs: r.runs,
      successRate: r.runs > 0 ? Math.round((r.success_count / r.runs) * 100) : 0,
    })));

    const byDay = db.prepare(`
      SELECT date(created_at) as date, 
             COUNT(*) as count,
             SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as success_count
      FROM orbit_agent_runs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY date(created_at) 
      ORDER BY date DESC 
      LIMIT 30
    `).all() as any[];
    runsByDay.push(...byDay.map((r: any) => ({
      date: r.date,
      count: r.count,
      successCount: r.success_count,
    })));

  } catch (e) {
    console.warn('[analytics] Agent analytics error:', (e as Error).message);
  }

  return {
    totalRuns,
    uniqueAgents,
    uniqueUsers,
    successRate: totalRuns > 0 ? Math.round((successCount / totalRuns) * 100) : 0,
    avgDurationMs,
    runsByStatus,
    topAgents,
    runsByDay: runsByDay.reverse(),
  };
}

/** Token cost analytics. */
export interface TokenCostAnalytics {
  totalTokens: number;
  totalCost: number;
  inputTokens: number;
  outputTokens: number;
  byModel: Array<{ model: string; tokens: number; cost: number; calls: number }>;
  byFeature: Array<{ feature: string; tokens: number; cost: number }>;
  byDay: Array<{ date: string; tokens: number; cost: number }>;
}

/** Get token cost analytics. */
export async function getTokenCostAnalytics(
  orgId?: string,
  range: TimeRange = '30d'
): Promise<TokenCostAnalytics> {
  const dateFilter = getDateFilter(range);
  const orgFilter = orgId ? `AND org_id = '${orgId}'` : '';

  const db = getDb();

  let totalTokens = 0;
  let totalCost = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const byModel: TokenCostAnalytics['byModel'] = [];
  const byFeature: TokenCostAnalytics['byFeature'] = [];
  const byDay: TokenCostAnalytics['byDay'] = [];

  try {
    const totals = db.prepare(`
      SELECT SUM(total_tokens) as total_tokens,
             SUM(estimated_cost) as total_cost,
             SUM(prompt_tokens) as input_tokens,
             SUM(completion_tokens) as output_tokens
      FROM llm_usage_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
    `).get() as any;

    totalTokens = totals?.total_tokens || 0;
    totalCost = Math.round((totals?.total_cost || 0) * 100) / 100;
    inputTokens = totals?.input_tokens || 0;
    outputTokens = totals?.output_tokens || 0;

    const models = db.prepare(`
      SELECT model, 
             SUM(total_tokens) as tokens, 
             SUM(estimated_cost) as cost,
             COUNT(*) as calls
      FROM llm_usage_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY model
      ORDER BY tokens DESC
      LIMIT 10
    `).all() as any[];
    byModel.push(...models.map((r: any) => ({
      model: r.model || 'unknown',
      tokens: r.tokens || 0,
      cost: Math.round((r.cost || 0) * 100) / 100,
      calls: r.calls || 0,
    })));

    const features = db.prepare(`
      SELECT call_type as feature, 
             SUM(total_tokens) as tokens, 
             SUM(estimated_cost) as cost
      FROM llm_usage_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY call_type
      ORDER BY tokens DESC
    `).all() as any[];
    byFeature.push(...features.map((r: any) => ({
      feature: r.feature || 'unknown',
      tokens: r.tokens || 0,
      cost: Math.round((r.cost || 0) * 100) / 100,
    })));

    const daily = db.prepare(`
      SELECT date(created_at) as date, 
             SUM(total_tokens) as tokens, 
             SUM(estimated_cost) as cost
      FROM llm_usage_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY date(created_at) 
      ORDER BY date DESC 
      LIMIT 30
    `).all() as any[];
    byDay.push(...daily.map((r: any) => ({
      date: r.date,
      tokens: r.tokens || 0,
      cost: Math.round((r.cost || 0) * 100) / 100,
    })));

  } catch (e) {
    console.warn('[analytics] Token cost analytics error:', (e as Error).message);
  }

  return {
    totalTokens,
    totalCost,
    inputTokens,
    outputTokens,
    byModel,
    byFeature,
    byDay: byDay.reverse(),
  };
}

/** Knowledge gaps (queries without good answers). */
export interface KnowledgeGap {
  query: string;
  searchCount: number;
  avgResults: number;
  lastSearched: string;
}

/** Get knowledge gaps (low result queries). */
export async function getKnowledgeGaps(
  orgId?: string,
  range: TimeRange = '30d',
  limit: number = 20
): Promise<KnowledgeGap[]> {
  const dateFilter = getDateFilter(range);
  const orgFilter = orgId ? `AND (user_id IN (SELECT user_id FROM org_members WHERE org_id = '${orgId}'))` : '';

  const db = getDb();
  const gaps: KnowledgeGap[] = [];

  try {
    const results = db.prepare(`
      SELECT LOWER(query) as query, 
             COUNT(*) as search_count, 
             AVG(result_count) as avg_results,
             MAX(created_at) as last_searched
      FROM orbit_search_logs 
      WHERE created_at >= ${dateFilter} ${orgFilter}
      GROUP BY LOWER(query)
      HAVING AVG(result_count) < 3 AND COUNT(*) >= 2
      ORDER BY search_count DESC
      LIMIT ?
    `).all(limit) as any[];

    gaps.push(...results.map((r: any) => ({
      query: r.query,
      searchCount: r.search_count,
      avgResults: Math.round((r.avg_results || 0) * 10) / 10,
      lastSearched: r.last_searched,
    })));

  } catch (e) {
    console.warn('[analytics] Knowledge gaps error:', (e as Error).message);
  }

  return gaps;
}

/** Activity summary for dashboard. */
export interface ActivitySummary {
  period: string;
  searches: number;
  agentRuns: number;
  chats: number;
  tokensUsed: number;
  activeUsers: number;
}

/** Get activity summary. */
export async function getActivitySummary(
  orgId?: string,
  range: TimeRange = '7d'
): Promise<ActivitySummary> {
  const dateFilter = getDateFilter(range);
  const orgFilter = orgId ? `org_id = '${orgId}'` : '1=1';

  const db = getDb();

  let searches = 0;
  let agentRuns = 0;
  let chats = 0;
  let tokensUsed = 0;
  let activeUsers = 0;

  try {
    const searchResult = db.prepare(`
      SELECT COUNT(*) as count FROM orbit_search_logs WHERE created_at >= ${dateFilter}
    `).get() as any;
    searches = searchResult?.count || 0;

    const agentResult = db.prepare(`
      SELECT COUNT(*) as count FROM orbit_agent_runs WHERE created_at >= ${dateFilter} AND ${orgFilter}
    `).get() as any;
    agentRuns = agentResult?.count || 0;

    const chatResult = db.prepare(`
      SELECT COUNT(*) as count FROM chat_messages WHERE created_at >= ${dateFilter}
    `).get() as any;
    chats = chatResult?.count || 0;

    const tokenResult = db.prepare(`
      SELECT SUM(total_tokens) as total FROM llm_usage_logs WHERE created_at >= ${dateFilter} AND ${orgFilter}
    `).get() as any;
    tokensUsed = tokenResult?.total || 0;

    const userResult = db.prepare(`
      SELECT COUNT(DISTINCT user_id) as count FROM audit_log WHERE created_at >= ${dateFilter}
    `).get() as any;
    activeUsers = userResult?.count || 0;

  } catch (e) {
    console.warn('[analytics] Activity summary error:', (e as Error).message);
  }

  return {
    period: range,
    searches,
    agentRuns,
    chats,
    tokensUsed,
    activeUsers,
  };
}

/** Trending queries (recent popular queries). */
export async function getTrendingQueries(
  orgId?: string,
  limit: number = 10
): Promise<Array<{ query: string; count: number; trend: 'up' | 'down' | 'stable' }>> {
  const db = getDb();
  const trending: Array<{ query: string; count: number; trend: 'up' | 'down' | 'stable' }> = [];

  try {
    const recent = db.prepare(`
      SELECT LOWER(query) as query, COUNT(*) as count
      FROM orbit_search_logs 
      WHERE created_at >= datetime('now', '-7 days')
      GROUP BY LOWER(query)
      ORDER BY count DESC
      LIMIT ?
    `).all(limit) as any[];

    const previous = db.prepare(`
      SELECT LOWER(query) as query, COUNT(*) as count
      FROM orbit_search_logs 
      WHERE created_at >= datetime('now', '-14 days') 
        AND created_at < datetime('now', '-7 days')
      GROUP BY LOWER(query)
    `).all() as any[];

    const previousMap = new Map(previous.map((r: any) => [r.query, r.count]));

    for (const r of recent) {
      const prevCount = previousMap.get(r.query) || 0;
      let trend: 'up' | 'down' | 'stable' = 'stable';
      if (r.count > prevCount * 1.2) trend = 'up';
      else if (r.count < prevCount * 0.8) trend = 'down';

      trending.push({ query: r.query, count: r.count, trend });
    }

  } catch (e) {
    console.warn('[analytics] Trending queries error:', (e as Error).message);
  }

  return trending;
}

// ─── Phase D.2: Org-Level Cost Tracking ───

/** Cost summary per organization. */
export interface OrgCostSummary {
  orgId: string;
  orgName: string;
  totalCost: number;
  totalTokens: number;
  totalCalls: number;
  costByFeature: Array<{ feature: string; cost: number; tokens: number }>;
  costByDay: Array<{ date: string; cost: number }>;
  budgetLimit?: number;
  budgetUsedPercent?: number;
}

/** Get cost summary for an organization. */
export async function getOrgCostSummary(
  orgId: string,
  range: TimeRange = '30d'
): Promise<OrgCostSummary> {
  const dateFilter = getDateFilter(range);
  const db = getDb();

  let orgName = '';
  let totalCost = 0;
  let totalTokens = 0;
  let totalCalls = 0;
  const costByFeature: Array<{ feature: string; cost: number; tokens: number }> = [];
  const costByDay: Array<{ date: string; cost: number }> = [];

  try {
    // Get org name
    const org = db.prepare('SELECT name FROM organizations WHERE id = ?').get(orgId) as any;
    orgName = org?.name || orgId;

    // Get totals
    const totals = db.prepare(`
      SELECT SUM(total_tokens) as tokens,
             SUM(cost_usd) as cost,
             COUNT(*) as calls
      FROM llm_usage_logs 
      WHERE org_id = ? AND created_at >= ${dateFilter}
    `).get(orgId) as any;

    totalTokens = totals?.tokens || 0;
    totalCost = Math.round((totals?.cost || 0) * 100) / 100;
    totalCalls = totals?.calls || 0;

    // By feature
    const features = db.prepare(`
      SELECT call_type as feature, 
             SUM(total_tokens) as tokens, 
             SUM(cost_usd) as cost
      FROM llm_usage_logs 
      WHERE org_id = ? AND created_at >= ${dateFilter}
      GROUP BY call_type
      ORDER BY cost DESC
    `).all(orgId) as any[];

    costByFeature.push(...features.map((r: any) => ({
      feature: r.feature || 'unknown',
      cost: Math.round((r.cost || 0) * 100) / 100,
      tokens: r.tokens || 0,
    })));

    // By day
    const daily = db.prepare(`
      SELECT date(created_at) as date, 
             SUM(cost_usd) as cost
      FROM llm_usage_logs 
      WHERE org_id = ? AND created_at >= ${dateFilter}
      GROUP BY date(created_at) 
      ORDER BY date
    `).all(orgId) as any[];

    costByDay.push(...daily.map((r: any) => ({
      date: r.date,
      cost: Math.round((r.cost || 0) * 100) / 100,
    })));

  } catch (e) {
    console.warn('[analytics] Org cost summary error:', (e as Error).message);
  }

  return {
    orgId,
    orgName,
    totalCost,
    totalTokens,
    totalCalls,
    costByFeature,
    costByDay,
  };
}

/** Cost comparison across all organizations. */
export async function getOrgCostComparison(
  range: TimeRange = '30d',
  limit: number = 20
): Promise<Array<{
  orgId: string;
  orgName: string;
  totalCost: number;
  totalTokens: number;
  percentOfTotal: number;
}>> {
  const dateFilter = getDateFilter(range);
  const db = getDb();
  const results: Array<{
    orgId: string;
    orgName: string;
    totalCost: number;
    totalTokens: number;
    percentOfTotal: number;
  }> = [];

  try {
    const data = db.prepare(`
      SELECT l.org_id, o.name as org_name,
             SUM(l.total_tokens) as tokens,
             SUM(l.cost_usd) as cost
      FROM llm_usage_logs l
      LEFT JOIN organizations o ON o.id = l.org_id
      WHERE l.created_at >= ${dateFilter} AND l.org_id IS NOT NULL
      GROUP BY l.org_id
      ORDER BY cost DESC
      LIMIT ?
    `).all(limit) as any[];

    const totalCost = data.reduce((sum, r: any) => sum + (r.cost || 0), 0);

    for (const r of data) {
      results.push({
        orgId: r.org_id,
        orgName: r.org_name || r.org_id,
        totalCost: Math.round((r.cost || 0) * 100) / 100,
        totalTokens: r.tokens || 0,
        percentOfTotal: totalCost > 0 ? Math.round((r.cost / totalCost) * 100) : 0,
      });
    }

  } catch (e) {
    console.warn('[analytics] Org cost comparison error:', (e as Error).message);
  }

  return results;
}

/** Usage trends (week over week comparison). */
export interface UsageTrends {
  thisWeek: { tokens: number; cost: number; calls: number };
  lastWeek: { tokens: number; cost: number; calls: number };
  change: {
    tokensPercent: number;
    costPercent: number;
    callsPercent: number;
  };
  trend: 'increasing' | 'decreasing' | 'stable';
}

export async function getUsageTrends(orgId?: string): Promise<UsageTrends> {
  const db = getDb();
  const orgFilter = orgId ? `AND org_id = '${orgId}'` : '';

  try {
    const thisWeek = db.prepare(`
      SELECT SUM(total_tokens) as tokens, SUM(cost_usd) as cost, COUNT(*) as calls
      FROM llm_usage_logs 
      WHERE created_at >= datetime('now', '-7 days') ${orgFilter}
    `).get() as any;

    const lastWeek = db.prepare(`
      SELECT SUM(total_tokens) as tokens, SUM(cost_usd) as cost, COUNT(*) as calls
      FROM llm_usage_logs 
      WHERE created_at >= datetime('now', '-14 days') 
        AND created_at < datetime('now', '-7 days') ${orgFilter}
    `).get() as any;

    const tw = {
      tokens: thisWeek?.tokens || 0,
      cost: Math.round((thisWeek?.cost || 0) * 100) / 100,
      calls: thisWeek?.calls || 0,
    };

    const lw = {
      tokens: lastWeek?.tokens || 0,
      cost: Math.round((lastWeek?.cost || 0) * 100) / 100,
      calls: lastWeek?.calls || 0,
    };

    const calcChange = (current: number, previous: number) => {
      if (previous === 0) return current > 0 ? 100 : 0;
      return Math.round(((current - previous) / previous) * 100);
    };

    const tokensChange = calcChange(tw.tokens, lw.tokens);
    const costChange = calcChange(tw.cost, lw.cost);
    const callsChange = calcChange(tw.calls, lw.calls);

    let trend: 'increasing' | 'decreasing' | 'stable' = 'stable';
    if (costChange > 20) trend = 'increasing';
    else if (costChange < -20) trend = 'decreasing';

    return {
      thisWeek: tw,
      lastWeek: lw,
      change: {
        tokensPercent: tokensChange,
        costPercent: costChange,
        callsPercent: callsChange,
      },
      trend,
    };

  } catch (e) {
    console.warn('[analytics] Usage trends error:', (e as Error).message);
    return {
      thisWeek: { tokens: 0, cost: 0, calls: 0 },
      lastWeek: { tokens: 0, cost: 0, calls: 0 },
      change: { tokensPercent: 0, costPercent: 0, callsPercent: 0 },
      trend: 'stable',
    };
  }
}
