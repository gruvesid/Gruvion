import { randomBytes, createCipheriv, createDecipheriv, scrypt } from 'crypto';
import { promisify } from 'util';
import { getDb } from '../database';
import type { StoredCredential, DecryptedCredential, AuthType } from './types';

const scryptAsync = promisify(scrypt);

const ALGORITHM = 'aes-256-gcm';
const KEY_LENGTH = 32;
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 32;

function getEncryptionKey(): string {
  const key = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (!key) {
    console.warn('CREDENTIAL_ENCRYPTION_KEY not set. Using fallback key for development.');
    return 'gruveon-dev-credential-key-change-in-production';
  }
  return key;
}

async function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return (await scryptAsync(password, salt, KEY_LENGTH)) as Buffer;
}

export async function encryptCredential(data: Record<string, unknown>): Promise<{ encrypted: string; iv: string }> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await deriveKey(getEncryptionKey(), salt);
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  const jsonData = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(jsonData, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const combined = Buffer.concat([salt, authTag, encrypted]);

  return {
    encrypted: combined.toString('base64'),
    iv: iv.toString('base64'),
  };
}

export async function decryptCredential(encrypted: string, iv: string): Promise<Record<string, unknown>> {
  const combined = Buffer.from(encrypted, 'base64');
  const ivBuffer = Buffer.from(iv, 'base64');

  const salt = combined.subarray(0, SALT_LENGTH);
  const authTag = combined.subarray(SALT_LENGTH, SALT_LENGTH + AUTH_TAG_LENGTH);
  const encryptedData = combined.subarray(SALT_LENGTH + AUTH_TAG_LENGTH);

  const key = await deriveKey(getEncryptionKey(), salt);

  const decipher = createDecipheriv(ALGORITHM, key, ivBuffer, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encryptedData), decipher.final()]);

  return JSON.parse(decrypted.toString('utf8'));
}

export async function createCredential(
  userId: string,
  connectorId: string,
  name: string,
  authType: AuthType,
  data: Record<string, unknown>,
  orgId?: string
): Promise<StoredCredential> {
  const db = getDb();
  const { encrypted, iv } = await encryptCredential(data);

  const id = randomBytes(16).toString('hex');
  const now = new Date().toISOString();

  let accessTokenExpiry: string | undefined;
  let refreshTokenExpiry: string | undefined;

  if (data.expires_in && typeof data.expires_in === 'number') {
    accessTokenExpiry = new Date(Date.now() + data.expires_in * 1000).toISOString();
  }

  db.prepare(`
    INSERT INTO gruveon_credentials (id, user_id, org_id, connector_id, name, auth_type, encrypted_data, iv, access_token_expiry, refresh_token_expiry, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, userId, orgId || null, connectorId, name, authType, encrypted, iv, accessTokenExpiry || null, refreshTokenExpiry || null, now, now);

  return {
    id,
    userId,
    orgId,
    connectorId,
    name,
    authType,
    encryptedData: encrypted,
    iv,
    accessTokenExpiry,
    refreshTokenExpiry,
    createdAt: now,
    updatedAt: now,
  };
}

export async function getCredential(id: string, userId: string): Promise<DecryptedCredential | null> {
  const db = getDb();

  const row = db.prepare(`
    SELECT id, connector_id, auth_type, encrypted_data, iv, user_id, org_id
    FROM gruveon_credentials
    WHERE id = ? AND user_id = ?
  `).get(id, userId) as {
    id: string;
    connector_id: string;
    auth_type: AuthType;
    encrypted_data: string;
    iv: string;
    user_id: string;
    org_id: string | null;
  } | undefined;

  if (!row) return null;

  const data = await decryptCredential(row.encrypted_data, row.iv);

  return {
    id: row.id,
    connectorId: row.connector_id,
    authType: row.auth_type,
    data: data as DecryptedCredential['data'],
  };
}

export async function getCredentialsByConnector(
  connectorId: string,
  userId: string,
  orgId?: string
): Promise<Array<Omit<StoredCredential, 'encryptedData' | 'iv'>>> {
  const db = getDb();

  const rows = db.prepare(`
    SELECT id, user_id, org_id, connector_id, name, auth_type, access_token_expiry, refresh_token_expiry, created_at, updated_at
    FROM gruveon_credentials
    WHERE connector_id = ? AND (user_id = ? OR org_id = ?)
    ORDER BY created_at DESC
  `).all(connectorId, userId, orgId || null) as Array<{
    id: string;
    user_id: string;
    org_id: string | null;
    connector_id: string;
    name: string;
    auth_type: AuthType;
    access_token_expiry: string | null;
    refresh_token_expiry: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    orgId: row.org_id || undefined,
    connectorId: row.connector_id,
    name: row.name,
    authType: row.auth_type as AuthType,
    accessTokenExpiry: row.access_token_expiry || undefined,
    refreshTokenExpiry: row.refresh_token_expiry || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function updateCredential(
  id: string,
  userId: string,
  updates: { name?: string; data?: Record<string, unknown> }
): Promise<boolean> {
  const db = getDb();
  const now = new Date().toISOString();

  if (updates.data) {
    const { encrypted, iv } = await encryptCredential(updates.data);

    let accessTokenExpiry: string | undefined;
    if (updates.data.expires_in && typeof updates.data.expires_in === 'number') {
      accessTokenExpiry = new Date(Date.now() + updates.data.expires_in * 1000).toISOString();
    }

    const result = db.prepare(`
      UPDATE gruveon_credentials
      SET name = COALESCE(?, name), encrypted_data = ?, iv = ?, access_token_expiry = COALESCE(?, access_token_expiry), updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(updates.name || null, encrypted, iv, accessTokenExpiry || null, now, id, userId);

    return result.changes > 0;
  }

  if (updates.name) {
    const result = db.prepare(`
      UPDATE gruveon_credentials
      SET name = ?, updated_at = ?
      WHERE id = ? AND user_id = ?
    `).run(updates.name, now, id, userId);

    return result.changes > 0;
  }

  return false;
}

