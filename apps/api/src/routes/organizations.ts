import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import {
  ensurePersonalOrgForUser,
  getOrgsForUser,
  getOrgByIdForUser,
  createOrganization,
  getOrgMembers,
  updateOrganization,
  createInvite,
  listInvites,
  getInviteByToken,
  acceptInvite,
  revokeInvite,
  updateMemberRole,
  removeMember,
  listTeams,
  createTeam,
  getTeamById,
  updateTeam,
  deleteTeam,
  listTeamMembers,
  addTeamMember,
  removeTeamMember,
} from '../services/organization';

const organizations = new Hono();

/** GET /v1/organizations — List orgs for current user. Ensures personal org exists. */
organizations.get('/organizations', authMiddleware, async (c) => {
  const user = c.get('user');
  await ensurePersonalOrgForUser(user.id, user.name);
  const orgs = await getOrgsForUser(user.id);
  return c.json({
    organizations: orgs.map((o) => ({
      id: o.id,
      name: o.name,
      slug: o.slug,
      plan: o.plan,
      role: o.role,
      createdAt: o.created_at,
    })),
  });
});

/** GET /v1/organizations/:id — Get one org (must be member). */
organizations.get('/organizations/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  return c.json({
    id: org.id,
    name: org.name,
    slug: org.slug,
    plan: org.plan,
    role: org.role,
    createdAt: org.created_at,
    updatedAt: org.updated_at,
  });
});

/** POST /v1/organizations — Create org (user becomes admin). */
organizations.post('/organizations', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { name, slug } = body;
  if (!name || typeof name !== 'string' || !name.trim()) {
    return c.json({ error: 'name is required' }, 400);
  }
  const org = await createOrganization(user.id, { name: name.trim(), slug });
  return c.json({
    organization: {
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      createdAt: org.created_at,
    },
  });
});

/** PATCH /v1/organizations/:id — Update org (admin only). */
organizations.patch('/organizations/:id', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const body = await c.req.json().catch(() => ({}));
  const { name, slug } = body;
  await updateOrganization(id, {
    name: name !== undefined ? String(name).trim() : undefined,
    slug: slug !== undefined ? String(slug).trim() : undefined,
  });
  const updated = await getOrgByIdForUser(id, user.id);
  return c.json({
    organization: updated
      ? {
          id: updated.id,
          name: updated.name,
          slug: updated.slug,
          plan: updated.plan,
          updatedAt: updated.updated_at,
        }
      : null,
  });
});

/** GET /v1/organizations/:id/members — List members (any org member). */
organizations.get('/organizations/:id/members', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);

  const members = await getOrgMembers(id);
  return c.json({
    members: members.map((m) => ({
      id: m.id,
      userId: m.user_id,
      role: m.role,
      joinedAt: m.joined_at,
    })),
  });
});

// ─── Invites (admin only for create/list/revoke) ───

/** GET /v1/invites/:token — Get invite by token (public, for accept page). */
organizations.get('/invites/:token', async (c) => {
  const token = c.req.param('token');
  const invite = await getInviteByToken(token);
  if (!invite) return c.json({ error: 'Invite not found or expired' }, 404);
  return c.json({
    invite: {
      id: invite.id,
      orgId: invite.org_id,
      orgName: invite.orgName,
      email: invite.email,
      role: invite.role,
      expiresAt: invite.expires_at,
    },
  });
});

/** POST /v1/invites/accept — Accept invite (auth required). */
organizations.post('/invites/accept', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const token = body.token;
  if (!token || typeof token !== 'string') return c.json({ error: 'token is required' }, 400);
  const result = await acceptInvite(token.trim(), user.id);
  if (!result) return c.json({ error: 'Invite not found or expired' }, 404);
  return c.json({ organizationId: result.orgId });
});

/** POST /v1/organizations/:id/invites — Create invite (admin). */
organizations.post('/organizations/:id/invites', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const body = await c.req.json().catch(() => ({}));
  const { email, role } = body;
  if (!email || typeof email !== 'string' || !email.trim()) return c.json({ error: 'email is required' }, 400);
  const invite = await createInvite(id, user.id, email.trim(), role === 'admin' ? 'admin' : role === 'viewer' ? 'viewer' : 'editor');
  return c.json({
    invite: {
      id: invite.id,
      orgId: invite.org_id,
      email: invite.email,
      role: invite.role,
      token: invite.token,
      expiresAt: invite.expires_at,
      createdAt: invite.created_at,
    },
  });
});

/** GET /v1/organizations/:id/invites — List pending invites (admin). */
organizations.get('/organizations/:id/invites', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const invites = await listInvites(id);
  return c.json({
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      token: i.token,
      invitedByName: i.invitedByName,
      expiresAt: i.expires_at,
      createdAt: i.created_at,
    })),
  });
});

