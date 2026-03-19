import { query } from './database';
import { encrypt, decrypt } from '../utils/encryption';
import { getDefaultVectorConfig, getDefaultOrFirstVectorConfig } from './vector-config';

export type ConnectorCategory = 'llm' | 'vector' | 'data';

export const LLM_TYPES = ['openai', 'anthropic', 'azure_openai', 'gemini', 'mistral', 'ollama', 'cohere'] as const;
export const VECTOR_TYPES = ['qdrant', 'pinecone', 'weaviate'] as const;
export const DATA_TYPES = ['jira', 'github'] as const;

export interface ConnectorRecord {
  id: string;
  user_id: string;
  org_id?: string | null;
  name: string;
  type: string;
  category: string;
  status: string;
  last_tested: string | null;
  is_default: number;
  created_at: string;
  updated_at: string;
}

/** Config shape for LLM connectors (stored encrypted in config JSON). */
export interface LLMConnectorConfig {
  api_key: string;
  model: string;
  embedding_model?: string;
}

/** Config shape for vector connectors (stored encrypted in config JSON). */
export interface VectorConnectorConfig {
  api_key: string;
  url?: string;
  collection_prefix?: string;
  embedding_model?: string;
  vector_size?: number;
}

/** Config shape for data connectors (jira, github, etc.). */
export interface DataConnectorConfig {
  url?: string;       // Jira: base URL (required for jira), GitHub: optional
  base_url?: string;  // GitHub Enterprise: base URL
  email?: string;     // Jira: account email
  api_token: string;  // Jira/GitHub: API token or PAT
}

function getCategory(type: string): ConnectorCategory {
  if (LLM_TYPES.includes(type as any)) return 'llm';
  if (VECTOR_TYPES.includes(type as any)) return 'vector';
  if (DATA_TYPES.includes(type as any)) return 'data';
  return 'llm'; // fallback
}

/** List all connectors for a user, optionally by category and org. */
export async function listConnectors(userId: string, category?: ConnectorCategory, orgId?: string | null): Promise<ConnectorRecord[]> {
  let sql = `SELECT id, user_id, org_id, name, type, category, status, last_tested, is_default, created_at, updated_at
             FROM connectors WHERE user_id = ?`;
  const params: unknown[] = [userId];
  if (orgId) {
    sql += ` AND (org_id = ? OR org_id IS NULL)`;
    params.push(orgId);
  }
  if (category) {
    sql += ` AND category = ?`;
    params.push(category);
  }
  sql += ` ORDER BY is_default DESC, created_at DESC`;
  const result = await query(sql, params);
  return (result.rows as ConnectorRecord[]) || [];
}

/** List connectors merged with legacy vector_configs so existing vector configs always show. */
export async function listConnectorsWithLegacy(userId: string, category?: ConnectorCategory, orgId?: string | null): Promise<ConnectorRecord[]> {
  // LLM configs are now fully in connectors — no legacy merge needed for them.
  return listConnectors(userId, category, orgId);
}

/** Get one connector by id (no decrypted config). */
export async function getConnectorById(id: string, userId: string): Promise<ConnectorRecord | null> {
  const result = await query(
    `SELECT id, user_id, org_id, name, type, category, status, last_tested, is_default, created_at, updated_at
     FROM connectors WHERE id = ? AND user_id = ?`,
    [id, userId]
  );
  return (result.rows[0] as ConnectorRecord) || null;
}

/** Get connector with decrypted config (for test or internal use). */
export async function getConnectorWithConfig(id: string, userId: string): Promise<(ConnectorRecord & { config: LLMConnectorConfig | VectorConnectorConfig }) | null> {
  const result = await query(
    `SELECT id, user_id, org_id, name, type, category, config, status, last_tested, is_default, created_at, updated_at
     FROM connectors WHERE id = ? AND user_id = ?`,
    [id, userId]
  );
  const row = result.rows[0] as any;
  if (!row) return null;
  try {
    row.config = JSON.parse(decrypt(row.config)) as LLMConnectorConfig | VectorConnectorConfig;
  } catch {
    row.config = {};
  }
  return row;
}

