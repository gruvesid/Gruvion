/**
 * Phase 4.3 — Metrics aggregation for observability dashboard.
 */
import { query } from './database';

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** LLM usage: tokens, cost, latency by app (call_type) and model. Optional org_id filter. */
export async function getLLMUsageMetrics(orgId?: string | null, days: number = 7) {
  const since = daysAgo(days);
  let sql = `SELECT call_type AS app, provider, model, 
       SUM(input_tokens) AS input_tokens, SUM(output_tokens) AS output_tokens, 
       SUM(total_tokens) AS total_tokens, SUM(cost_usd) AS cost_usd,
       AVG(duration_ms) AS avg_duration_ms, COUNT(*) AS calls
       FROM llm_usage_logs WHERE created_at >= ?`;
  const params: unknown[] = [since];
  if (orgId) {
    sql += ` AND org_id = ?`;
    params.push(orgId);
  }
  sql += ` GROUP BY call_type, provider, model ORDER BY cost_usd DESC`;
  const result = await query(sql, params);
  return (result.rows || []) as { app: string; provider: string; model: string; input_tokens: number; output_tokens: number; total_tokens: number; cost_usd: number; avg_duration_ms: number; calls: number }[];
}

/** Workflow runs: count by status, success rate, avg duration. */
export async function getWorkflowMetrics(_orgId?: string | null, days: number = 7) {
  const since = daysAgo(days);
  const rows = await query(
    `SELECT status, COUNT(*) AS cnt FROM orbit_workflow_runs WHERE started_at >= ? GROUP BY status`,
    [since]
  );
  const arr = (rows.rows || []) as { status: string; cnt: number }[];
  const total = arr.reduce((s, r) => s + r.cnt, 0);
  const completed = arr.filter((r) => r.status === 'completed').reduce((s, r) => s + r.cnt, 0);
  const failed = arr.filter((r) => r.status === 'failed').reduce((s, r) => s + r.cnt, 0);
  let avgDuration: number | null = null;
  try {
    const durRes = await query(
      `SELECT AVG((julianday(completed_at) - julianday(started_at)) * 86400000) AS avg_ms 
       FROM orbit_workflow_runs WHERE started_at >= ? AND completed_at IS NOT NULL`,
      [since]
    );
    const dr = (durRes.rows?.[0] || {}) as { avg_ms: number | null };
    avgDuration = dr.avg_ms ?? null;
  } catch { /* ignore */ }
  return { total, completed, failed, success_rate: total ? completed / total : 0, avg_duration_ms: avgDuration };
}

/** Agent runs: count, success rate, top agents. Optional org filter via orbit_agents.org_id. */
export async function getAgentMetrics(orgId?: string | null, days: number = 7) {
  const since = daysAgo(days);
  let sql = `SELECT r.agent_id, r.status, COUNT(*) AS cnt FROM orbit_agent_runs r`;
  const params: unknown[] = [since];
  if (orgId) {
    sql += ` INNER JOIN orbit_agents a ON a.id = r.agent_id AND a.org_id = ?`;
    params.unshift(orgId);
  }
  sql += ` WHERE r.started_at >= ? GROUP BY r.agent_id, r.status`;
  const result = await query(sql, params);
  const rows = (result.rows || []) as { agent_id: string; status: string; cnt: number }[];
  const byAgent = new Map<string, { total: number; completed: number; failed: number }>();
  for (const r of rows) {
    const cur = byAgent.get(r.agent_id) || { total: 0, completed: 0, failed: 0 };
    cur.total += r.cnt;
    if (r.status === 'completed') cur.completed += r.cnt;
    if (r.status === 'failed') cur.failed += r.cnt;
    byAgent.set(r.agent_id, cur);
  }
  const total = [...byAgent.values()].reduce((s, v) => s + v.total, 0);
  const completed = [...byAgent.values()].reduce((s, v) => s + v.completed, 0);
  const topAgents = [...byAgent.entries()]
    .map(([id, v]) => ({ agent_id: id, ...v }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);
  return { total, completed, success_rate: total ? completed / total : 0, top_agents: topAgents };
}

/** Connectors: count by status. */
export async function getConnectorMetrics(orgId?: string | null) {
  let sql = `SELECT status, COUNT(*) AS cnt FROM connectors WHERE 1=1`;
  const params: unknown[] = [];
  if (orgId) {
    sql += ` AND (org_id = ? OR org_id IS NULL)`;
    params.push(orgId);
  }
  sql += ` GROUP BY status`;
  const result = await query(sql, params);
  const rows = (result.rows || []) as { status: string; cnt: number }[];
  const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.cnt]));
  return { by_status: byStatus, total: rows.reduce((s, r) => s + r.cnt, 0) };
}

/** Indexing jobs: count by status. */
export async function getIndexingMetrics(_orgId?: string | null, days: number = 7) {
  const since = daysAgo(days);
  const result = await query(
    `SELECT status, COUNT(*) AS cnt FROM orbit_indexing_jobs WHERE created_at >= ? GROUP BY status`,
    [since]
  );
  const rows = (result.rows || []) as { status: string; cnt: number }[];
  const byStatus = Object.fromEntries(rows.map((r) => [r.status, r.cnt]));
  return { by_status: byStatus, total: rows.reduce((s, r) => s + r.cnt, 0) };
}
