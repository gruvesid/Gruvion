/**
 * Phase 3.1 — Webhook Trigger Routes.
 * HTTP webhooks to trigger workflow executions.
 */

import { Hono } from 'hono';
import { query } from '../services/database';
import {
  executeWorkflow,
  parseWorkflowDefinition,
  validateWorkflowDefinition,
} from '../services/workflow-executor';
import type { WorkflowDefinition } from '../services/workflow-nodes/types';

const webhooks = new Hono();

/** POST /v1/webhooks/:token — Trigger workflow via webhook token. */
webhooks.post('/webhooks/:token', async (c) => {
  const token = c.req.param('token');

  if (!token || token.length < 16) {
    return c.json({ error: 'Invalid webhook token' }, 400);
  }

  const wfResult = await query(
    `SELECT * FROM gruveon_workflows 
     WHERE webhook_token = ? AND is_active = 1 AND trigger_type = 'webhook'`,
    [token]
  );

  if (!wfResult.rows.length) {
    return c.json({ error: 'Workflow not found or webhook not enabled' }, 404);
  }

  const row = wfResult.rows[0] as any;

  let definition: WorkflowDefinition;
  try {
    definition = parseWorkflowDefinition(row.id, row.name, JSON.parse(row.definition || '{}'));
  } catch (e) {
    return c.json({ error: 'Invalid workflow definition' }, 500);
  }

  const validation = validateWorkflowDefinition(definition);
  if (!validation.valid) {
    return c.json({ error: 'Invalid workflow configuration' }, 500);
  }

  let body: Record<string, unknown> = {};
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }

  const headers: Record<string, string> = {};
  c.req.raw.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value;
  });

  const input = {
    body,
    headers,
    method: c.req.method,
    path: c.req.path,
    query: Object.fromEntries(new URL(c.req.url).searchParams),
    triggeredAt: new Date().toISOString(),
  };

  try {
    const runResult = await executeWorkflow(definition, input, row.user_id);

    return c.json({
      success: runResult.status === 'completed',
      runId: runResult.id,
      workflowId: runResult.workflowId,
      status: runResult.status,
      output: runResult.finalOutput,
      error: runResult.error,
    });
  } catch (e) {
    return c.json(
      {
        success: false,
        error: (e as Error).message,
      },
      500
    );
  }
});

/** GET /v1/webhooks/:token — Handle GET requests for webhooks. */
webhooks.get('/webhooks/:token', async (c) => {
  const token = c.req.param('token');

  if (!token || token.length < 16) {
    return c.json({ error: 'Invalid webhook token' }, 400);
  }

  const wfResult = await query(
    `SELECT * FROM gruveon_workflows 
     WHERE webhook_token = ? AND is_active = 1 AND trigger_type = 'webhook'`,
    [token]
  );

  if (!wfResult.rows.length) {
    return c.json({ error: 'Workflow not found or webhook not enabled' }, 404);
  }

  const row = wfResult.rows[0] as any;

  let definition: WorkflowDefinition;
  try {
    definition = parseWorkflowDefinition(row.id, row.name, JSON.parse(row.definition || '{}'));
  } catch (e) {
    return c.json({ error: 'Invalid workflow definition' }, 500);
  }

  const input = {
    body: {},
    headers: Object.fromEntries(
      [...c.req.raw.headers].map(([k, v]) => [k.toLowerCase(), v])
    ),
    method: 'GET',
    path: c.req.path,
    query: Object.fromEntries(new URL(c.req.url).searchParams),
    triggeredAt: new Date().toISOString(),
  };

  try {
    const runResult = await executeWorkflow(definition, input, row.user_id);

    return c.json({
      success: runResult.status === 'completed',
      runId: runResult.id,
      status: runResult.status,
      output: runResult.finalOutput,
      error: runResult.error,
    });
  } catch (e) {
    return c.json({ success: false, error: (e as Error).message }, 500);
  }
});

/** POST /v1/webhooks/test — Test webhook (authenticated). */
webhooks.post('/webhooks/test', async (c) => {
  const body = await c.req.json().catch(() => ({}));

  return c.json({
    received: true,
    body,
    headers: Object.fromEntries([...c.req.raw.headers]),
    timestamp: new Date().toISOString(),
  });
});

export default webhooks;
