/**
 * Phase 3.5 — Agent Memory System (three-tier: session, user, agent, org).
 * CRUD and load_run_context for injection into agent prompts.
 */
import { randomBytes } from 'crypto';
import { query } from './database';

export type MemoryScope = 'session' | 'user' | 'agent' | 'org';
export type MemoryType = 'fact' | 'preference' | 'summary' | 'entity' | 'instruction';

export interface AgentMemoryRecord {
  id: string;
  org_id: string;
  agent_id: string | null;
  user_id: string | null;
  scope: string;
  memory_type: string;
  key: string | null;
  value: string;
  embedding_id: string | null;
  source_run: string | null;
  importance: number;
  access_count: number;
  last_accessed: string | null;
  expires_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MemoryContext {
  user: Array<{ id: string; scope: string; memory_type: string; key: string | null; value: unknown; importance: number }>;
  agent: Array<{ id: string; scope: string; memory_type: string; key: string | null; value: unknown; importance: number }>;
  org: Array<{ id: string; scope: string; memory_type: string; key: string | null; value: unknown; importance: number }>;
  session_id: string;
}

export interface WriteMemoryParams {
  agent_id?: string | null;
  org_id: string;
  user_id?: string | null;
  scope: MemoryScope;
  memory_type?: MemoryType;
  key?: string | null;
  value: unknown;
  source_run?: string | null;
  importance?: number;
  expires_at?: string | null;
}

function parseValue(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function toMemoryEntry(row: AgentMemoryRecord): { id: string; scope: string; memory_type: string; key: string | null; value: unknown; importance: number } {
  return {
    id: row.id,
    scope: row.scope,
    memory_type: row.memory_type,
    key: row.key,
    value: parseValue(row.value),
    importance: row.importance ?? 0.5,
  };
}

/**
 * Write a memory entry. If key is set and a row exists for (agent_id, scope, key), updates it.
 */
export async function writeMemory(params: WriteMemoryParams): Promise<string> {
  const id = randomBytes(12).toString('hex').toLowerCase();
  const valueStr = typeof params.value === 'string' ? params.value : JSON.stringify(params.value);
  const scope = params.scope || 'user';
  const memoryType = params.memory_type || 'fact';
  const importance = params.importance ?? 0.5;

  if (params.key != null && params.key !== '' && params.agent_id != null) {
    const existing = await query(
      'SELECT id FROM agent_memories WHERE agent_id = ? AND org_id = ? AND scope = ? AND key = ? AND ((user_id IS NULL AND ? IS NULL) OR (user_id = ?))',
      [params.agent_id, params.org_id, scope, params.key, params.user_id ?? null, params.user_id ?? null]
    );
    const existingRow = existing.rows[0] as { id: string } | undefined;
    if (existingRow) {
      await query(
        `UPDATE agent_memories SET value = ?, memory_type = ?, importance = ?, source_run = ?, expires_at = ?, updated_at = datetime('now')
         WHERE id = ?`,
        [valueStr, memoryType, importance, params.source_run ?? null, params.expires_at ?? null, existingRow.id]
      );
      return existingRow.id;
    }
  }

  await query(
    `INSERT INTO agent_memories (id, org_id, agent_id, user_id, scope, memory_type, key, value, source_run, importance, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.org_id,
      params.agent_id ?? null,
      params.user_id ?? null,
      scope,
      memoryType,
      params.key ?? null,
      valueStr,
      params.source_run ?? null,
      importance,
      params.expires_at ?? null,
    ]
  );
  return id;
}

/**
 * Read a memory by exact key. Increments access_count and last_accessed.
 */
export async function readMemory(
  agentId: string,
  orgId: string,
  scope: string,
  key: string,
  userId?: string | null
): Promise<unknown | null> {
  const result = await query(
    `SELECT id, value, access_count FROM agent_memories
     WHERE agent_id = ? AND org_id = ? AND scope = ? AND key = ?
     AND ((user_id IS NULL AND ? IS NULL) OR (user_id = ?))
     AND (expires_at IS NULL OR expires_at > datetime('now'))`,
    [agentId, orgId, scope, key, userId ?? null, userId ?? null]
  );
  const row = result.rows[0] as { id: string; value: string } | undefined;
  if (!row) return null;
  await query(
    "UPDATE agent_memories SET access_count = access_count + 1, last_accessed = datetime('now') WHERE id = ?",
    [row.id]
  );
  return parseValue(row.value);
}

/**
 * Load full memory context for an agent run (user + agent + org tiers).
 */
export async function loadRunContext(
  agentId: string,
  orgId: string,
  userId: string,
  _query?: string
): Promise<MemoryContext> {
  const sessionId = `session:${agentId}:${orgId}`;

  const userResult = await query(
    `SELECT id, scope, memory_type, \`key\`, value, importance FROM agent_memories
     WHERE agent_id = ? AND org_id = ? AND user_id = ? AND scope = 'user'
     AND (expires_at IS NULL OR expires_at > datetime('now'))
     ORDER BY importance DESC, updated_at DESC LIMIT 20`,
    [agentId, orgId, userId]
  );
  const agentResult = await query(
    `SELECT id, scope, memory_type, \`key\`, value, importance FROM agent_memories
     WHERE agent_id = ? AND org_id = ? AND user_id IS NULL AND scope = 'agent'
     AND (expires_at IS NULL OR expires_at > datetime('now'))
     ORDER BY importance DESC, updated_at DESC LIMIT 20`,
    [agentId, orgId]
  );
  const orgResult = await query(
    `SELECT id, scope, memory_type, \`key\`, value, importance FROM agent_memories
     WHERE org_id = ? AND agent_id IS NULL AND scope = 'org'
     AND (expires_at IS NULL OR expires_at > datetime('now'))
     ORDER BY importance DESC, updated_at DESC LIMIT 10`,
    [orgId]
  );

  return {
    user: (userResult.rows as AgentMemoryRecord[]).map(toMemoryEntry),
    agent: (agentResult.rows as AgentMemoryRecord[]).map(toMemoryEntry),
    org: (orgResult.rows as AgentMemoryRecord[]).map(toMemoryEntry),
    session_id: sessionId,
  };
}

/**
 * Format memory context as a system prompt block for the agent.
 */
export function memoryContextToSystemPrompt(ctx: MemoryContext): string {
  const lines: string[] = ['[AGENT MEMORY — use this context to inform your response]'];
  if (ctx.org.length) {
    lines.push('\nCompany Instructions:');
    for (const m of ctx.org) {
      lines.push(`  - ${typeof m.value === 'string' ? m.value : JSON.stringify(m.value)}`);
    }
  }
  if (ctx.user.length) {
    lines.push('\nUser Preferences:');
    for (const m of ctx.user) {
      const label = m.key ? `${m.key}: ` : '';
      lines.push(`  - ${label}${typeof m.value === 'string' ? m.value : JSON.stringify(m.value)}`);
    }
  }
  if (ctx.agent.length) {
    lines.push('\nAgent Context:');
    for (const m of ctx.agent) {
      const label = m.key ? `${m.key}: ` : '';
      lines.push(`  - ${label}${typeof m.value === 'string' ? m.value : JSON.stringify(m.value)}`);
    }
  }
  lines.push('[END MEMORY]');
  return lines.join('\n');
}

/**
 * Write a run summary after an agent run (for future context).
 */
export async function writeRunSummary(
  runId: string,
  agentId: string,
  orgId: string,
  userId: string,
  summary: string
): Promise<void> {
  await writeMemory({
    agent_id: agentId,
    org_id: orgId,
    user_id: userId,
    scope: 'user',
    key: `run_summary_${runId}`,
    value: summary,
    memory_type: 'summary',
  });
}

/**
 * List memories for a scope (optional filters).
 */
export async function listMemories(
  orgId: string,
  options: { agent_id?: string | null; user_id?: string | null; scope?: string; limit?: number }
): Promise<AgentMemoryRecord[]> {
  const conditions: string[] = ['org_id = ?'];
  const params: unknown[] = [orgId];
  if (options.agent_id !== undefined) {
    if (options.agent_id == null) conditions.push('agent_id IS NULL');
    else {
      conditions.push('agent_id = ?');
      params.push(options.agent_id);
    }
  }
  if (options.user_id !== undefined) {
    if (options.user_id == null) conditions.push('user_id IS NULL');
    else {
      conditions.push('user_id = ?');
      params.push(options.user_id);
    }
  }
  if (options.scope) {
    conditions.push('scope = ?');
    params.push(options.scope);
  }
  conditions.push("(expires_at IS NULL OR expires_at > datetime('now'))");
  const limit = Math.min(options.limit ?? 50, 100);
  params.push(limit);
  const result = await query(
    `SELECT * FROM agent_memories WHERE ${conditions.join(' AND ')} ORDER BY updated_at DESC LIMIT ?`,
    params
  );
  return (result.rows as AgentMemoryRecord[]) || [];
}

/**
 * Delete a memory by id (must belong to org and optionally agent/user).
 */
export async function deleteMemory(
  id: string,
  orgId: string,
  options?: { agent_id?: string | null; user_id?: string | null }
): Promise<boolean> {
  let sql = 'DELETE FROM agent_memories WHERE id = ? AND org_id = ?';
  const params: unknown[] = [id, orgId];
  if (options?.agent_id !== undefined) {
    if (options.agent_id == null) sql += ' AND agent_id IS NULL';
    else {
      sql += ' AND agent_id = ?';
      params.push(options.agent_id);
    }
  }
  if (options?.user_id !== undefined) {
    if (options.user_id == null) sql += ' AND user_id IS NULL';
    else {
      sql += ' AND user_id = ?';
      params.push(options.user_id);
    }
  }
  const result = await query(sql, params);
  const { rowCount } = result as { rowCount: number };
  return rowCount > 0;
}
