/**
 * Phase 2.4 — Permission-Aware Retrieval.
 * ACL model for documents, user/group permissions, and query-time filtering.
 */

import { query, getDb } from './database';

/** Permission levels for documents. */
export type DocumentPermissionLevel = 'read' | 'write' | 'admin' | 'none';

/** Principal types that can have permissions. */
export type PrincipalType = 'user' | 'group' | 'org' | 'role' | 'public';

/** A permission entry for a document. */
export interface DocumentPermission {
  id: string;
  documentId: string;
  principalType: PrincipalType;
  principalId: string;
  permission: DocumentPermissionLevel;
  grantedBy: string;
  grantedAt: string;
  expiresAt?: string;
}

/** User's effective permissions on a document. */
export interface EffectivePermission {
  documentId: string;
  permission: DocumentPermissionLevel;
  sources: Array<{
    principalType: PrincipalType;
    principalId: string;
    permission: DocumentPermissionLevel;
  }>;
}

/** Group membership for permission expansion. */
export interface GroupMembership {
  groupId: string;
  groupName: string;
  userId: string;
  role?: string;
}

/** Initialize document permissions tables. */
export function initDocumentPermissionsTables(): void {
  const db = getDb();
  
  db.exec(`
    CREATE TABLE IF NOT EXISTS document_permissions (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      document_id TEXT NOT NULL,
      principal_type TEXT NOT NULL,
      principal_id TEXT NOT NULL,
      permission TEXT NOT NULL DEFAULT 'read',
      granted_by TEXT,
      granted_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT,
      UNIQUE(document_id, principal_type, principal_id)
    );
    CREATE INDEX IF NOT EXISTS idx_doc_perm_doc ON document_permissions(document_id);
    CREATE INDEX IF NOT EXISTS idx_doc_perm_principal ON document_permissions(principal_type, principal_id);

    CREATE TABLE IF NOT EXISTS permission_groups (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      org_id TEXT,
      name TEXT NOT NULL,
      description TEXT,
      created_by TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_perm_groups_org ON permission_groups(org_id);

    CREATE TABLE IF NOT EXISTS permission_group_members (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      group_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT DEFAULT 'member',
      added_at TEXT DEFAULT (datetime('now')),
      UNIQUE(group_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_perm_group_members_group ON permission_group_members(group_id);
    CREATE INDEX IF NOT EXISTS idx_perm_group_members_user ON permission_group_members(user_id);

    CREATE TABLE IF NOT EXISTS document_permission_cache (
      id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
      user_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      permission TEXT NOT NULL,
      computed_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT,
      UNIQUE(user_id, document_id)
    );
    CREATE INDEX IF NOT EXISTS idx_doc_perm_cache_user ON document_permission_cache(user_id);
  `);
}

/** Grant permission to a document. */
export async function grantPermission(
  documentId: string,
  principalType: PrincipalType,
  principalId: string,
  permission: DocumentPermissionLevel,
  grantedBy: string,
  expiresAt?: string
): Promise<DocumentPermission> {
  const result = await query(
    `INSERT INTO document_permissions (document_id, principal_type, principal_id, permission, granted_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT(document_id, principal_type, principal_id) 
     DO UPDATE SET permission = $4, granted_by = $5, granted_at = datetime('now'), expires_at = $6
     RETURNING id, document_id, principal_type, principal_id, permission, granted_by, granted_at, expires_at`,
    [documentId, principalType, principalId, permission, grantedBy, expiresAt || null]
  );

  const row = result.rows[0] as any;
  await invalidatePermissionCache(documentId);
  
  return {
    id: row.id,
    documentId: row.document_id,
    principalType: row.principal_type,
    principalId: row.principal_id,
    permission: row.permission,
    grantedBy: row.granted_by,
    grantedAt: row.granted_at,
    expiresAt: row.expires_at,
  };
}

/** Revoke permission from a document. */
export async function revokePermission(
  documentId: string,
  principalType: PrincipalType,
  principalId: string
): Promise<boolean> {
  const result = await query(
    `DELETE FROM document_permissions WHERE document_id = $1 AND principal_type = $2 AND principal_id = $3`,
    [documentId, principalType, principalId]
  );
  await invalidatePermissionCache(documentId);
  return (result.rowCount || 0) > 0;
}

/** Get all permissions for a document. */
export async function getDocumentPermissions(documentId: string): Promise<DocumentPermission[]> {
  const result = await query(
    `SELECT id, document_id, principal_type, principal_id, permission, granted_by, granted_at, expires_at
     FROM document_permissions
     WHERE document_id = $1 AND (expires_at IS NULL OR expires_at > datetime('now'))
     ORDER BY principal_type, principal_id`,
    [documentId]
  );

  return result.rows.map((row: any) => ({
    id: row.id,
    documentId: row.document_id,
    principalType: row.principal_type,
    principalId: row.principal_id,
    permission: row.permission,
    grantedBy: row.granted_by,
    grantedAt: row.granted_at,
    expiresAt: row.expires_at,
  }));
}

