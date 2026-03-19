import { randomBytes, randomUUID } from 'crypto';
import { query } from './database';

const ACTIVATION_EXPIRY_HOURS = 72;

/** Create a trial request (Ask for Trial). Each email can only request once. */
export async function createTrialRequest(data: { email: string; name: string; company?: string }) {
  const email = data.email.toLowerCase().trim();

  // Check if user already has an active account
  const existingUser = await query(
    `SELECT id, email_verified FROM users WHERE LOWER(email) = LOWER($1)`,
    [email]
  );
  if (existingUser.rows.length > 0) {
    const u = existingUser.rows[0] as { id: string; email_verified: number };
    if (u.email_verified) {
      return { status: 'exists', message: 'An account already exists for this email. Please sign in or use Forgot Password to reset your credentials.' };
    }
  }

  const existing = await query('SELECT id, status FROM trial_requests WHERE email = $1', [email]);
  if (existing.rows.length > 0) {
    const row = existing.rows[0] as { id: string; status: string };
    if (row.status === 'pending') {
      return { id: row.id, status: 'pending', message: 'Your trial request is already under review. We will email you within 1–2 business days.' };
    }
    if (row.status === 'approved') {
      return { id: row.id, status: 'approved', message: 'Your trial has already been approved. Check your email for the activation link, or sign in if you have already set your password.' };
    }
    if (row.status === 'rejected') {
      return { id: row.id, status: 'rejected', message: 'A trial request for this email was previously reviewed and was not approved. Please contact support if you believe this is an error.' };
    }
  }

  const id = randomUUID();
  await query(
    `INSERT INTO trial_requests (id, email, name, company, status) VALUES ($1, $2, $3, $4, 'pending')`,
    [id, email, data.name.trim(), data.company?.trim() || null]
  );

  return { id, status: 'pending', message: 'Trial request submitted. We will review and email you within 1–2 business days.' };
}

/** Generate activation token for approved trial. */
function generateActivationToken(): string {
  return randomBytes(32).toString('hex');
}

/** Approve trial request, create user (no password), send activation email. */
export async function approveTrialRequest(
  trialRequestId: string,
  adminUserId: string,
  trialDays: number = 30
): Promise<{ userId: string; activationToken: string; activationUrl: string } | null> {
  const trial = await query(
    'SELECT id, email, name FROM trial_requests WHERE id = $1 AND status = $2',
    [trialRequestId, 'pending']
  );
  if (!trial.rows[0]) return null;

  const row = trial.rows[0] as { id: string; email: string; name: string };
  const token = generateActivationToken();
  const expiresAt = new Date(Date.now() + ACTIVATION_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();
  const trialEndsAt = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000).toISOString();

  // Check if user already exists
  const existingUser = await query('SELECT id FROM users WHERE email = $1', [row.email]);
  let userId: string;

  if (existingUser.rows.length > 0) {
    userId = (existingUser.rows[0] as any).id;
    await query(
      `UPDATE users SET approval_status = 'approved', plan = 'trial', trial_ends_at = $1, approved_by = $2, approved_at = datetime('now'), updated_at = datetime('now') WHERE id = $3`,
      [trialEndsAt, adminUserId, userId]
    );
  } else {
    const insertUser = await query(
      `INSERT INTO users (email, name, plan, approval_status, trial_ends_at, approved_by, approved_at, email_verified)
       VALUES ($1, $2, 'trial', 'approved', $3, $4, datetime('now'), 0)
       RETURNING id`,
      [row.email, row.name, trialEndsAt, adminUserId]
    );
    userId = (insertUser.rows[0] as any).id;
  }

  await query(
    `UPDATE trial_requests SET status = 'approved', activation_token = $1, activation_expires_at = $2, approved_by = $3, approved_at = datetime('now') WHERE id = $4`,
    [token, expiresAt, adminUserId, trialRequestId]
  );

  const appUrl = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001';
  const activationUrl = `${appUrl}/activate?token=${token}`;

  return { userId, activationToken: token, activationUrl };
}

/** Consume activation token, set password, activate account. */
export async function activateAccount(token: string, password: string): Promise<{ success: boolean; error?: string }> {
  const trial = await query(
    'SELECT id, email, name, activation_expires_at FROM trial_requests WHERE activation_token = $1 AND status = $2',
    [token, 'approved']
  );
  if (!trial.rows[0]) {
    return { success: false, error: 'Invalid or expired activation link. Request a new trial or contact support.' };
  }

  const row = trial.rows[0] as { id: string; email: string; name: string; activation_expires_at: string };
  if (new Date(row.activation_expires_at) < new Date()) {
    return { success: false, error: 'Activation link has expired. Contact support for a new link.' };
  }

  const bcrypt = require('bcryptjs');
  const passwordHash = await bcrypt.hash(password, 10);

  await query(
    `UPDATE users SET password_hash = $1, email_verified = 1, is_active = 1, updated_at = datetime('now') WHERE email = $2`,
    [passwordHash, row.email]
  );

  await query(
    `UPDATE trial_requests SET activation_token = NULL, activation_expires_at = NULL WHERE id = $1`,
    [row.id]
  );

  return { success: true };
}

/** Get trial request by activation token (for activate page). */
export async function getTrialByToken(token: string) {
  const result = await query(
    'SELECT email, name, activation_expires_at FROM trial_requests WHERE activation_token = $1 AND status = $2',
    [token, 'approved']
  );
  return result.rows[0] || null;
}
