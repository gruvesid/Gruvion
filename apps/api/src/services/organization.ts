import { randomBytes } from 'crypto';
import { query } from './database';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  plan: string;
  settings: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrgMember {
  id: string;
  org_id: string;
  user_id: string;
  role: string;
  joined_at: string;
}

export interface OrgInvite {
  id: string;
  org_id: string;
  email: string;
  role: string;
  token: string;
  invited_by: string;
  accepted: number;
  expires_at: string;
  created_at: string;
}

export interface Team {
  id: string;
  org_id: string;
  name: string;
  created_at: string;
}

/**
 * Ensure the user has a personal org (for migration / backward compat).
 * Creates one if missing: name "Personal", slug "personal-{userId slice}".
 * Returns the org id.
 */
export async function ensurePersonalOrgForUser(userId: string, userName?: string | null): Promise<string> {
  const existing = await query(
    'SELECT o.id FROM organizations o INNER JOIN org_members m ON m.org_id = o.id WHERE m.user_id = ? LIMIT 1',
    [userId]
  );
  if (existing.rows.length) return (existing.rows[0] as { id: string }).id;

  const id = randomBytes(12).toString('hex').toLowerCase();
  const slug = `personal-${id.slice(0, 8)}`;
  const name = userName ? `${userName}'s Workspace` : 'Personal';
  await query(
    `INSERT INTO organizations (id, name, slug, plan) VALUES (?, ?, ?, 'starter')`,
    [id, name, slug]
  );
  const memberId = randomBytes(12).toString('hex').toLowerCase();
  await query(
    `INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`,
    [memberId, id, userId]
  );
  return id;
}

/**
 * List organizations the user is a member of.
 */
export async function getOrgsForUser(userId: string): Promise<(Organization & { role: string })[]> {
  const result = await query(
    `SELECT o.id, o.name, o.slug, o.plan, o.settings, o.created_at, o.updated_at, m.role
     FROM organizations o
     INNER JOIN org_members m ON m.org_id = o.id
     WHERE m.user_id = ?
     ORDER BY o.created_at ASC`,
    [userId]
  );
  return (result.rows as (Organization & { role: string })[]) || [];
}

/**
 * Get organization by id if the user is a member.
 */
export async function getOrgByIdForUser(orgId: string, userId: string): Promise<(Organization & { role: string }) | null> {
  const result = await query(
    `SELECT o.id, o.name, o.slug, o.plan, o.settings, o.created_at, o.updated_at, m.role
     FROM organizations o
     INNER JOIN org_members m ON m.org_id = o.id
     WHERE o.id = ? AND m.user_id = ?`,
    [orgId, userId]
  );
  return (result.rows[0] as (Organization & { role: string })) || null;
}

/**
 * Create a new organization and add the user as admin.
 */
export async function createOrganization(userId: string, params: { name: string; slug?: string }): Promise<Organization> {
  const id = randomBytes(12).toString('hex').toLowerCase();
  const slug = (params.slug || params.name.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '')).slice(0, 64) || id.slice(0, 8);
  const existing = await query('SELECT id FROM organizations WHERE slug = ?', [slug]);
  const finalSlug = existing.rows.length ? `${slug}-${id.slice(0, 4)}` : slug;

  await query(
    `INSERT INTO organizations (id, name, slug, plan) VALUES (?, ?, ?, 'starter')`,
    [id, params.name.trim(), finalSlug]
  );
  const memberId = randomBytes(12).toString('hex').toLowerCase();
  await query(
    `INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, 'admin')`,
    [memberId, id, userId]
  );

  const row = await query('SELECT * FROM organizations WHERE id = ?', [id]);
  return row.rows[0] as Organization;
}

/**
 * List members of an org (user must be a member).
 */
export async function getOrgMembers(orgId: string): Promise<OrgMember[]> {
  const result = await query(
    'SELECT id, org_id, user_id, role, joined_at FROM org_members WHERE org_id = ? ORDER BY joined_at ASC',
    [orgId]
  );
  return (result.rows as OrgMember[]) || [];
}

