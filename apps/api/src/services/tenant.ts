/**
 * Phase 4.2 — Multi-Tenant Isolation.
 * Utilities for tenant-scoped data access and isolation.
 */

import { Context } from 'hono';
import { query } from './database';

/** Tenant context extracted from request. */
export interface TenantContext {
  tenantId: string | null;
  userId: string;
  userRole: string;
  isAdmin: boolean;
  orgName?: string;
}

/** Extract tenant context from Hono context. */
export function getTenantContext(c: Context): TenantContext {
  const user = c.get('user') as {
    id: string;
    role?: string;
    orgId?: string;
    email?: string;
  } | undefined;

  const orgIdHeader = c.req.header('X-Org-Id');
  const orgIdQuery = c.req.query('orgId');
  const tenantId = user?.orgId || orgIdHeader || orgIdQuery || null;

  return {
    tenantId,
    userId: user?.id || '',
    userRole: user?.role || 'user',
    isAdmin: user?.role === 'admin',
  };
}

/** Validate that user has access to the specified tenant. */
export async function validateTenantAccess(
  userId: string,
  tenantId: string
): Promise<boolean> {
  if (!userId || !tenantId) return false;

  const result = await query(
    `SELECT 1 FROM org_members WHERE user_id = ? AND org_id = ? LIMIT 1`,
    [userId, tenantId]
  );

  return result.rows.length > 0;
}

/** Get all tenants a user has access to. */
export async function getUserTenants(userId: string): Promise<
  Array<{
    orgId: string;
    orgName: string;
    role: string;
  }>
> {
  const result = await query(
    `SELECT o.id as org_id, o.name as org_name, m.role
     FROM org_members m
     JOIN organizations o ON o.id = m.org_id
     WHERE m.user_id = ?
     ORDER BY o.name`,
    [userId]
  );

  return result.rows.map((row: any) => ({
    orgId: row.org_id,
    orgName: row.org_name,
    role: row.role,
  }));
}

/** Build a tenant-scoped query condition. */
export function tenantCondition(
  column: string,
  tenantId: string | null,
  allowNull: boolean = false
): { sql: string; params: unknown[] } {
  if (!tenantId) {
    return allowNull
      ? { sql: `${column} IS NULL`, params: [] }
      : { sql: '1=1', params: [] };
  }

  return {
    sql: `${column} = ?`,
    params: [tenantId],
  };
}

/** Build a tenant filter for Qdrant queries. */
export function tenantVectorFilter(
  tenantId: string | null,
  additionalFilters?: Record<string, unknown>
): Record<string, unknown> {
  const must: Array<Record<string, unknown>> = [];

  if (tenantId) {
    must.push({
      key: 'tenant_id',
      match: { value: tenantId },
    });
  }

  if (additionalFilters) {
    for (const [key, value] of Object.entries(additionalFilters)) {
      if (value !== undefined && value !== null) {
        must.push({
          key,
          match: { value },
        });
      }
    }
  }

  return must.length > 0 ? { must } : {};
}

/** Tenant usage tracking. */
export interface TenantUsage {
  tenantId: string;
  searchCount: number;
  chatCount: number;
  agentRunCount: number;
  documentsIndexed: number;
  tokensUsed: number;
  lastActive: string;
}

