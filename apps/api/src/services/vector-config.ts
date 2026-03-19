import { query } from './database';
import { encrypt, decrypt } from '../utils/encryption';

/** Get default vector from connectors table if any (Phase 1 Connectors Hub). */
async function getDefaultVectorFromConnectors(userId: string): Promise<{
  id: string;
  provider: string;
  apiKey: string;
  url: string | null;
  displayName: string | null;
  embeddingModel?: string;
  vectorSize?: number;
} | null> {
  const result = await query(
    `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND category = 'vector' AND is_default = 1 LIMIT 1`,
    [userId]
  );
  const row = result.rows[0] as any;
  if (!row) return null;
  try {
    const config = JSON.parse(decrypt(row.config));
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
    return null;
  }
}

/** Get first vector connector if no default (for default-or-first resolution). */
async function getFirstVectorFromConnectors(userId: string): Promise<{
  id: string;
  provider: string;
  apiKey: string;
  url: string | null;
  displayName: string | null;
  embeddingModel?: string;
  vectorSize?: number;
} | null> {
  const result = await query(
    `SELECT id, type, name, config FROM connectors WHERE user_id = ? AND category = 'vector' ORDER BY created_at ASC LIMIT 1`,
    [userId]
  );
  const row = result.rows[0] as any;
  if (!row) return null;
  try {
    const config = JSON.parse(decrypt(row.config));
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
    return null;
  }
}

export async function createVectorConfig(data: {
  userId: string;
  provider: 'pinecone' | 'qdrant';
  apiKey: string;
  url?: string;
  displayName?: string;
  embeddingModel?: string | null;
  vectorSize?: number | null;
  isDefault?: boolean;
}) {
  const apiKeyEncrypted = encrypt(data.apiKey);

  if (data.isDefault) {
    await query(
      'UPDATE vector_configs SET is_default = 0, updated_at = NOW() WHERE user_id = $1',
      [data.userId]
    );
    // Also clear default in connectors table so getDefaultVectorFromConnectors returns this new one
    await query(
      "UPDATE connectors SET is_default = 0, updated_at = NOW() WHERE user_id = ? AND category = 'vector'",
      [data.userId]
    ).catch(() => {});
  }

  const result = await query(
    `INSERT INTO vector_configs (user_id, provider, api_key_encrypted, url, display_name, embedding_model, vector_size, is_default)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id, user_id, provider, url, display_name, embedding_model, vector_size, is_default, created_at`,
    [
      data.userId,
      data.provider,
      apiKeyEncrypted,
      data.url || null,
      data.displayName || `${data.provider}`,
      data.embeddingModel || null,
      data.vectorSize ?? null,
      data.isDefault ? 1 : 0,
    ]
  );

  const row = result.rows[0] as any;
  if (row?.id) {
    // Keep connectors table in sync so getDefaultVectorFromConnectors resolves correctly
    const configJson = encrypt(JSON.stringify({ api_key: data.apiKey, url: data.url || undefined, embedding_model: data.embeddingModel || undefined, vector_size: data.vectorSize ?? undefined }));
    await query(
      `INSERT OR REPLACE INTO connectors (id, user_id, name, type, category, config, is_default) VALUES (?, ?, ?, ?, 'vector', ?, ?)`,
      [row.id, data.userId, data.displayName || data.provider, data.provider, configJson, data.isDefault ? 1 : 0]
    ).catch(() => {});
  }

  return row;
}

export async function getVectorConfigsByUser(userId: string) {
  const result = await query(
    `SELECT id, provider, url, display_name, embedding_model, vector_size, is_default, created_at
     FROM vector_configs WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`,
    [userId]
  );
  return result.rows;
}

