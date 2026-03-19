/**
 * Phase 3.5 — Agent Memory API: CRUD and load context for agent runs.
 */
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { getOrgByIdForUser } from '../services/organization';
import {
  writeMemory,
  readMemory,
  loadRunContext,
  memoryContextToSystemPrompt,
  listMemories,
  deleteMemory,
  type WriteMemoryParams,
  type MemoryScope,
  type MemoryType,
} from '../services/memory';

const memory = new Hono();

async function resolveOrgId(c: { req: { header: (n: string) => string | undefined; query: (n: string) => string | undefined } }, userId: string): Promise<string | null> {
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  if (!orgId || !String(orgId).trim()) return null;
  const org = await getOrgByIdForUser(String(orgId).trim(), userId);
  return org ? org.id : null;
}

/** POST /v1/memory — Write a memory entry. */
memory.post('/memory', authMiddleware, requirePermission('agents:write'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);
  if (!orgId) return c.json({ error: 'orgId or X-Org-Id required' }, 400);

  const body = await c.req.json().catch(() => ({}));
  const { agent_id, user_id, scope, memory_type, key, value, source_run, importance, expires_at } = body;
  if (!scope || !['session', 'user', 'agent', 'org'].includes(scope)) {
    return c.json({ error: 'scope is required and must be session|user|agent|org' }, 400);
  }
  if (value === undefined) return c.json({ error: 'value is required' }, 400);

  const id = await writeMemory({
    agent_id: agent_id ?? null,
    org_id: orgId,
    user_id: user_id ?? (scope === 'user' ? user.id : null),
    scope: scope as MemoryScope,
    memory_type: (memory_type as MemoryType) ?? 'fact',
    key: key ?? null,
    value,
    source_run: source_run ?? null,
    importance: typeof importance === 'number' ? importance : undefined,
    expires_at: expires_at ?? null,
  });
  return c.json({ id }, 201);
});

/** GET /v1/memory — List memories (optional agent_id, user_id, scope). */
memory.get('/memory', authMiddleware, requirePermission('agents:read'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);
  if (!orgId) return c.json({ error: 'orgId or X-Org-Id required' }, 400);

  const agentId = c.req.query('agent_id');
  const userId = c.req.query('user_id');
  const scope = c.req.query('scope');
  const limit = c.req.query('limit');
  const effectiveUserId = userId !== undefined
    ? (userId === '' || userId === 'null' ? null : userId)
    : (scope === 'user' ? user.id : undefined);
  const entries = await listMemories(orgId, {
    agent_id: agentId === '' || agentId === 'null' ? null : agentId || undefined,
    user_id: effectiveUserId,
    scope: scope || undefined,
    limit: limit ? parseInt(limit, 10) : 50,
  });
  return c.json({
    memories: entries.map((m) => ({
      id: m.id,
      org_id: m.org_id,
      agent_id: m.agent_id,
      user_id: m.user_id,
      scope: m.scope,
      memory_type: m.memory_type,
      key: m.key,
      value: m.value,
      importance: m.importance,
      access_count: m.access_count,
      expires_at: m.expires_at,
      created_at: m.created_at,
      updated_at: m.updated_at,
    })),
  });
});

/** GET /v1/memory/context — Load run context for an agent (user + agent + org tiers). */
memory.get('/memory/context', authMiddleware, requirePermission('agents:read'), async (c) => {
  const user = c.get('user');
  const agentId = c.req.query('agent_id');
  const orgId = await resolveOrgId(c, user.id) || c.req.query('org_id');
  if (!agentId || !orgId) return c.json({ error: 'agent_id and orgId (or X-Org-Id) required' }, 400);

  const ctx = await loadRunContext(agentId, orgId, user.id, c.req.query('query'));
  const includePrompt = c.req.query('format') === 'prompt';
  return c.json({
    ...ctx,
    ...(includePrompt ? { system_prompt_block: memoryContextToSystemPrompt(ctx) } : {}),
  });
});

/** GET /v1/memory/read — Read a single memory by key. */
memory.get('/memory/read', authMiddleware, requirePermission('agents:read'), async (c) => {
  const user = c.get('user');
  const agentId = c.req.query('agent_id');
  const orgId = await resolveOrgId(c, user.id);
  const scope = c.req.query('scope');
  const key = c.req.query('key');
  if (!agentId || !orgId || !scope || !key) {
    return c.json({ error: 'agent_id, orgId, scope, key required' }, 400);
  }
  const value = await readMemory(agentId, orgId, scope, key, user.id);
  if (value === null) return c.json({ error: 'Not found' }, 404);
  return c.json({ value });
});

/** DELETE /v1/memory/:id — Delete a memory entry. */
memory.delete('/memory/:id', authMiddleware, requirePermission('agents:write'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const orgId = await resolveOrgId(c, user.id);
  if (!orgId) return c.json({ error: 'orgId or X-Org-Id required' }, 400);

  const agentId = c.req.query('agent_id');
  const userId = c.req.query('user_id');
  const ok = await deleteMemory(id, orgId, {
    agent_id: agentId === '' || agentId === 'null' ? null : agentId,
    user_id: userId === '' || userId === 'null' ? null : userId || user.id,
  });
  if (!ok) return c.json({ error: 'Not found' }, 404);
  return c.json({ success: true });
});

export default memory;