/** Get tenant usage statistics. */
export async function getTenantUsage(
  tenantId: string,
  since?: string
): Promise<TenantUsage> {
  const sinceDate = since || new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  let searchCount = 0;
  let chatCount = 0;
  let agentRunCount = 0;
  let documentsIndexed = 0;
  let tokensUsed = 0;
  let lastActive = '';

  try {
    const searches = await query(
      `SELECT COUNT(*) as count FROM audit_log 
       WHERE org_id = ? AND action = 'search' AND timestamp >= ?`,
      [tenantId, sinceDate]
    );
    searchCount = (searches.rows[0] as any)?.count || 0;

    const chats = await query(
      `SELECT COUNT(*) as count FROM chat_messages cm
       JOIN chat_sessions cs ON cs.id = cm.session_id
       WHERE cs.org_id = ? AND cm.created_at >= ?`,
      [tenantId, sinceDate]
    );
    chatCount = (chats.rows[0] as any)?.count || 0;

    const agents = await query(
      `SELECT COUNT(*) as count FROM orbit_agent_runs
       WHERE org_id = ? AND created_at >= ?`,
      [tenantId, sinceDate]
    );
    agentRunCount = (agents.rows[0] as any)?.count || 0;

    const docs = await query(
      `SELECT COUNT(*) as count FROM orbit_data_sources
       WHERE org_id = ?`,
      [tenantId]
    );
    documentsIndexed = (docs.rows[0] as any)?.count || 0;

    const tokens = await query(
      `SELECT SUM(total_tokens) as total FROM llm_usage
       WHERE org_id = ? AND created_at >= ?`,
      [tenantId, sinceDate]
    );
    tokensUsed = (tokens.rows[0] as any)?.total || 0;

    const activity = await query(
      `SELECT MAX(timestamp) as last FROM audit_log WHERE org_id = ?`,
      [tenantId]
    );
    lastActive = (activity.rows[0] as any)?.last || '';
  } catch {
    // Tables may not exist
  }

  return {
    tenantId,
    searchCount,
    chatCount,
    agentRunCount,
    documentsIndexed,
    tokensUsed,
    lastActive,
  };
}

/** Tenant quota configuration. */
export interface TenantQuota {
  maxUsersPerOrg: number;
  maxAgentsPerOrg: number;
  maxWorkflowsPerOrg: number;
  maxDataSourcesPerOrg: number;
  maxDocumentsPerOrg: number;
  maxTokensPerMonth: number;
  maxSearchesPerDay: number;
}

/** Default quotas by plan. */
export const PLAN_QUOTAS: Record<string, TenantQuota> = {
  free: {
    maxUsersPerOrg: 5,
    maxAgentsPerOrg: 3,
    maxWorkflowsPerOrg: 5,
    maxDataSourcesPerOrg: 10,
    maxDocumentsPerOrg: 100,
    maxTokensPerMonth: 100000,
    maxSearchesPerDay: 100,
  },
  pro: {
    maxUsersPerOrg: 25,
    maxAgentsPerOrg: 20,
    maxWorkflowsPerOrg: 50,
    maxDataSourcesPerOrg: 100,
    maxDocumentsPerOrg: 10000,
    maxTokensPerMonth: 1000000,
    maxSearchesPerDay: 1000,
  },
  enterprise: {
    maxUsersPerOrg: -1, // unlimited
    maxAgentsPerOrg: -1,
    maxWorkflowsPerOrg: -1,
    maxDataSourcesPerOrg: -1,
    maxDocumentsPerOrg: -1,
    maxTokensPerMonth: -1,
    maxSearchesPerDay: -1,
  },
};

/** Get tenant quota based on plan. */
export function getTenantQuota(plan: string): TenantQuota {
  return PLAN_QUOTAS[plan] || PLAN_QUOTAS.free;
}

/** Check if tenant is within quota. */
export async function checkTenantQuota(
  tenantId: string,
  resource: keyof TenantQuota,
  currentCount: number,
  plan: string = 'free'
): Promise<{ allowed: boolean; limit: number; current: number }> {
  const quota = getTenantQuota(plan);
  const limit = quota[resource];

  if (limit === -1) {
    return { allowed: true, limit: -1, current: currentCount };
  }

  return {
    allowed: currentCount < limit,
    limit,
    current: currentCount,
  };
}

/** Tenant isolation middleware data. */
export function setTenantContext(c: Context, tenantId: string | null): void {
  c.set('tenantId', tenantId);
}

/** Get tenant ID from context. */
export function getContextTenantId(c: Context): string | null {
  return c.get('tenantId') as string | null;
}
