/**
 * Phase 2.4 — Document Permissions Routes.
 * API for managing document ACLs, permission groups, and access control.
 */

import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import {
  grantPermission,
  revokePermission,
  getDocumentPermissions,
  getEffectivePermission,
  hasPermission,
  setDocumentPermissions,
  createPermissionGroup,
  addUserToGroup,
  removeUserFromGroup,
  getGroupMembers,
  listPermissionGroups,
  deletePermissionGroup,
  getPermissionFilter,
  getAccessibleDocumentIds,
  syncExternalPermissions,
  type DocumentPermissionLevel,
  type PrincipalType,
} from '../services/document-permissions';

const documentPermissions = new Hono();

/** GET /v1/documents/:id/permissions — Get document permissions. */
documentPermissions.get('/documents/:id/permissions', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };

  const canAccess = await hasPermission(user.id, documentId, 'admin', user.orgId, user.role);
  if (!canAccess) {
    const canRead = await hasPermission(user.id, documentId, 'read', user.orgId, user.role);
    if (!canRead) {
      return c.json({ error: 'Access denied' }, 403);
    }
  }

  const permissions = await getDocumentPermissions(documentId);
  return c.json({ documentId, permissions });
});

/** POST /v1/documents/:id/permissions — Grant permission. */
documentPermissions.post('/documents/:id/permissions', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const { principalType, principalId, permission, expiresAt } = await c.req.json<{
    principalType: PrincipalType;
    principalId: string;
    permission: DocumentPermissionLevel;
    expiresAt?: string;
  }>();

  const canManage = await hasPermission(user.id, documentId, 'admin', user.orgId, user.role);
  if (!canManage) {
    return c.json({ error: 'Admin permission required' }, 403);
  }

  if (!principalType || !principalId || !permission) {
    return c.json({ error: 'principalType, principalId, and permission are required' }, 400);
  }

  const validTypes: PrincipalType[] = ['user', 'group', 'org', 'role', 'public'];
  if (!validTypes.includes(principalType)) {
    return c.json({ error: 'Invalid principalType' }, 400);
  }

  const validPermissions: DocumentPermissionLevel[] = ['read', 'write', 'admin', 'none'];
  if (!validPermissions.includes(permission)) {
    return c.json({ error: 'Invalid permission level' }, 400);
  }

  const granted = await grantPermission(
    documentId,
    principalType,
    principalId,
    permission,
    user.id,
    expiresAt
  );

  return c.json({ granted: true, permission: granted });
});

/** DELETE /v1/documents/:id/permissions — Revoke permission. */
documentPermissions.delete('/documents/:id/permissions', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const { principalType, principalId } = await c.req.json<{
    principalType: PrincipalType;
    principalId: string;
  }>();

  const canManage = await hasPermission(user.id, documentId, 'admin', user.orgId, user.role);
  if (!canManage) {
    return c.json({ error: 'Admin permission required' }, 403);
  }

  const revoked = await revokePermission(documentId, principalType, principalId);
  return c.json({ revoked });
});

/** PUT /v1/documents/:id/permissions — Replace all permissions. */
documentPermissions.put('/documents/:id/permissions', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const { permissions } = await c.req.json<{
    permissions: Array<{
      principalType: PrincipalType;
      principalId: string;
      permission: DocumentPermissionLevel;
    }>;
  }>();

  const canManage = await hasPermission(user.id, documentId, 'admin', user.orgId, user.role);
  if (!canManage) {
    return c.json({ error: 'Admin permission required' }, 403);
  }

  if (!Array.isArray(permissions)) {
    return c.json({ error: 'permissions array is required' }, 400);
  }

  await setDocumentPermissions(documentId, permissions, user.id);
  const updated = await getDocumentPermissions(documentId);

  return c.json({ updated: true, permissions: updated });
});

/** GET /v1/documents/:id/permissions/effective — Get user's effective permission. */
documentPermissions.get('/documents/:id/permissions/effective', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const targetUserId = c.req.query('userId') || user.id;

  const effective = await getEffectivePermission(
    targetUserId,
    documentId,
    user.orgId,
    user.role
  );

  return c.json(effective);
});

/** GET /v1/documents/:id/permissions/check — Check if user has permission. */
documentPermissions.get('/documents/:id/permissions/check', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const requiredPermission = (c.req.query('permission') || 'read') as DocumentPermissionLevel;

  const has = await hasPermission(user.id, documentId, requiredPermission, user.orgId, user.role);

  return c.json({ documentId, permission: requiredPermission, hasPermission: has });
});

/** GET /v1/permissions/groups — List permission groups. */
documentPermissions.get('/permissions/groups', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const groups = await listPermissionGroups(user.orgId);
  return c.json({ groups });
});

