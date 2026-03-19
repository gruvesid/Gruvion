import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { query } from './database';

export type ApiKeyEnvironment = 'live' | 'test';

export interface ApiKeyRow {
  id: string;
  org_id: string;
  created_by: string;
  name: string;
  key_hash: string;
  key_prefix: string;
  environment: string;
  scopes: string;
  allowed_ips: string | null;
  rate_limit: number;
  last_used_at: string | null;
  expires_at: string | null;
  is_active: number;
  created_at: string;
}

const KEY_PREFIX_LENGTH = 16;

/**
 * Generate a new API key. Raw key is returned only once.
 */
export function generateApiKey(environment: ApiKeyEnvironment): { raw: string; hash: string; prefix: string } {
  const random = randomBytes(48).toString('base64url');
  const raw = `gvn_${environment}_${random}`;
  const hash = bcrypt.hashSync(raw, 10);
  const prefix = raw.substring(0, KEY_PREFIX_LENGTH);
  return { raw, hash, prefix };
}

/**
 * Validate a raw API key. Returns keyId, orgId, scopes, rateLimit, createdBy if valid; null otherwise.
 * Updates last_used_at on success.
 */
export async function validateApiKey(rawKey: string): Promise<{ keyId: string; orgId: string; scopes: string[]; rateLimit: number; createdBy: string } | null> {
  if (!rawKey || typeof rawKey !== 'string') return null;
  const prefix = rawKey.substring(0, KEY_PREFIX_LENGTH);
  if (prefix.length < KEY_PREFIX_LENGTH) return null;

  const result = await query(
    'SELECT id, org_id, created_by, key_hash, scopes, rate_limit, expires_at FROM api_keys WHERE key_prefix = ? AND is_active = 1',
    [prefix]
  );
  const rows = result.rows as Array<{ id: string; org_id: string; created_by: string; key_hash: string; scopes: string; rate_limit?: number; expires_at: string | null }>;
  for (const row of rows) {
    if (row.expires_at && new Date(row.expires_at) < new Date()) continue;
    const match = await bcrypt.compare(rawKey, row.key_hash);
    if (match) {
      await query(
        "UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?",
        [row.id]
      );
      let scopes: string[] = [];
      try {
        scopes = JSON.parse(row.scopes || '[]');
      } catch {}
      const rateLimit = typeof row.rate_limit === 'number' ? row.rate_limit : 1000;
      return { keyId: row.id, orgId: row.org_id, scopes: Array.isArray(scopes) ? scopes : [], rateLimit, createdBy: row.created_by };
    }
  }
  return null;
}

/**
 * List API keys for an org (user must have access to org via getOrgById).
 * Returns safe fields only (no key_hash).
 */
export async function listApiKeys(orgId: string): Promise<ApiKeyRow[]> {
  const result = await query(
    'SELECT id, org_id, created_by, name, key_prefix, environment, scopes, rate_limit, last_used_at, expires_at, is_active, created_at FROM api_keys WHERE org_id = ? ORDER BY created_at DESC',
    [orgId]
  );
  return (result.rows as ApiKeyRow[]) || [];
}

/**
 * Create a new API key for an org. Returns the key row and the raw key (shown once).
 */
export async function createApiKey(params: {
  orgId: string;
  userId: string;
  name: string;
  environment?: ApiKeyEnvironment;
  scopes?: string[];
  expiresAt?: string | null;
}): Promise<{ key: ApiKeyRow; rawKey: string }> {
  const id = randomBytes(16).toString('hex').toLowerCase();
  const environment = params.environment === 'test' ? 'test' : 'live';
  const { raw, hash, prefix } = generateApiKey(environment);
  const scopesJson = JSON.stringify(params.scopes ?? []);
  await query(
    `INSERT INTO api_keys (id, org_id, created_by, name, key_hash, key_prefix, environment, scopes, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, params.orgId, params.userId, params.name.trim(), hash, prefix, environment, scopesJson, params.expiresAt ?? null]
  );
  const row = await query('SELECT * FROM api_keys WHERE id = ?', [id]);
  return { key: row.rows[0] as ApiKeyRow, rawKey: raw };
}

/**
 * Revoke an API key (set is_active = 0). Returns true if a row was updated.
 */
export async function revokeApiKey(keyId: string, orgId: string): Promise<boolean> {
  const result = await query(
    'UPDATE api_keys SET is_active = 0 WHERE id = ? AND org_id = ?',
    [keyId, orgId]
  );
  return (result.rowCount ?? 0) > 0;
}

/**
 * Get usage log entries for a key (for settings UI). User must have access to the key's org.
 */
export async function getApiKeyUsage(keyId: string, orgId: string, limit = 50): Promise<Array<Record<string, unknown>>> {
  const result = await query(
    `SELECT id, key_id, endpoint, method, status_code, tokens_used, latency_ms, ip_address, error_code, created_at
     FROM api_key_usage_log WHERE key_id = ? AND org_id = ? ORDER BY created_at DESC LIMIT ?`,
    [keyId, orgId, limit]
  );
  return (result.rows as Array<Record<string, unknown>>) || [];
}