/** DELETE /v1/organizations/:id/invites/:inviteId — Revoke invite (admin). */
organizations.delete('/organizations/:id/invites/:inviteId', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const inviteId = c.req.param('inviteId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const ok = await revokeInvite(inviteId, id);
  if (!ok) return c.json({ error: 'Invite not found or already accepted' }, 404);
  return c.json({ success: true });
});

// ─── Member management (admin only) ───

/** PATCH /v1/organizations/:id/members/:userId — Update member role (admin). */
organizations.patch('/organizations/:id/members/:userId', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);
  if (userId === user.id) return c.json({ error: 'Cannot change your own role' }, 400);

  const body = await c.req.json().catch(() => ({}));
  const role = body.role;
  if (!role || !['admin', 'editor', 'viewer'].includes(role)) return c.json({ error: 'role must be admin, editor, or viewer' }, 400);
  const ok = await updateMemberRole(id, userId, role);
  if (!ok) return c.json({ error: 'Member not found' }, 404);
  return c.json({ success: true });
});

/** DELETE /v1/organizations/:id/members/:userId — Remove member (admin). */
organizations.delete('/organizations/:id/members/:userId', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const userId = c.req.param('userId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);
  if (userId === user.id) return c.json({ error: 'Cannot remove yourself; transfer admin first' }, 400);

  const ok = await removeMember(id, userId);
  if (!ok) return c.json({ error: 'Member not found' }, 404);
  return c.json({ success: true });
});

// ─── Teams ───

/** GET /v1/organizations/:id/teams — List teams. */
organizations.get('/organizations/:id/teams', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);

  const teams = await listTeams(id);
  return c.json({
    teams: teams.map((t) => ({ id: t.id, orgId: t.org_id, name: t.name, createdAt: t.created_at })),
  });
});

/** POST /v1/organizations/:id/teams — Create team (admin). */
organizations.post('/organizations/:id/teams', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const body = await c.req.json().catch(() => ({}));
  const name = body.name;
  if (!name || typeof name !== 'string' || !name.trim()) return c.json({ error: 'name is required' }, 400);
  const team = await createTeam(id, name.trim());
  return c.json({ team: { id: team.id, orgId: team.org_id, name: team.name, createdAt: team.created_at } });
});

/** PATCH /v1/organizations/:id/teams/:teamId — Update team (admin). */
organizations.patch('/organizations/:id/teams/:teamId', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const teamId = c.req.param('teamId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const body = await c.req.json().catch(() => ({}));
  const name = body.name;
  if (!name || typeof name !== 'string' || !name.trim()) return c.json({ error: 'name is required' }, 400);
  const ok = await updateTeam(teamId, id, name.trim());
  if (!ok) return c.json({ error: 'Team not found' }, 404);
  return c.json({ success: true });
});

/** DELETE /v1/organizations/:id/teams/:teamId — Delete team (admin). */
organizations.delete('/organizations/:id/teams/:teamId', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const teamId = c.req.param('teamId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const ok = await deleteTeam(teamId, id);
  if (!ok) return c.json({ error: 'Team not found' }, 404);
  return c.json({ success: true });
});

/** GET /v1/organizations/:id/teams/:teamId/members — List team members. */
organizations.get('/organizations/:id/teams/:teamId/members', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const teamId = c.req.param('teamId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);

  const team = await getTeamById(teamId, id);
  if (!team) return c.json({ error: 'Team not found' }, 404);
  const members = await listTeamMembers(teamId);
  return c.json({ members: members.map((m) => ({ userId: m.user_id, role: m.role })) });
});

/** POST /v1/organizations/:id/teams/:teamId/members — Add team member (admin). */
organizations.post('/organizations/:id/teams/:teamId/members', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const teamId = c.req.param('teamId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const team = await getTeamById(teamId, id);
  if (!team) return c.json({ error: 'Team not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const userId = body.userId;
  if (!userId || typeof userId !== 'string') return c.json({ error: 'userId is required' }, 400);
  const ok = await addTeamMember(teamId, userId, body.role || 'member');
  if (!ok) return c.json({ error: 'Failed to add member' }, 500);
  return c.json({ success: true });
});

/** DELETE /v1/organizations/:id/teams/:teamId/members/:userId — Remove team member (admin). */
organizations.delete('/organizations/:id/teams/:teamId/members/:userId', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const teamId = c.req.param('teamId');
  const memberUserId = c.req.param('userId');
  const org = await getOrgByIdForUser(id, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);

  const team = await getTeamById(teamId, id);
  if (!team) return c.json({ error: 'Team not found' }, 404);
  const ok = await removeTeamMember(teamId, memberUserId);
  if (!ok) return c.json({ error: 'Member not found' }, 404);
  return c.json({ success: true });
});

export default organizations;
