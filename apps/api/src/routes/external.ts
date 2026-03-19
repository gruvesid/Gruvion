/**
 * Phase 4.5 — External API. API key auth, rate limited. For third-party integrations.
 */
import { Hono } from 'hono';
import { apiKeyAuth, requireScope } from '../middleware/api-key-auth';
import { rateLimitByApiKey } from '../middleware/api-key-rate-limit';
import { query } from '../services/database';
import { runOrbitAgent } from '../services/orbit-agent-run';
import { runWorkflowById } from './orbit';

const external = new Hono();

external.use('*', apiKeyAuth, rateLimitByApiKey);

/** List published agents for org (callable by external). */
external.get('/agents', requireScope('agents:read'), async (c) => {
  const orgId = c.get('orgId');
  const result = await query(
    `SELECT id, name, description, status, created_at
     FROM orbit_agents
     WHERE is_published = 1 AND org_id = ?
     AND (callable_by = 'all' OR callable_by LIKE '%external%')
     ORDER BY name`,
    [orgId]
  );
  const agents = (result.rows || []).map((r: any) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    status: r.status,
    created_at: r.created_at,
  }));
  return c.json({ agents, count: agents.length });
});

/** Run agent (sync). */
external.post('/agents/:id/run', requireScope('agents:run'), async (c) => {
  const agentId = c.req.param('id');
  const apiKey = c.get('apiKey');
  const orgId = apiKey.orgId;
  const userId = apiKey.createdBy;
  const body = await c.req.json().catch(() => ({}));
  const input = body.input ?? body.message ?? '';
  if (!input || typeof input !== 'string' || !input.trim()) {
    return c.json({ error: 'input or message required' }, 400);
  }

  const agentResult = await query(
    'SELECT * FROM orbit_agents WHERE id = ? AND org_id = ? AND is_published = 1',
    [agentId, orgId]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found or not published' }, 404);
  const agent = agentResult.rows[0] as Record<string, unknown>;
  const callableBy = (agent.callable_by as string) || '';
  if (callableBy !== 'all' && !callableBy.toLowerCase().includes('external')) {
    return c.json({ error: 'Agent is not callable via external API' }, 403);
  }

  const result = await runOrbitAgent(agent, userId, {
    message: input.trim(),
    history: Array.isArray(body.history) ? body.history : [],
    org_id: orgId,
  });

  if ('error' in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

/** Get agent run detail. */
external.get('/agents/:id/runs/:runId', requireScope('agents:read'), async (c) => {
  const agentId = c.req.param('id');
  const runId = c.req.param('runId');
  const orgId = c.get('orgId');

  const agentResult = await query(
    'SELECT id, org_id FROM orbit_agents WHERE id = ? AND org_id = ?',
    [agentId, orgId]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found' }, 404);

  const runResult = await query(
    'SELECT id, agent_id, input, output, status, error_message, started_at, completed_at FROM orbit_agent_runs WHERE id = ? AND agent_id = ?',
    [runId, agentId]
  );
  if (!runResult.rows.length) return c.json({ error: 'Run not found' }, 404);
  const run = runResult.rows[0] as Record<string, unknown>;
  return c.json({
    run_id: run.id,
    agent_id: run.agent_id,
    input: run.input,
    output: run.output,
    status: run.status,
    error_message: run.error_message,
    started_at: run.started_at,
    completed_at: run.completed_at,
  });
});

/** List workflows owned by API key creator. */
external.get('/workflows', requireScope('workflows:read'), async (c) => {
  const apiKey = c.get('apiKey');
  const userId = apiKey.createdBy;
  const result = await query(
    `SELECT id, name, description, trigger_type, status, created_at
     FROM orbit_workflows WHERE user_id = ? ORDER BY name`,
    [userId]
  );
  const workflows = (result.rows || []).map((r: any) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    trigger_type: r.trigger_type,
    status: r.status,
    created_at: r.created_at,
  }));
  return c.json({ workflows, count: workflows.length });
});

/** Trigger workflow. */
external.post('/workflows/:id/trigger', requireScope('workflows:run'), async (c) => {
  const workflowId = c.req.param('id');
  const apiKey = c.get('apiKey');
  const userId = apiKey.createdBy;
  const body = await c.req.json().catch(() => ({}));
  const input = (body.input ?? '').toString();

  const result = await runWorkflowById(workflowId, userId, input);
  if (!result.success) {
    return c.json({ error: result.error || 'Workflow run failed' }, 404);
  }
  return c.json({
    run_id: result.runId,
    workflow_id: workflowId,
    status: 'running',
    poll_url: `/v1/external/workflows/runs/${result.runId}`,
  });
});

/** Get workflow run status. */
external.get('/workflows/runs/:runId', requireScope('workflows:read'), async (c) => {
  const runId = c.req.param('runId');
  const apiKey = c.get('apiKey');
  const userId = apiKey.createdBy;

  const runResult = await query(
    `SELECT r.id, r.workflow_id, r.status, r.trigger_input, r.step_outputs, r.error_message, r.started_at, r.completed_at
     FROM orbit_workflow_runs r
     INNER JOIN orbit_workflows w ON w.id = r.workflow_id AND w.user_id = ?
     WHERE r.id = ?`,
    [userId, runId]
  );
  if (!runResult.rows.length) return c.json({ error: 'Run not found' }, 404);
  const run = runResult.rows[0] as Record<string, unknown>;
  let stepOutputs: unknown[] = [];
  try {
    stepOutputs = typeof run.step_outputs === 'string' ? JSON.parse(run.step_outputs as string) : run.step_outputs || [];
  } catch {}
  return c.json({
    run_id: run.id,
    workflow_id: run.workflow_id,
    status: run.status,
    trigger_input: run.trigger_input,
    step_outputs: stepOutputs,
    error_message: run.error_message,
    started_at: run.started_at,
    completed_at: run.completed_at,
  });
});

export default external;
