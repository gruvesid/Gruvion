/**
 * Phase 3.1 — Workflow Engine Routes.
 * CRUD operations for graph-based workflows with execution support.
 */

import { Hono } from 'hono';
import { randomUUID } from 'crypto';
import { authMiddleware, requirePermission } from '../middleware/auth';
import { query } from '../services/database';
import {
  executeWorkflow,
  parseWorkflowDefinition,
  validateWorkflowDefinition,
  getWorkflowRuns,
  getWorkflowRun,
} from '../services/workflow-executor';
import { getAvailableNodeTypes } from '../services/workflow-nodes/handlers';
import type { WorkflowDefinition } from '../services/workflow-nodes/types';

const workflows = new Hono();

/** GET /v1/workflows — List workflows. */
workflows.get('/workflows', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };
  const orgId = c.req.query('orgId') || user.orgId;
  const status = c.req.query('status');
  const tag = c.req.query('tag');

  let sql = 'SELECT * FROM gruveon_workflows WHERE user_id = ?';
  const params: unknown[] = [user.id];

  if (orgId) {
    sql += ' AND (org_id = ? OR org_id IS NULL)';
    params.push(orgId);
  }

  if (status === 'active') {
    sql += ' AND is_active = 1';
  } else if (status === 'inactive') {
    sql += ' AND is_active = 0';
  }

  sql += ' ORDER BY updated_at DESC';

  const result = await query(sql, params);

  const workflowList = result.rows.map((row: any) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    triggerType: row.trigger_type,
    isActive: row.is_active === 1,
    version: row.version,
    tags: row.tags ? JSON.parse(row.tags) : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    nodeCount: (() => {
      try {
        const def = JSON.parse(row.definition || '{}');
        return def.nodes?.length || 0;
      } catch {
        return 0;
      }
    })(),
  }));

  return c.json({ workflows: workflowList, count: workflowList.length });
});

/** GET /v1/workflows/node-types — Get available node types. */
workflows.get('/workflows/node-types', authMiddleware, async (c) => {
  const nodeTypes = getAvailableNodeTypes();

  const grouped = {
    trigger: nodeTypes.filter((n) => n.category === 'trigger'),
    action: nodeTypes.filter((n) => n.category === 'action'),
    logic: nodeTypes.filter((n) => n.category === 'logic'),
    ai: nodeTypes.filter((n) => n.category === 'ai'),
    integration: nodeTypes.filter((n) => n.category === 'integration'),
  };

  return c.json({ nodeTypes: grouped, total: nodeTypes.length });
});