/** Create a new connector. Clears other defaults for same type if isDefault. Optional orgId for org-level sharing. */
export async function createConnector(
  userId: string,
  data: {
    name: string;
    type: string;
    config: LLMConnectorConfig | VectorConnectorConfig | DataConnectorConfig;
    isDefault?: boolean;
    orgId?: string | null;
  }
): Promise<ConnectorRecord> {
  const category = getCategory(data.type);
  const configEncrypted = encrypt(JSON.stringify(data.config));
  const orgId = data.orgId ?? null;

  const scopeUserId = userId;
  const scopeOrgCondition = orgId ? ` AND (org_id = ? OR org_id IS NULL)` : '';
  const scopeParams = orgId ? [scopeUserId, orgId, data.type] : [scopeUserId, data.type];

  if (data.isDefault) {
    await query(
      `UPDATE connectors SET is_default = 0, updated_at = datetime('now') WHERE user_id = ? ${scopeOrgCondition} AND type = ?`,
      scopeParams
    );
  }

  const result = await query(
    `INSERT INTO connectors (user_id, org_id, name, type, category, config, is_default)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING id, user_id, org_id, name, type, category, status, last_tested, is_default, created_at, updated_at`,
    [userId, orgId, data.name, data.type, category, configEncrypted, data.isDefault ? 1 : 0]
  );

  return result.rows[0] as ConnectorRecord;
}

/** Update connector. */
export async function updateConnector(
  id: string,
  userId: string,
  data: { name?: string; config?: LLMConnectorConfig | VectorConnectorConfig | DataConnectorConfig; isDefault?: boolean }
): Promise<void> {
  const updates: string[] = [];
  const values: unknown[] = [];
  let i = 1;

  if (data.name !== undefined) {
    updates.push(`name = $${i++}`);
    values.push(data.name);
  }
  if (data.config !== undefined) {
    updates.push(`config = $${i++}`);
    values.push(encrypt(JSON.stringify(data.config)));
  }
  if (data.isDefault === true) {
    const row = await getConnectorById(id, userId);
    if (row) {
      const scopeOrg = row.org_id ? ` AND (org_id = ? OR org_id IS NULL)` : '';
      const params = row.org_id ? [userId, row.org_id, row.type] : [userId, row.type];
      await query(
        `UPDATE connectors SET is_default = 0, updated_at = datetime('now') WHERE user_id = ? ${scopeOrg} AND type = ?`,
        params
      );
    }
    updates.push(`is_default = 1`);
  }

  updates.push(`updated_at = datetime('now')`);
  values.push(id, userId);
  await query(
    `UPDATE connectors SET ${updates.join(', ')} WHERE id = $${i++} AND user_id = $${i}`,
    values
  );
}

/** Set connector as default for its type (scoped by org when connector has org_id). */
export async function setDefaultConnector(id: string, userId: string): Promise<void> {
  const row = await getConnectorById(id, userId);
  if (!row) return;
  const scopeOrg = row.org_id ? ` AND (org_id = ? OR org_id IS NULL)` : '';
  const params = row.org_id ? [userId, row.org_id, row.type] : [userId, row.type];
  await query(
    `UPDATE connectors SET is_default = 0, updated_at = datetime('now') WHERE user_id = ? ${scopeOrg} AND type = ?`,
    params
  );
  await query(
    `UPDATE connectors SET is_default = 1, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
    [id, userId]
  );
}

/** Delete connector. */
export async function deleteConnector(id: string, userId: string): Promise<void> {
  await query(`DELETE FROM connectors WHERE id = ? AND user_id = ?`, [id, userId]);
}

/** Update last_tested timestamp. */
export async function setConnectorLastTested(id: string, userId: string): Promise<void> {
  await query(
    `UPDATE connectors SET last_tested = datetime('now'), updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
    [id, userId]
  );
}

