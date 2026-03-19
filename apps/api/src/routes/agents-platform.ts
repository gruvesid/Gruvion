/**
 * Phase 3.2 — Platform Agent Registry.
 * List published agents for org, run agents from any app, get run history.
 */
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { query } from '../services/database';
import { getOrgByIdForUser } from '../services/organization';
import { runOrbitAgent } from '../services/orbit-agent-run';

const agentsPlatform = new Hono();

/** Resolve org_id for request: X-Org-Id header or orgId query. User must be member. */
async function resolveOrgId(c: { req: { header: (n: string) => string | undefined; query: (n: string) => string | undefined } }, userId: string): Promise<string | null> {
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  if (!orgId || !String(orgId).trim()) return null;
  const org = await getOrgByIdForUser(String(orgId).trim(), userId);
  return org ? org.id : null;
}

/** Check if caller_app is allowed by callable_by (comma-separated or 'all'). */
function isCallableBy(callableBy: string | null | undefined, callerApp: string): boolean {
  if (!callableBy || !callerApp) return false;
  const v = callableBy.trim().toLowerCase();
  if (v === 'all') return true;
  const apps = v.split(',').map((s) => s.trim().toLowerCase());
  return apps.includes(callerApp.toLowerCase());
}

/** GET /v1/agents — List published agents for org (cross-app). */
agentsPlatform.get('/agents', authMiddleware, requirePermission('agents:read'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);
  if (!orgId) return c.json({ error: 'orgId or X-Org-Id required and must be an org you belong to' }, 400);

  const callerApp = (c.req.query('callable_by') || 'orbit').trim().toLowerCase();
  const result = await query(
    `SELECT id, name, description, instructions, status, org_id, callable_by, is_published, created_at, updated_at
     FROM orbit_agents
     WHERE is_published = 1 AND org_id = ?
     ORDER BY name`,
    [orgId]
  );
  const rows = (result.rows as { callable_by?: string | null }[]) || [];
  const agents = rows
    .filter((a) => isCallableBy(a.callable_by, callerApp))
    .map((a) => ({
      id: (a as { id: string }).id,
      name: (a as { name: string }).name,
      description: (a as { description?: string }).description,
      status: (a as { status?: string }).status,
      org_id: (a as { org_id?: string }).org_id,
      callable_by: (a as { callable_by?: string }).callable_by,
      created_at: (a as { created_at?: string }).created_at,
    }));
  return c.json({ agents });
});

/** POST /v1/agents/:id/run — Run agent from any app. */
agentsPlatform.post('/agents/:id/run', authMiddleware, requirePermission('agents:run'), async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const input = body.input ?? body.message;
  const history = body.history ?? [];
  const callerApp = (body.caller_app ?? c.req.header('X-Caller-App') ?? 'orbit').trim().toLowerCase();
  const orgId = body.org_id ?? c.req.header('X-Org-Id') ?? (await resolveOrgId(c, user.id));

  if (!input || typeof input !== 'string' || !input.trim()) {
    return c.json({ error: 'input or message is required' }, 400);
  }

  const agentResult = await query(
    'SELECT * FROM orbit_agents WHERE id = ? AND is_published = 1',
    [agentId]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found or not published' }, 404);
  const agent = agentResult.rows[0] as Record<string, unknown>;

  const agentOrgId = agent.org_id as string | null | undefined;
  if (agentOrgId) {
    const org = await getOrgByIdForUser(agentOrgId, user.id);
    if (!org) return c.json({ error: 'You do not have access to this agent\'s organization' }, 403);
  }

  if (!isCallableBy(agent.callable_by as string, callerApp)) {
    return c.json({ error: `Agent is not callable by app: ${callerApp}` }, 403);
  }

  const result = await runOrbitAgent(agent, user.id, {
    message: String(input).trim(),
    history: Array.isArray(history) ? history : [],
    org_id: orgId ?? undefined,
  });

  if ('error' in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

/** GET /v1/agents/:id/runs — Get execution history for an agent. */
agentsPlatform.get('/agents/:id/runs', authMiddleware, requirePermission('agents:read'), async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');

  const agentResult = await query(
    'SELECT id, user_id, org_id, is_published FROM orbit_agents WHERE id = ?',
    [agentId]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found' }, 404);
  const agent = agentResult.rows[0] as { user_id: string; org_id?: string | null };
  if (agent.user_id !== user.id && agent.org_id) {
    const org = await getOrgByIdForUser(agent.org_id, user.id);
    if (!org) return c.json({ error: 'You do not have access to this agent' }, 403);
  } else if (agent.user_id !== user.id) {
    return c.json({ error: 'You do not have access to this agent' }, 403);
  }

  const result = await query(
    'SELECT id, user_id, agent_id, input, output, status, error_message, started_at, completed_at, created_at FROM orbit_agent_runs WHERE agent_id = ? ORDER BY started_at DESC LIMIT 50',
    [agentId]
  );
  return c.json({
    runs: result.rows.map((r: unknown) => {
      const row = r as Record<string, unknown>;
      return {
        id: row.id,
        agent_id: row.agent_id,
        input: row.input,
        output: row.output,
        status: row.status,
        error_message: row.error_message,
        started_at: row.started_at,
        completed_at: row.completed_at,
      };
    }),
  });
});

/** GET /v1/agents/:id/runs/:runId — Get a single run detail. */
agentsPlatform.get('/agents/:id/runs/:runId', authMiddleware, requirePermission('agents:read'), async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const runId = c.req.param('runId');

  const agentResult = await query(
    'SELECT id, user_id, org_id FROM orbit_agents WHERE id = ?',
    [agentId]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found' }, 404);
  const agent = agentResult.rows[0] as { user_id: string; org_id?: string | null };
  if (agent.user_id !== user.id && agent.org_id) {
    const org = await getOrgByIdForUser(agent.org_id, user.id);
    if (!org) return c.json({ error: 'You do not have access to this agent' }, 403);
  } else if (agent.user_id !== user.id) {
    return c.json({ error: 'You do not have access to this agent' }, 403);
  }

  const runResult = await query(
    'SELECT * FROM orbit_agent_runs WHERE id = ? AND agent_id = ?',
    [runId, agentId]
  );
  if (!runResult.rows.length) return c.json({ error: 'Run not found' }, 404);
  const run = runResult.rows[0] as Record<string, unknown>;
  return c.json({
    id: run.id,
    agent_id: run.agent_id,
    input: run.input,
    output: run.output,
    steps: typeof run.steps === 'string' ? (() => { try { return JSON.parse(run.steps as string); } catch { return []; } })() : run.steps,
    sources_used: typeof run.sources_used === 'string' ? (() => { try { return JSON.parse(run.sources_used as string); } catch { return []; } })() : run.sources_used,
    status: run.status,
    error_message: run.error_message,
    started_at: run.started_at,
    completed_at: run.completed_at,
  });
});

export default agentsPlatform;