export async function deleteCredential(id: string, userId: string): Promise<boolean> {
  const db = getDb();

  const result = db.prepare(`
    DELETE FROM gruveon_credentials
    WHERE id = ? AND user_id = ?
  `).run(id, userId);

  return result.changes > 0;
}

export async function listCredentials(
  userId: string,
  orgId?: string
): Promise<Array<Omit<StoredCredential, 'encryptedData' | 'iv'>>> {
  const db = getDb();

  const rows = db.prepare(`
    SELECT id, user_id, org_id, connector_id, name, auth_type, access_token_expiry, refresh_token_expiry, created_at, updated_at
    FROM gruveon_credentials
    WHERE user_id = ? OR org_id = ?
    ORDER BY created_at DESC
  `).all(userId, orgId || null) as Array<{
    id: string;
    user_id: string;
    org_id: string | null;
    connector_id: string;
    name: string;
    auth_type: AuthType;
    access_token_expiry: string | null;
    refresh_token_expiry: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    userId: row.user_id,
    orgId: row.org_id || undefined,
    connectorId: row.connector_id,
    name: row.name,
    authType: row.auth_type as AuthType,
    accessTokenExpiry: row.access_token_expiry || undefined,
    refreshTokenExpiry: row.refresh_token_expiry || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export function isTokenExpired(expiry?: string): boolean {
  if (!expiry) return false;
  return new Date(expiry) <= new Date();
}

export async function refreshOAuth2Token(
  credentialId: string,
  userId: string,
  tokenUrl: string,
  clientId: string,
  clientSecret: string
): Promise<DecryptedCredential | null> {
  const credential = await getCredential(credentialId, userId);
  if (!credential || !credential.data.refreshToken) {
    return null;
  }

  try {
    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: credential.data.refreshToken as string,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });

    if (!response.ok) {
      console.error('Failed to refresh token:', await response.text());
      return null;
    }

    const tokenData = await response.json();

    const updatedData = {
      ...credential.data,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || credential.data.refreshToken,
      expires_in: tokenData.expires_in,
    };

    await updateCredential(credentialId, userId, { data: updatedData });

    return {
      ...credential,
      data: updatedData,
    };
  } catch (error) {
    console.error('Error refreshing OAuth2 token:', error);
    return null;
  }
}