/** Get all groups a user belongs to. */
export async function getUserGroups(userId: string): Promise<GroupMembership[]> {
  const result = await query(
    `SELECT g.id as group_id, g.name as group_name, m.user_id, m.role
     FROM permission_groups g
     JOIN permission_group_members m ON g.id = m.group_id
     WHERE m.user_id = $1`,
    [userId]
  );

  return result.rows.map((row: any) => ({
    groupId: row.group_id,
    groupName: row.group_name,
    userId: row.user_id,
    role: row.role,
  }));
}

/** Get user's effective permission for a document. */
export async function getEffectivePermission(
  userId: string,
  documentId: string,
  userOrgId?: string,
  userRole?: string
): Promise<EffectivePermission> {
  const sources: EffectivePermission['sources'] = [];
  let highestPermission: DocumentPermissionLevel = 'none';

  const permissionRank: Record<DocumentPermissionLevel, number> = {
    none: 0,
    read: 1,
    write: 2,
    admin: 3,
  };

  const checkPermission = await query(
    `SELECT principal_type, principal_id, permission
     FROM document_permissions
     WHERE document_id = $1 AND (expires_at IS NULL OR expires_at > datetime('now'))`,
    [documentId]
  );

  const permissions = checkPermission.rows as Array<{
    principal_type: PrincipalType;
    principal_id: string;
    permission: DocumentPermissionLevel;
  }>;

  const userGroups = await getUserGroups(userId);
  const groupIds = userGroups.map((g) => g.groupId);

  for (const perm of permissions) {
    let applies = false;

    switch (perm.principal_type) {
      case 'public':
        applies = true;
        break;
      case 'user':
        applies = perm.principal_id === userId;
        break;
      case 'group':
        applies = groupIds.includes(perm.principal_id);
        break;
      case 'org':
        applies = userOrgId === perm.principal_id;
        break;
      case 'role':
        applies = userRole === perm.principal_id;
        break;
    }

    if (applies) {
      sources.push({
        principalType: perm.principal_type,
        principalId: perm.principal_id,
        permission: perm.permission,
      });

      if (permissionRank[perm.permission] > permissionRank[highestPermission]) {
        highestPermission = perm.permission;
      }
    }
  }

  return {
    documentId,
    permission: highestPermission,
    sources,
  };
}

/** Check if user has at least the specified permission level. */
export async function hasPermission(
  userId: string,
  documentId: string,
  requiredPermission: DocumentPermissionLevel,
  userOrgId?: string,
  userRole?: string
): Promise<boolean> {
  const effective = await getEffectivePermission(userId, documentId, userOrgId, userRole);
  
  const permissionRank: Record<DocumentPermissionLevel, number> = {
    none: 0,
    read: 1,
    write: 2,
    admin: 3,
  };

  return permissionRank[effective.permission] >= permissionRank[requiredPermission];
}

/** Invalidate permission cache for a document. */
async function invalidatePermissionCache(documentId: string): Promise<void> {
  await query(`DELETE FROM document_permission_cache WHERE document_id = $1`, [documentId]);
}

/** Bulk set permissions for a document (replaces existing). */
export async function setDocumentPermissions(
  documentId: string,
  permissions: Array<{
    principalType: PrincipalType;
    principalId: string;
    permission: DocumentPermissionLevel;
  }>,
  grantedBy: string
): Promise<void> {
  await query(`DELETE FROM document_permissions WHERE document_id = $1`, [documentId]);

  for (const perm of permissions) {
    await grantPermission(
      documentId,
      perm.principalType,
      perm.principalId,
      perm.permission,
      grantedBy
    );
  }
}

/** Create a permission group. */
export async function createPermissionGroup(
  name: string,
  orgId?: string,
  description?: string,
  createdBy?: string
): Promise<{ id: string; name: string; orgId?: string }> {
  const result = await query(
    `INSERT INTO permission_groups (name, org_id, description, created_by)
     VALUES ($1, $2, $3, $4)
     RETURNING id, name, org_id`,
    [name, orgId || null, description || null, createdBy || null]
  );

  const row = result.rows[0] as any;
  return { id: row.id, name: row.name, orgId: row.org_id };
}

/** Add user to permission group. */
export async function addUserToGroup(
  groupId: string,
  userId: string,
  role: string = 'member'
): Promise<void> {
  await query(
    `INSERT INTO permission_group_members (group_id, user_id, role)
     VALUES ($1, $2, $3)
     ON CONFLICT(group_id, user_id) DO UPDATE SET role = $3`,
    [groupId, userId, role]
  );
}

/** Remove user from permission group. */
export async function removeUserFromGroup(groupId: string, userId: string): Promise<void> {
  await query(
    `DELETE FROM permission_group_members WHERE group_id = $1 AND user_id = $2`,
    [groupId, userId]
  );
}