/**
 * Update organization name/slug (caller must be admin).
 */
export async function updateOrganization(orgId: string, updates: { name?: string; slug?: string }): Promise<boolean> {
  if (!updates.name && !updates.slug) return true;
  const sets: string[] = [];
  const params: unknown[] = [];
  if (updates.name !== undefined) {
    sets.push('name = ?');
    params.push(updates.name.trim());
  }
  if (updates.slug !== undefined) {
    sets.push('slug = ?');
    params.push(updates.slug.trim().slice(0, 64));
  }
  sets.push("updated_at = datetime('now')");
  params.push(orgId);
  await query(`UPDATE organizations SET ${sets.join(', ')} WHERE id = ?`, params);
  return true;
}

// ─── Invites ───

const INVITE_EXPIRY_DAYS = 7;
const INVITE_TOKEN_BYTES = 24;

export async function createInvite(
  orgId: string,
  invitedByUserId: string,
  email: string,
  role: string = 'editor'
): Promise<OrgInvite> {
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + INVITE_EXPIRY_DAYS);
  const token = randomBytes(INVITE_TOKEN_BYTES).toString('hex').toLowerCase();
  const id = randomBytes(12).toString('hex').toLowerCase();
  await query(
    `INSERT INTO org_invites (id, org_id, email, role, token, invited_by, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [id, orgId, email.trim().toLowerCase(), role === 'admin' ? 'admin' : role === 'viewer' ? 'viewer' : 'editor', token, invitedByUserId, expiresAt.toISOString()]
  );
  const row = await query('SELECT * FROM org_invites WHERE id = ?', [id]);
  return row.rows[0] as OrgInvite;
}

export async function listInvites(orgId: string): Promise<(OrgInvite & { invitedByName?: string })[]> {
  const result = await query(
    `SELECT i.*, u.name as invited_by_name FROM org_invites i
     LEFT JOIN users u ON u.id = i.invited_by
     WHERE i.org_id = ? AND i.accepted = 0 AND i.expires_at > datetime('now')
     ORDER BY i.created_at DESC`,
    [orgId]
  );
  return (result.rows as any[]).map((r) => {
    const { invited_by_name, ...inv } = r;
    return { ...inv, invitedByName: invited_by_name };
  });
}

export async function getInviteByToken(token: string): Promise<(OrgInvite & { orgName?: string }) | null> {
  const result = await query(
    `SELECT i.*, o.name as org_name FROM org_invites i
     INNER JOIN organizations o ON o.id = i.org_id
     WHERE i.token = ? AND i.accepted = 0 AND i.expires_at > datetime('now')`,
    [token]
  );
  const row = result.rows[0] as any;
  if (!row) return null;
  const { org_name, ...inv } = row;
  return { ...inv, orgName: org_name };
}

export async function acceptInvite(token: string, userId: string): Promise<{ orgId: string } | null> {
  const invite = await getInviteByToken(token);
  if (!invite) return null;
  const existing = await query(
    'SELECT id FROM org_members WHERE org_id = ? AND user_id = ?',
    [invite.org_id, userId]
  );
  if (existing.rows.length) {
    await query('UPDATE org_invites SET accepted = 1 WHERE id = ?', [invite.id]);
    return { orgId: invite.org_id };
  }
  const memberId = randomBytes(12).toString('hex').toLowerCase();
  await query(
    `INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, ?)`,
    [memberId, invite.org_id, userId, invite.role]
  );
  await query('UPDATE org_invites SET accepted = 1 WHERE id = ?', [invite.id]);
  return { orgId: invite.org_id };
}

export async function revokeInvite(inviteId: string, orgId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM org_invites WHERE id = ? AND org_id = ? AND accepted = 0', [inviteId, orgId]);
  return rowCount > 0;
}

// ─── Member management ───

export async function updateMemberRole(orgId: string, userId: string, newRole: string): Promise<boolean> {
  const role = newRole === 'admin' ? 'admin' : newRole === 'viewer' ? 'viewer' : 'editor';
  const { rowCount } = await query(
    'UPDATE org_members SET role = ? WHERE org_id = ? AND user_id = ?',
    [role, orgId, userId]
  );
  return rowCount > 0;
}

export async function removeMember(orgId: string, userId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM org_members WHERE org_id = ? AND user_id = ?', [orgId, userId]);
  return rowCount > 0;
}

export async function getMember(orgId: string, userId: string): Promise<OrgMember | null> {
  const result = await query(
    'SELECT id, org_id, user_id, role, joined_at FROM org_members WHERE org_id = ? AND user_id = ?',
    [orgId, userId]
  );
  return (result.rows[0] as OrgMember) || null;
}

/** Ensure user is a member of the org; add as editor if not. Returns true if already member or added. */
export async function ensureOrgMember(orgId: string, userId: string, role: string = 'editor'): Promise<void> {
  const existing = await query('SELECT id FROM org_members WHERE org_id = ? AND user_id = ?', [orgId, userId]);
  if (existing.rows.length) return;
  const memberId = randomBytes(12).toString('hex').toLowerCase();
  const safeRole = role === 'admin' ? 'admin' : role === 'viewer' ? 'viewer' : 'editor';
  await query(
    'INSERT INTO org_members (id, org_id, user_id, role) VALUES (?, ?, ?, ?)',
    [memberId, orgId, userId, safeRole]
  );
}

// ─── Teams ───

export async function listTeams(orgId: string): Promise<Team[]> {
  const result = await query(
    'SELECT id, org_id, name, created_at FROM teams WHERE org_id = ? ORDER BY name',
    [orgId]
  );
  return result.rows as Team[];
}

export async function createTeam(orgId: string, name: string): Promise<Team> {
  const id = randomBytes(12).toString('hex').toLowerCase();
  await query('INSERT INTO teams (id, org_id, name) VALUES (?, ?, ?)', [id, orgId, name.trim()]);
  const row = await query('SELECT * FROM teams WHERE id = ?', [id]);
  return row.rows[0] as Team;
}

export async function getTeamById(teamId: string, orgId: string): Promise<Team | null> {
  const result = await query('SELECT * FROM teams WHERE id = ? AND org_id = ?', [teamId, orgId]);
  return (result.rows[0] as Team) || null;
}

export async function updateTeam(teamId: string, orgId: string, name: string): Promise<boolean> {
  const { rowCount } = await query('UPDATE teams SET name = ? WHERE id = ? AND org_id = ?', [name.trim(), teamId, orgId]);
  return rowCount > 0;
}

export async function deleteTeam(teamId: string, orgId: string): Promise<boolean> {
  await query('DELETE FROM team_members WHERE team_id = ?', [teamId]);
  const { rowCount } = await query('DELETE FROM teams WHERE id = ? AND org_id = ?', [teamId, orgId]);
  return rowCount > 0;
}

export async function listTeamMembers(teamId: string): Promise<{ user_id: string; role: string }[]> {
  const result = await query(
    'SELECT user_id, role FROM team_members WHERE team_id = ?',
    [teamId]
  );
  return result.rows as { user_id: string; role: string }[];
}

export async function addTeamMember(teamId: string, userId: string, role: string = 'member'): Promise<boolean> {
  try {
    await query(
      'INSERT OR REPLACE INTO team_members (team_id, user_id, role) VALUES (?, ?, ?)',
      [teamId, userId, role]
    );
    return true;
  } catch {
    return false;
  }
}

export async function removeTeamMember(teamId: string, userId: string): Promise<boolean> {
  const { rowCount } = await query('DELETE FROM team_members WHERE team_id = ? AND user_id = ?', [teamId, userId]);
  return rowCount > 0;
}