/** Resolve default LLM config for a user (optional orgId for org-scoped resolution). Order: 1) user's default in org 2) org default 3) any LLM connector. */
export async function resolveDefaultLLM(userId: string, orgId?: string | null): Promise<{
  id: string;
  provider: string;
  model: string;
  displayName: string | null;
  apiKey: string;
} | null> {
  if (orgId) {
    // 1) User's default connector in this org
    let result = await query(
      `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND (org_id = ? OR org_id IS NULL) AND category = 'llm' AND is_default = 1 LIMIT 1`,
      [userId, orgId]
    );
    let row = result.rows[0] as any;
    if (!row) {
      // 2) Any org default for this type (first default in org)
      result = await query(
        `SELECT id, type, name, config FROM connectors WHERE org_id = ? AND category = 'llm' AND is_default = 1 LIMIT 1`,
        [orgId]
      );
      row = result.rows[0] as any;
    }
    if (row) {
      try {
        const config = JSON.parse(decrypt(row.config)) as LLMConnectorConfig;
        return {
          id: row.id,
          provider: row.type,
          model: config.model || '',
          displayName: row.name || null,
          apiKey: config.api_key || '',
        };
      } catch {
        // fall through
      }
    }
  }

  // No org or no org-scoped connector: user-level resolution
  const result = await query(
    `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND category = 'llm' AND is_default = 1 LIMIT 1`,
    [userId]
  );
  const row = result.rows[0] as any;
  if (row) {
    try {
      const config = JSON.parse(decrypt(row.config)) as LLMConnectorConfig;
      return {
        id: row.id,
        provider: row.type,
        model: config.model || '',
        displayName: row.name || null,
        apiKey: config.api_key || '',
      };
    } catch {
      // fall through to legacy
    }
  }
  return null;
}

/** Resolve default vector config for a user (optional orgId for org-scoped resolution). Order: 1) user's default in org 2) org default 3) legacy vector_configs. */
export async function resolveDefaultVector(userId: string, orgId?: string | null): Promise<{
  id: string;
  provider: string;
  apiKey: string;
  url: string | null;
  displayName: string | null;
  embeddingModel?: string;
  vectorSize?: number;
} | null> {
  if (orgId) {
    let result = await query(
      `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND (org_id = ? OR org_id IS NULL) AND category = 'vector' AND is_default = 1 LIMIT 1`,
      [userId, orgId]
    );
    let row = result.rows[0] as any;
    if (!row) {
      result = await query(
        `SELECT id, type, name, config FROM connectors WHERE org_id = ? AND category = 'vector' AND is_default = 1 LIMIT 1`,
        [orgId]
      );
      row = result.rows[0] as any;
    }
    if (row) {
      try {
        const config = JSON.parse(decrypt(row.config)) as VectorConnectorConfig;
        return {
          id: row.id,
          provider: row.type,
          apiKey: config.api_key || '',
          url: config.url ?? null,
          displayName: row.name || null,
          embeddingModel: config.embedding_model,
          vectorSize: config.vector_size,
        };
      } catch {
        // fall through
      }
    }
  }

  const result = await query(
    `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND category = 'vector' AND is_default = 1 LIMIT 1`,
    [userId]
  );
  const row = result.rows[0] as any;
  if (row) {
    try {
      const config = JSON.parse(decrypt(row.config)) as VectorConnectorConfig;
      return {
        id: row.id,
        provider: row.type,
        apiKey: config.api_key || '',
        url: config.url ?? null,
        displayName: row.name || null,
        embeddingModel: config.embedding_model,
        vectorSize: config.vector_size,
      };
    } catch {
      // fall through to legacy
    }
  }
  const legacy = await getDefaultVectorConfig(userId);
  if (!legacy) return null;
  return {
    id: legacy.id,
    provider: legacy.provider,
    apiKey: legacy.apiKey,
    url: legacy.url ?? null,
    displayName: legacy.displayName,
    embeddingModel: legacy.embeddingModel,
    vectorSize: legacy.vectorSize,
  };
}