/** Get all members of a permission group. */
export async function getGroupMembers(
  groupId: string
): Promise<Array<{ userId: string; role: string; addedAt: string }>> {
  const result = await query(
    `SELECT user_id, role, added_at FROM permission_group_members WHERE group_id = $1`,
    [groupId]
  );

  return result.rows.map((row: any) => ({
    userId: row.user_id,
    role: row.role,
    addedAt: row.added_at,
  }));
}

/** List all permission groups for an org. */
export async function listPermissionGroups(
  orgId?: string
): Promise<Array<{ id: string; name: string; description?: string; memberCount: number }>> {
  const result = await query(
    `SELECT g.id, g.name, g.description, 
            (SELECT COUNT(*) FROM permission_group_members m WHERE m.group_id = g.id) as member_count
     FROM permission_groups g
     WHERE g.org_id IS NULL OR g.org_id = $1
     ORDER BY g.name`,
    [orgId || null]
  );

  return result.rows.map((row: any) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    memberCount: row.member_count,
  }));
}

/** Delete a permission group and its memberships. */
export async function deletePermissionGroup(groupId: string): Promise<void> {
  await query(`DELETE FROM permission_group_members WHERE group_id = $1`, [groupId]);
  await query(`DELETE FROM document_permissions WHERE principal_type = 'group' AND principal_id = $1`, [groupId]);
  await query(`DELETE FROM permission_groups WHERE id = $1`, [groupId]);
}

/** Get permission filter for vector search (returns filter object for Qdrant). */
export async function getPermissionFilter(
  userId: string,
  userOrgId?: string,
  userRole?: string
): Promise<Record<string, unknown>> {
  const userGroups = await getUserGroups(userId);
  const groupIds = userGroups.map((g) => g.groupId);

  const conditions: Array<Record<string, unknown>> = [
    { key: 'permission_public', match: { value: true } },
    { key: 'permission_users', match: { any: [userId] } },
  ];

  if (groupIds.length > 0) {
    conditions.push({ key: 'permission_groups', match: { any: groupIds } });
  }

  if (userOrgId) {
    conditions.push({ key: 'permission_orgs', match: { any: [userOrgId] } });
  }

  if (userRole) {
    conditions.push({ key: 'permission_roles', match: { any: [userRole] } });
  }

  return {
    should: conditions,
  };
}

/** Get document IDs that a user has access to. */
export async function getAccessibleDocumentIds(
  userId: string,
  userOrgId?: string,
  userRole?: string,
  limit: number = 1000
): Promise<string[]> {
  const userGroups = await getUserGroups(userId);
  const groupIds = userGroups.map((g) => `'${g.groupId}'`).join(',');

  let sql = `
    SELECT DISTINCT document_id FROM document_permissions
    WHERE (expires_at IS NULL OR expires_at > datetime('now'))
    AND (
      principal_type = 'public'
      OR (principal_type = 'user' AND principal_id = $1)
  `;

  const params: unknown[] = [userId];

  if (groupIds) {
    sql += ` OR (principal_type = 'group' AND principal_id IN (${groupIds}))`;
  }

  if (userOrgId) {
    sql += ` OR (principal_type = 'org' AND principal_id = $2)`;
    params.push(userOrgId);
  }

  if (userRole) {
    sql += ` OR (principal_type = 'role' AND principal_id = $${params.length + 1})`;
    params.push(userRole);
  }

  sql += `) LIMIT ${limit}`;

  const result = await query(sql, params);
  return result.rows.map((row: any) => row.document_id);
}

/** Sync permissions from external source (e.g., Salesforce, SharePoint). */
export async function syncExternalPermissions(
  documentId: string,
  externalPermissions: Array<{
    type: 'user' | 'group' | 'role';
    id: string;
    permission: DocumentPermissionLevel;
  }>,
  sourceSystem: string
): Promise<{ added: number; removed: number; unchanged: number }> {
  const existing = await getDocumentPermissions(documentId);
  const existingMap = new Map(
    existing.map((p) => [`${p.principalType}:${p.principalId}`, p])
  );

  let added = 0;
  let removed = 0;
  let unchanged = 0;

  const newPermSet = new Set(
    externalPermissions.map((p) => `${p.type}:${p.id}`)
  );

  for (const [key, perm] of existingMap) {
    if (!newPermSet.has(key) && perm.principalType !== 'public') {
      await revokePermission(documentId, perm.principalType, perm.principalId);
      removed++;
    }
  }

  for (const perm of externalPermissions) {
    const key = `${perm.type}:${perm.id}`;
    const existing = existingMap.get(key);

    if (!existing) {
      await grantPermission(documentId, perm.type, perm.id, perm.permission, sourceSystem);
      added++;
    } else if (existing.permission !== perm.permission) {
      await grantPermission(documentId, perm.type, perm.id, perm.permission, sourceSystem);
      added++;
    } else {
      unchanged++;
    }
  }

  return { added, removed, unchanged };
}
