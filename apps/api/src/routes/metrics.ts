/**
 * Phase 4.3 — Observability metrics API.
 */
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { getOrgByIdForUser } from '../services/organization';
import {
  getLLMUsageMetrics,
  getWorkflowMetrics,
  getAgentMetrics,
  getConnectorMetrics,
  getIndexingMetrics,
} from '../services/metrics';

const metrics = new Hono();

async function resolveOrgId(c: { req: { query: (n: string) => string | undefined; header: (n: string) => string | undefined } }, userId: string): Promise<string | null> {
  const orgId = c.req.query('org_id') || c.req.header('X-Org-Id');
  if (!orgId?.trim()) return null;
  const org = await getOrgByIdForUser(orgId.trim(), userId);
  return org ? org.id : null;
}

/** GET /v1/metrics/llm-usage — Tokens, cost, latency by app/model. */
metrics.get('/metrics/llm-usage', authMiddleware, requirePermission('audit:read'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);
  const days = Math.min(parseInt(c.req.query('days') || '7', 10) || 7, 90);
  const rows = await getLLMUsageMetrics(orgId ?? undefined, days);
  return c.json({ metrics: rows, days });
});

/** GET /v1/metrics/workflows — Run count, success rate, avg duration. */
metrics.get('/metrics/workflows', authMiddleware, requirePermission('audit:read'), async (c) => {
  const days = Math.min(parseInt(c.req.query('days') || '7', 10) || 7, 90);
  const data = await getWorkflowMetrics(undefined, days);
  return c.json(data);
});

/** GET /v1/metrics/agents — Invocations, success rate, top agents. */
metrics.get('/metrics/agents', authMiddleware, requirePermission('audit:read'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);
  const days = Math.min(parseInt(c.req.query('days') || '7', 10) || 7, 90);
  const data = await getAgentMetrics(orgId ?? undefined, days);
  return c.json(data);
});

/** GET /v1/metrics/connectors — Connector status counts. */
metrics.get('/metrics/connectors', authMiddleware, requirePermission('connectors:read'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);
  const data = await getConnectorMetrics(orgId ?? undefined);
  return c.json(data);
});

/** GET /v1/metrics/indexing — Jobs queued, processing, completed, failed. */
metrics.get('/metrics/indexing', authMiddleware, requirePermission('audit:read'), async (c) => {
  const days = Math.min(parseInt(c.req.query('days') || '7', 10) || 7, 90);
  const data = await getIndexingMetrics(undefined, days);
  return c.json(data);
});

export default metrics;