/** Resolve default or first vector config (for indexing etc.): connectors first, then legacy. Optional orgId for org scope. */
export async function resolveDefaultOrFirstVector(userId: string, orgId?: string | null): Promise<{
  id: string;
  provider: string;
  apiKey: string;
  url: string | null;
  displayName: string | null;
  embeddingModel?: string;
  vectorSize?: number;
} | null> {
  let row: any;
  if (orgId) {
    let result = await query(
      `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND (org_id = ? OR org_id IS NULL) AND category = 'vector' AND is_default = 1 LIMIT 1`,
      [userId, orgId]
    );
    row = result.rows[0];
    if (!row) {
      result = await query(
        `SELECT id, type, name, config FROM connectors WHERE (org_id = ? OR org_id IS NULL) AND category = 'vector' ORDER BY is_default DESC, created_at ASC LIMIT 1`,
        [orgId]
      );
      row = result.rows[0];
    }
  } else {
    const defaultResult = await query(
      `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND category = 'vector' AND is_default = 1 LIMIT 1`,
      [userId]
    );
    row = defaultResult.rows[0];
    if (!row) {
      const firstResult = await query(
        `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND category = 'vector' ORDER BY created_at ASC LIMIT 1`,
        [userId]
      );
      row = firstResult.rows[0];
    }
  }
  if (row) {
    try {
      const config = JSON.parse(decrypt(row.config)) as VectorConnectorConfig;
      return {
        id: row.id,
        provider: row.type,
        apiKey: config.api_key || '',
        url: config.url ?? null,
        displayName: row.name || null,
        embeddingModel: config.embedding_model,
        vectorSize: config.vector_size,
      };
    } catch {
      // fall through
    }
  }
  return getDefaultOrFirstVectorConfig(userId);
}

/**
 * Resolve connector by type for a user (and optional org).
 * Returns LLM or Vector config; use category to decide which. Use when you have type and need credentials.
 */
export async function resolveConnector(
  type: string,
  userId: string,
  orgId?: string | null
): Promise<
  | { category: 'llm'; config: Awaited<ReturnType<typeof resolveDefaultLLM>> }
  | { category: 'vector'; config: Awaited<ReturnType<typeof resolveDefaultVector>> }
  | { category: 'llm'; config: null }
  | { category: 'vector'; config: null }
> {
  const category = getCategory(type);
  if (category === 'llm') {
    const config = await resolveDefaultLLM(userId, orgId);
    return { category: 'llm', config };
  }
  const config = await resolveDefaultVector(userId, orgId);
  return { category: 'vector', config };
}

/**
 * Idempotent migration: copy any vector_configs rows not yet in connectors.
 * Safe to call on every startup — skips rows whose ID already exists.
 * Note: llm_configs migration is no longer needed — all LLM configs live in connectors.
 */
export async function migrateLegacyConfigsToConnectors(): Promise<{ llm: number; vector: number }> {
  const llmCount = 0;
  let vectorCount = 0;

  // ── Vector: migrate any vector_configs row that isn't in connectors yet ──
  try {
    const vecRows = await query(
      `SELECT id, user_id, provider, api_key_encrypted, url, display_name, embedding_model, vector_size, is_default FROM vector_configs`,
      []
    );
    for (const r of vecRows.rows as any[]) {
      try {
        const exists = await query(`SELECT id FROM connectors WHERE id = ?`, [r.id]);
        if (exists.rows.length > 0) continue;
        const apiKey = decrypt(r.api_key_encrypted);
        const configObj = {
          api_key: apiKey,
          url: r.url || undefined,
          embedding_model: r.embedding_model || undefined,
          vector_size: r.vector_size ?? undefined,
        };
        const config = encrypt(JSON.stringify(configObj));
        await query(
          `INSERT INTO connectors (id, user_id, name, type, category, config, is_default) VALUES (?, ?, ?, ?, 'vector', ?, ?)`,
          [r.id, r.user_id, r.display_name || r.provider, r.provider, config, r.is_default ? 1 : 0]
        );
        vectorCount++;
      } catch (e) {
        console.warn('[connectors] Skip migrate vector row', r.id, (e as Error).message);
      }
    }
  } catch { /* vector_configs table may not exist */ }

  if (llmCount > 0 || vectorCount > 0) {
    console.log('[connectors] Migrated legacy configs:', { llm: llmCount, vector: vectorCount });
  }
  return { llm: llmCount, vector: vectorCount };
}
