/**
 * Phase 2.2 — Role-Based Access Control.
 * Permissions are checked per-request; role can come from org membership or global user.role.
 */

import type { Context, Next } from 'hono';
import { query } from './database';

export type Permission =
  | 'connectors:read'
  | 'connectors:write'
  | 'connectors:execute'
  | 'workflows:read'
  | 'workflows:run'
  | 'workflows:write'
  | 'agents:read'
  | 'agents:run'
  | 'agents:write'
  | 'datasources:read'
  | 'datasources:write'
  | 'analytics:read'
  | 'audit:read'
  | 'members:manage'
  | 'security:read'
  | 'security:write'
  | 'security:admin'
  | 'pulse:read'
  | 'pulse:write';

const ROLE_PERMISSIONS: Record<string, Permission[] | ['*']> = {
  admin: ['*'],
  editor: [
    'connectors:read',
    'connectors:write',
    'connectors:execute',
    'workflows:read',
    'workflows:run',
    'workflows:write',
    'agents:read',
    'agents:run',
    'agents:write',
    'datasources:read',
    'datasources:write',
    'analytics:read',
    'security:read',
    'security:write',
    'pulse:read',
    'pulse:write',
  ],
  viewer: [
    'connectors:read',
    'connectors:execute',
    'workflows:read',
    'workflows:run',
    'agents:read',
    'agents:run',
    'datasources:read',
    'analytics:read',
    'security:read',
    'pulse:read',
  ],
};

/**
 * Check if a role has a given permission.
 */
export function can(role: string, permission: Permission): boolean {
  const normalizedRole = role?.toLowerCase() || '';
  const perms = ROLE_PERMISSIONS[normalizedRole];
  if (!perms) return false;
  if (perms[0] === '*') return true;
  return (perms as Permission[]).includes(permission);
}

/**
 * Get the effective role for the request:
 * - If X-Org-Id header is set, look up org_members and return that role (admin/editor/viewer).
 * - Otherwise use global user.role: 'admin' -> full access, 'user' -> treated as 'editor' for backward compat.
 */
async function getEffectiveRole(c: Context): Promise<string> {
  const orgId = c.req.header('X-Org-Id') || c.req.query('orgId');
  const user = c.get('user');

  if (orgId && user?.id) {
    const result = await query(
      'SELECT role FROM org_members WHERE org_id = ? AND user_id = ?',
      [orgId, user.id]
    );
    const row = result.rows[0] as { role: string } | undefined;
    if (row?.role) return row.role;
  }

  // Global role: app admin has full access; regular user treated as editor so existing flows work
  if (user?.role === 'admin') return 'admin';
  return 'editor';
}

/**
 * Middleware: require the given permission. Uses effective role (org or global).
 * Must be used after authMiddleware.
 */
export function requirePermission(permission: Permission) {
  return async (c: Context, next: Next) => {
    const role = await getEffectiveRole(c);
    if (!can(role, permission)) {
      return c.json({ error: 'Forbidden', required: permission }, 403);
    }
    await next();
  };
}