export async function getVectorConfigById(id: string, userId: string) {
  const result = await query(
    'SELECT id, provider, url, display_name, is_default, created_at FROM vector_configs WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  return result.rows[0] || null;
}

/** Get config by id with decrypted API key (for server-side test only). */
export async function getVectorConfigByIdWithKey(id: string, userId: string) {
  const result = await query(
    'SELECT id, provider, api_key_encrypted, url, display_name, embedding_model, vector_size FROM vector_configs WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  if (!result.rows[0]) return null;
  const row = result.rows[0];
  return {
    id: row.id,
    provider: row.provider,
    apiKey: decrypt(row.api_key_encrypted),
    url: row.url,
    displayName: row.display_name,
    embeddingModel: row.embedding_model ?? undefined,
    vectorSize: row.vector_size ?? undefined,
  };
}

export async function getDefaultVectorConfig(userId: string) {
  const fromConnectors = await getDefaultVectorFromConnectors(userId);
  if (fromConnectors) return fromConnectors;
  const result = await query(
    'SELECT id, provider, api_key_encrypted, url, display_name, embedding_model, vector_size FROM vector_configs WHERE user_id = $1 AND is_default = 1',
    [userId]
  );
  if (!result.rows[0]) return null;
  const row = result.rows[0];
  return {
    id: row.id,
    provider: row.provider,
    apiKey: decrypt(row.api_key_encrypted),
    url: row.url,
    displayName: row.display_name,
    embeddingModel: row.embedding_model ?? undefined,
    vectorSize: row.vector_size ?? undefined,
  };
}

/** Default config, or first config if none is default (so Index to Qdrant always uses user's Connect Vector). */
export async function getDefaultOrFirstVectorConfig(userId: string) {
  const defaultConn = await getDefaultVectorFromConnectors(userId);
  if (defaultConn) return defaultConn;
  const firstConn = await getFirstVectorFromConnectors(userId);
  if (firstConn) return firstConn;
  const defaultConfig = await getDefaultVectorConfig(userId);
  if (defaultConfig) return defaultConfig;
  const result = await query(
    'SELECT id, provider, api_key_encrypted, url, display_name, embedding_model, vector_size FROM vector_configs WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1',
    [userId]
  );
  if (!result.rows[0]) return null;
  const row = result.rows[0];
  return {
    id: row.id,
    provider: row.provider,
    apiKey: decrypt(row.api_key_encrypted),
    url: row.url,
    displayName: row.display_name,
    embeddingModel: row.embedding_model ?? undefined,
    vectorSize: row.vector_size ?? undefined,
  };
}

export async function updateVectorConfig(
  id: string,
  userId: string,
  data: {
    provider?: 'pinecone' | 'qdrant';
    apiKey?: string;
    url?: string;
    displayName?: string;
    embeddingModel?: string | null;
    vectorSize?: number | null;
  }
) {
  const updates: string[] = [];
  const values: unknown[] = [];
  let paramIndex = 1;

  if (data.provider) {
    updates.push(`provider = $${paramIndex++}`);
    values.push(data.provider);
  }
  if (data.apiKey !== undefined) {
    updates.push(`api_key_encrypted = $${paramIndex++}`);
    values.push(encrypt(data.apiKey));
  }
  if (data.url !== undefined) {
    updates.push(`url = $${paramIndex++}`);
    values.push(data.url);
  }
  if (data.displayName !== undefined) {
    updates.push(`display_name = $${paramIndex++}`);
    values.push(data.displayName);
  }
  if (data.embeddingModel !== undefined) {
    updates.push(`embedding_model = $${paramIndex++}`);
    values.push(data.embeddingModel || null);
  }
  if (data.vectorSize !== undefined) {
    updates.push(`vector_size = $${paramIndex++}`);
    values.push(data.vectorSize ?? null);
  }

  if (updates.length === 0) return;

  updates.push('updated_at = NOW()');
  values.push(id, userId);

  await query(
    `UPDATE vector_configs SET ${updates.join(', ')} WHERE id = $${paramIndex++} AND user_id = $${paramIndex}`,
    values
  );
}

export async function setDefaultVectorConfig(id: string, userId: string) {
  await query(
    'UPDATE vector_configs SET is_default = 0, updated_at = NOW() WHERE user_id = $1',
    [userId]
  );
  await query(
    'UPDATE vector_configs SET is_default = 1, updated_at = NOW() WHERE id = $1 AND user_id = $2',
    [id, userId]
  );
  // Sync to connectors table — clear all vector defaults, then upsert this config as default
  await query(
    "UPDATE connectors SET is_default = 0, updated_at = NOW() WHERE user_id = ? AND category = 'vector'",
    [userId]
  ).catch(() => {});
  // Fetch the config to upsert into connectors (in case it was created before the sync was added)
  try {
    const cfg = await getVectorConfigByIdWithKey(id, userId);
    if (cfg) {
      const configJson = encrypt(JSON.stringify({ api_key: cfg.apiKey || '', url: cfg.url || undefined, embedding_model: cfg.embeddingModel || undefined, vector_size: cfg.vectorSize ?? undefined }));
      await query(
        `INSERT OR REPLACE INTO connectors (id, user_id, name, type, category, config, is_default) VALUES (?, ?, ?, ?, 'vector', ?, 1)`,
        [id, userId, cfg.displayName || cfg.provider, cfg.provider, configJson]
      );
    }
  } catch (_) {}
}

export async function deleteVectorConfig(id: string, userId: string) {
  await query('DELETE FROM vector_configs WHERE id = $1 AND user_id = $2', [id, userId]);
}
