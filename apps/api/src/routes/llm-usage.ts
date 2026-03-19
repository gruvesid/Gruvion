import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import { getOrgById } from '../services/org';

const llmUsage = new Hono();

// Account-level usage: all LLM calls for the current user
llmUsage.get('/api/llm-usage', authMiddleware, async (c) => {
  const user = c.get('user');
  const limit = Math.min(parseInt(c.req.query('limit') || '50'), 200);
  const offset = parseInt(c.req.query('offset') || '0');
  const callType = c.req.query('callType');

  let sql = `SELECT l.*, o.org_name FROM llm_usage_logs l
    LEFT JOIN salesforce_orgs o ON l.org_id = o.id
    WHERE l.user_id = $1`;
  const params: unknown[] = [user.id];
  let paramIdx = 2;

  if (callType) {
    sql += ` AND l.call_type = $${paramIdx++}`;
    params.push(callType);
  }

  sql += ` ORDER BY l.created_at DESC LIMIT $${paramIdx++} OFFSET $${paramIdx}`;
  params.push(limit, offset);

  const result = await query(sql, params);

  // Aggregates
  const statsResult = await query(
    `SELECT
      COUNT(*) as total_calls,
      COALESCE(SUM(input_tokens), 0) as total_input_tokens,
      COALESCE(SUM(output_tokens), 0) as total_output_tokens,
      COALESCE(SUM(total_tokens), 0) as total_tokens,
      COALESCE(SUM(cost_usd), 0) as total_cost
    FROM llm_usage_logs WHERE user_id = $1`,
    [user.id]
  );

  return c.json({
    logs: result.rows.map(parseLogRow),
    stats: parseStatsRow(statsResult.rows[0]),
  });
});

// Org-level usage: all LLM calls for a specific org connection
llmUsage.get('/api/orgs/:orgId/llm-usage', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const limit = Math.min(parseInt(c.req.query('limit') || '50'), 200);
  const offset = parseInt(c.req.query('offset') || '0');
  const callType = c.req.query('callType');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  let sql = 'SELECT * FROM llm_usage_logs WHERE user_id = $1 AND org_id = $2';
  const params: unknown[] = [user.id, orgId];
  let paramIdx = 3;

  if (callType) {
    sql += ` AND call_type = $${paramIdx++}`;
    params.push(callType);
  }

  sql += ` ORDER BY created_at DESC LIMIT $${paramIdx++} OFFSET $${paramIdx}`;
  params.push(limit, offset);

  const result = await query(sql, params);

  // Aggregates for this org
  const statsResult = await query(
    `SELECT
      COUNT(*) as total_calls,
      COALESCE(SUM(input_tokens), 0) as total_input_tokens,
      COALESCE(SUM(output_tokens), 0) as total_output_tokens,
      COALESCE(SUM(total_tokens), 0) as total_tokens,
      COALESCE(SUM(cost_usd), 0) as total_cost
    FROM llm_usage_logs WHERE user_id = $1 AND org_id = $2`,
    [user.id, orgId]
  );

  return c.json({
    logs: result.rows.map(parseLogRow),
    stats: parseStatsRow(statsResult.rows[0]),
    orgName: (org as any).org_name || orgId,
  });
});

function parseLogRow(r: any) {
  return {
    id: r.id,
    userId: r.user_id,
    orgId: r.org_id,
    orgName: r.org_name || null,
    callType: r.call_type,
    provider: r.provider,
    model: r.model,
    inputTokens: r.input_tokens || 0,
    outputTokens: r.output_tokens || 0,
    totalTokens: r.total_tokens || 0,
    costUsd: r.cost_usd || 0,
    durationMs: r.duration_ms,
    status: r.status,
    errorMessage: r.error_message,
    metadata: r.metadata ? (typeof r.metadata === 'string' ? JSON.parse(r.metadata) : r.metadata) : null,
    createdAt: r.created_at,
  };
}

function parseStatsRow(r: any) {
  return {
    totalCalls: parseInt(r?.total_calls || '0'),
    totalInputTokens: parseInt(r?.total_input_tokens || '0'),
    totalOutputTokens: parseInt(r?.total_output_tokens || '0'),
    totalTokens: parseInt(r?.total_tokens || '0'),
    totalCost: parseFloat(r?.total_cost || '0'),
  };
}

export default llmUsage;
