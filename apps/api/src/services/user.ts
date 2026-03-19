import { randomUUID } from 'crypto';
import { query } from './database';

export interface UserRow {
  id: string;
  email: string;
  name: string;
  avatar_url: string | null;
  google_id: string | null;
  plan: string;
  role: string;
  approval_status: string;
  password_hash: string | null;
  is_active: boolean | number;
  email_verified: boolean | number;
  created_at: string;
  last_login_at: string | null;
}

// ─── Public Functions (always use SQL — works with PG or SQLite) ───

export async function getUserById(id: string) {
  const result = await query(
    `SELECT id, email, name, avatar_url, plan, role, approval_status, trial_ends_at, features, preferences, is_active, email_verified, created_at, last_login_at
     FROM users WHERE id = $1`,
    [id]
  );
  return result.rows[0] || null;
}

export async function updateUserPreferences(userId: string, preferences: Record<string, unknown>) {
  await query(
    `UPDATE users SET preferences = $1, updated_at = NOW() WHERE id = $2`,
    [JSON.stringify(preferences), userId]
  );
}

export async function getUserByEmail(email: string) {
  const result = await query(
    `SELECT id, email, name, avatar_url, plan, role, approval_status, is_active, email_verified, created_at, last_login_at
     FROM users WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  return result.rows[0] || null;
}

export async function getUserByGoogleId(googleId: string) {
  const result = await query(
    `SELECT id, email, name, avatar_url, plan, role, approval_status, is_active, email_verified, created_at, last_login_at
     FROM users WHERE google_id = $1`,
    [googleId]
  );
  return result.rows[0] || null;
}

export async function createOrUpdateUser(data: {
  email: string;
  name: string;
  avatarUrl?: string;
  googleId: string;
}) {
  const result = await query(
    `INSERT INTO users (email, name, avatar_url, google_id, last_login_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (email) DO UPDATE SET
       name = COALESCE(EXCLUDED.name, users.name),
       avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
       google_id = COALESCE(EXCLUDED.google_id, users.google_id),
       last_login_at = NOW(),
       updated_at = NOW()
     RETURNING id, email, name, role, approval_status`,
    [data.email, data.name, data.avatarUrl || null, data.googleId]
  );
  return result.rows[0];
}

export async function createUserWithPassword(data: {
  email: string;
  name: string;
  passwordHash: string;
}) {
  const result = await query(
    `INSERT INTO users (email, name, password_hash, email_verified)
     VALUES ($1, $2, $3, 0)
     RETURNING id, email, name, role, approval_status`,
    [data.email, data.name, data.passwordHash]
  );
  return result.rows[0];
}

export async function getUserByEmailWithPassword(email: string) {
  const result = await query(
    `SELECT id, email, name, password_hash, plan, role, approval_status, trial_ends_at, features, is_active, email_verified, created_at, last_login_at
     FROM users WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  return result.rows[0] || null;
}

export async function updateLastLogin(userId: string) {
  await query(
    `UPDATE users SET last_login_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [userId]
  );
}

export async function getUserOrgs(userId: string) {
  const result = await query(
    `SELECT id, org_id, org_name, instance_url, connection_status,
            metadata_status, last_sync_at, created_at
     FROM salesforce_orgs
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId]
  );

  return result.rows.map((row: any) => ({
    id: row.id,
    orgId: row.org_id,
    orgName: row.org_name,
    instanceUrl: row.instance_url,
    connectionStatus: row.connection_status,
    metadataStatus: row.metadata_status,
    lastSyncAt: row.last_sync_at,
    createdAt: row.created_at,
  }));
}

export async function verifyUserEmail(email: string) {
  await query(
    `UPDATE users SET email_verified = 1, updated_at = NOW() WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
}

export async function updateUserPassword(email: string, passwordHash: string) {
  await query(
    `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE LOWER(email) = LOWER($2)`,
    [passwordHash, email]
  );
}