/** POST /v1/permissions/groups — Create permission group. */
documentPermissions.post('/permissions/groups', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };
  const { name, description } = await c.req.json<{ name: string; description?: string }>();

  if (!name?.trim()) {
    return c.json({ error: 'Group name is required' }, 400);
  }

  const group = await createPermissionGroup(name.trim(), user.orgId, description, user.id);
  return c.json({ created: true, group });
});

/** GET /v1/permissions/groups/:id — Get group details. */
documentPermissions.get('/permissions/groups/:id', authMiddleware, async (c) => {
  const groupId = c.req.param('id');
  const members = await getGroupMembers(groupId);
  return c.json({ groupId, members, memberCount: members.length });
});

/** POST /v1/permissions/groups/:id/members — Add member to group. */
documentPermissions.post('/permissions/groups/:id/members', authMiddleware, async (c) => {
  const groupId = c.req.param('id');
  const { userId, role } = await c.req.json<{ userId: string; role?: string }>();

  if (!userId) {
    return c.json({ error: 'userId is required' }, 400);
  }

  await addUserToGroup(groupId, userId, role || 'member');
  return c.json({ added: true, groupId, userId });
});

/** DELETE /v1/permissions/groups/:id/members/:userId — Remove member from group. */
documentPermissions.delete('/permissions/groups/:id/members/:userId', authMiddleware, async (c) => {
  const groupId = c.req.param('id');
  const userId = c.req.param('userId');

  await removeUserFromGroup(groupId, userId);
  return c.json({ removed: true, groupId, userId });
});

/** DELETE /v1/permissions/groups/:id — Delete permission group. */
documentPermissions.delete('/permissions/groups/:id', authMiddleware, async (c) => {
  const groupId = c.req.param('id');
  await deletePermissionGroup(groupId);
  return c.json({ deleted: true, groupId });
});

/** GET /v1/permissions/filter — Get permission filter for vector search. */
documentPermissions.get('/permissions/filter', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const filter = await getPermissionFilter(user.id, user.orgId, user.role);
  return c.json({ filter });
});

/** GET /v1/permissions/accessible — Get list of accessible document IDs. */
documentPermissions.get('/permissions/accessible', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const limit = parseInt(c.req.query('limit') || '1000');

  const documentIds = await getAccessibleDocumentIds(user.id, user.orgId, user.role, limit);
  return c.json({ documentIds, count: documentIds.length });
});

/** POST /v1/documents/:id/permissions/sync — Sync permissions from external source. */
documentPermissions.post('/documents/:id/permissions/sync', authMiddleware, async (c) => {
  const documentId = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const { permissions, sourceSystem } = await c.req.json<{
    permissions: Array<{
      type: 'user' | 'group' | 'role';
      id: string;
      permission: DocumentPermissionLevel;
    }>;
    sourceSystem: string;
  }>();

  const canManage = await hasPermission(user.id, documentId, 'admin', user.orgId, user.role);
  if (!canManage) {
    return c.json({ error: 'Admin permission required' }, 403);
  }

  if (!Array.isArray(permissions) || !sourceSystem) {
    return c.json({ error: 'permissions array and sourceSystem are required' }, 400);
  }

  const result = await syncExternalPermissions(documentId, permissions, sourceSystem);
  return c.json({ synced: true, ...result });
});

/** POST /v1/documents/bulk/permissions — Bulk grant permission to multiple documents. */
documentPermissions.post('/documents/bulk/permissions', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string; orgId?: string; role?: string };
  const { documentIds, principalType, principalId, permission } = await c.req.json<{
    documentIds: string[];
    principalType: PrincipalType;
    principalId: string;
    permission: DocumentPermissionLevel;
  }>();

  if (!Array.isArray(documentIds) || documentIds.length === 0) {
    return c.json({ error: 'documentIds array is required' }, 400);
  }

  if (!principalType || !principalId || !permission) {
    return c.json({ error: 'principalType, principalId, and permission are required' }, 400);
  }

  const results: { documentId: string; success: boolean; error?: string }[] = [];

  for (const documentId of documentIds) {
    try {
      const canManage = await hasPermission(user.id, documentId, 'admin', user.orgId, user.role);
      if (canManage) {
        await grantPermission(documentId, principalType, principalId, permission, user.id);
        results.push({ documentId, success: true });
      } else {
        results.push({ documentId, success: false, error: 'No admin permission' });
      }
    } catch (e) {
      results.push({ documentId, success: false, error: (e as Error).message });
    }
  }

  const successCount = results.filter((r) => r.success).length;
  return c.json({ processed: results.length, successful: successCount, results });
});

export default documentPermissions;