/** GET /v1/workflows/:id — Get workflow by ID. */
workflows.get('/workflows/:id', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const id = c.req.param('id');

  const result = await query(
    'SELECT * FROM gruveon_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );

  if (!result.rows.length) {
    return c.json({ error: 'Workflow not found' }, 404);
  }

  const row = result.rows[0] as any;
  let definition: WorkflowDefinition;

  try {
    definition = parseWorkflowDefinition(row.id, row.name, JSON.parse(row.definition || '{}'));
  } catch {
    definition = { id: row.id, name: row.name, nodes: [], edges: [] };
  }

  return c.json({
    workflow: {
      id: row.id,
      name: row.name,
      description: row.description,
      definition,
      triggerType: row.trigger_type,
      webhookToken: row.webhook_token,
      cronExpr: row.cron_expr,
      cronTimezone: row.cron_timezone,
      isActive: row.is_active === 1,
      version: row.version,
      tags: row.tags ? JSON.parse(row.tags) : [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    },
  });
});

/** POST /v1/workflows — Create workflow. */
workflows.post('/workflows', authMiddleware, requirePermission('workflows:write'), async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };
  const body = await c.req.json();
  const { name, description, definition, triggerType, cronExpr, cronTimezone, tags } = body;

  if (!name?.trim()) {
    return c.json({ error: 'name is required' }, 400);
  }

  const workflowId = randomUUID();
  const definitionJson = definition ? JSON.stringify(definition) : '{"nodes":[],"edges":[]}';

  let webhookToken: string | null = null;
  if (triggerType === 'webhook') {
    webhookToken = randomUUID().replace(/-/g, '');
  }

  await query(
    `INSERT INTO gruveon_workflows 
     (id, user_id, org_id, name, description, definition, trigger_type, webhook_token, cron_expr, cron_timezone, tags)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      workflowId,
      user.id,
      user.orgId || null,
      name.trim(),
      description || '',
      definitionJson,
      triggerType || 'manual',
      webhookToken,
      cronExpr || null,
      cronTimezone || 'UTC',
      JSON.stringify(tags || []),
    ]
  );

  const result = await query('SELECT * FROM gruveon_workflows WHERE id = ?', [workflowId]);
  const row = result.rows[0] as any;

  return c.json(
    {
      workflow: {
        id: row.id,
        name: row.name,
        description: row.description,
        triggerType: row.trigger_type,
        webhookToken: row.webhook_token,
        isActive: row.is_active === 1,
        createdAt: row.created_at,
      },
    },
    201
  );
});

/** PUT /v1/workflows/:id — Update workflow. */
workflows.put('/workflows/:id', authMiddleware, requirePermission('workflows:write'), async (c) => {
  const user = c.get('user') as { id: string };
  const id = c.req.param('id');
  const body = await c.req.json();
  const { name, description, definition, triggerType, cronExpr, cronTimezone, tags, isActive } = body;

  const existing = await query(
    'SELECT * FROM gruveon_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );

  if (!existing.rows.length) {
    return c.json({ error: 'Workflow not found' }, 404);
  }

  const currentRow = existing.rows[0] as any;

  let webhookToken = currentRow.webhook_token;
  if (triggerType === 'webhook' && !webhookToken) {
    webhookToken = randomUUID().replace(/-/g, '');
  } else if (triggerType !== 'webhook') {
    webhookToken = null;
  }

  const definitionJson = definition !== undefined ? JSON.stringify(definition) : null;
  const newVersion = definitionJson ? currentRow.version + 1 : currentRow.version;

  await query(
    `UPDATE gruveon_workflows SET
       name = COALESCE(?, name),
       description = COALESCE(?, description),
       definition = COALESCE(?, definition),
       trigger_type = COALESCE(?, trigger_type),
       webhook_token = ?,
       cron_expr = COALESCE(?, cron_expr),
       cron_timezone = COALESCE(?, cron_timezone),
       tags = COALESCE(?, tags),
       is_active = COALESCE(?, is_active),
       version = ?,
       updated_at = datetime('now')
     WHERE id = ?`,
    [
      name?.trim() || null,
      description ?? null,
      definitionJson,
      triggerType || null,
      webhookToken,
      cronExpr ?? null,
      cronTimezone || null,
      tags ? JSON.stringify(tags) : null,
      isActive !== undefined ? (isActive ? 1 : 0) : null,
      newVersion,
      id,
    ]
  );

  const result = await query('SELECT * FROM gruveon_workflows WHERE id = ?', [id]);
  const row = result.rows[0] as any;

  return c.json({
    workflow: {
      id: row.id,
      name: row.name,
      description: row.description,
      triggerType: row.trigger_type,
      webhookToken: row.webhook_token,
      isActive: row.is_active === 1,
      version: row.version,
      updatedAt: row.updated_at,
    },
  });
});

/** DELETE /v1/workflows/:id — Delete workflow. */
workflows.delete('/workflows/:id', authMiddleware, requirePermission('workflows:write'), async (c) => {
  const user = c.get('user') as { id: string };
  const id = c.req.param('id');

  const existing = await query(
    'SELECT id FROM gruveon_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );

  if (!existing.rows.length) {
    return c.json({ error: 'Workflow not found' }, 404);
  }

  await query('DELETE FROM gruveon_workflow_runs WHERE workflow_id = ?', [id]);
  await query('DELETE FROM gruveon_workflow_schedules WHERE workflow_id = ?', [id]);
  await query('DELETE FROM gruveon_workflows WHERE id = ?', [id]);

  return c.json({ success: true, deleted: id });
});

/** POST /v1/workflows/:id/run — Execute workflow manually. */
workflows.post('/workflows/:id/run', authMiddleware, requirePermission('workflows:run'), async (c) => {
  const user = c.get('user') as { id: string };
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const input = (body.input as Record<string, unknown>) || {};

  const wfResult = await query(
    'SELECT * FROM gruveon_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );

  if (!wfResult.rows.length) {
    return c.json({ error: 'Workflow not found' }, 404);
  }

  const row = wfResult.rows[0] as any;

  if (row.is_active !== 1) {
    return c.json({ error: 'Workflow is inactive' }, 400);
  }

  let definition: WorkflowDefinition;
  try {
    definition = parseWorkflowDefinition(row.id, row.name, JSON.parse(row.definition || '{}'));
  } catch (e) {
    return c.json({ error: 'Invalid workflow definition' }, 400);
  }

  const validation = validateWorkflowDefinition(definition);
  if (!validation.valid) {
    return c.json({ error: 'Invalid workflow', details: validation.errors }, 400);
  }

  const runResult = await executeWorkflow(definition, input, user.id);

  return c.json({
    run: {
      id: runResult.id,
      workflowId: runResult.workflowId,
      status: runResult.status,
      startedAt: runResult.startedAt,
      completedAt: runResult.completedAt,
      nodeStatuses: runResult.nodeStatuses,
      finalOutput: runResult.finalOutput,
      error: runResult.error,
    },
  });
});

/** POST /v1/workflows/:id/validate — Validate workflow definition. */
workflows.post('/workflows/:id/validate', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const { definition } = body;

  let workflowDef: WorkflowDefinition;

  if (definition) {
    workflowDef = parseWorkflowDefinition(id, 'Validation', definition);
  } else {
    const wfResult = await query(
      'SELECT * FROM gruveon_workflows WHERE id = ? AND user_id = ?',
      [id, user.id]
    );

    if (!wfResult.rows.length) {
      return c.json({ error: 'Workflow not found' }, 404);
    }

    const row = wfResult.rows[0] as any;
    workflowDef = parseWorkflowDefinition(row.id, row.name, JSON.parse(row.definition || '{}'));
  }

  const validation = validateWorkflowDefinition(workflowDef);

  return c.json({
    valid: validation.valid,
    errors: validation.errors,
    nodeCount: workflowDef.nodes.length,
    edgeCount: workflowDef.edges.length,
  });
});

/** GET /v1/workflows/:id/runs — Get workflow run history. */
workflows.get('/workflows/:id/runs', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const id = c.req.param('id');
  const limit = parseInt(c.req.query('limit') || '20');

  const wfResult = await query(
    'SELECT id FROM gruveon_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );

  if (!wfResult.rows.length) {
    return c.json({ error: 'Workflow not found' }, 404);
  }

  const runs = await getWorkflowRuns(id, user.id, limit);

  return c.json({ runs, count: runs.length });
});

/** GET /v1/workflows/runs/:runId — Get single workflow run. */
workflows.get('/workflows/runs/:runId', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string };
  const runId = c.req.param('runId');

  const run = await getWorkflowRun(runId, user.id);

  if (!run) {
    return c.json({ error: 'Run not found' }, 404);
  }

  return c.json({ run });
});

/** POST /v1/workflows/:id/duplicate — Duplicate workflow. */
workflows.post('/workflows/:id/duplicate', authMiddleware, requirePermission('workflows:write'), async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const { name: newName } = body;

  const existing = await query(
    'SELECT * FROM gruveon_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );

  if (!existing.rows.length) {
    return c.json({ error: 'Workflow not found' }, 404);
  }

  const original = existing.rows[0] as any;
  const newId = randomUUID();
  const duplicateName = newName?.trim() || `${original.name} (Copy)`;

  await query(
    `INSERT INTO gruveon_workflows 
     (id, user_id, org_id, name, description, definition, trigger_type, tags)
     VALUES (?, ?, ?, ?, ?, ?, 'manual', ?)`,
    [
      newId,
      user.id,
      user.orgId || null,
      duplicateName,
      original.description,
      original.definition,
      original.tags,
    ]
  );

  const result = await query('SELECT * FROM gruveon_workflows WHERE id = ?', [newId]);
  const row = result.rows[0] as any;

  return c.json(
    {
      workflow: {
        id: row.id,
        name: row.name,
        description: row.description,
        isActive: row.is_active === 1,
        createdAt: row.created_at,
      },
    },
    201
  );
});

export default workflows;
