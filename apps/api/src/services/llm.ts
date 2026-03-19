import { query } from './database';
import { encrypt, decrypt } from '../utils/encryption';

// ─── All LLM configs now live exclusively in the `connectors` table
// (category = 'llm').  This file is a thin adapter that speaks the old
// interface so every caller (routes, orgs, chat, orbit …) keeps working
// without changes.

export interface LLMConfig {
  id: string;
  userId: string;
  provider: string;
  model: string;
  displayName: string | null;
  isDefault: boolean;
  createdAt: string;
}

function extractConfig(configEncrypted: string): { api_key: string; model: string } {
  try {
    return JSON.parse(decrypt(configEncrypted));
  } catch {
    return { api_key: '', model: '' };
  }
}

export async function createLLMConfig(data: {
  userId: string;
  provider: string;
  apiKey: string;
  model: string;
  displayName?: string;
  isDefault?: boolean;
}) {
  const name = data.displayName || `${data.provider} - ${data.model}`;
  const configEncrypted = encrypt(JSON.stringify({ api_key: data.apiKey, model: data.model }));

  if (data.isDefault) {
    await query(
      `UPDATE connectors SET is_default = 0, updated_at = datetime('now') WHERE user_id = ? AND category = 'llm'`,
      [data.userId]
    ).catch(() => {});
  }

  const result = await query(
    `INSERT INTO connectors (user_id, name, type, category, config, is_default)
     VALUES (?, ?, ?, 'llm', ?, ?)
     RETURNING id, user_id, name, type, is_default, created_at`,
    [data.userId, name, data.provider, configEncrypted, data.isDefault ? 1 : 0]
  );

  const row = result.rows[0] as any;
  return {
    id: row.id,
    provider: row.type,
    model: data.model,
    display_name: row.name,
    is_default: row.is_default,
    created_at: row.created_at,
  };
}

export async function getLLMConfigsByUser(userId: string) {
  const result = await query(
    `SELECT id, type, name, config, is_default, created_at
     FROM connectors WHERE user_id = ? AND category = 'llm'
     ORDER BY is_default DESC, created_at DESC`,
    [userId]
  );
  return (result.rows as any[]).map((r) => {
    const { model } = extractConfig(r.config);
    return {
      id: r.id,
      provider: r.type,
      model,
      display_name: r.name,
      is_default: r.is_default,
      created_at: r.created_at,
    };
  });
}

export async function getLLMConfigById(id: string, userId: string) {
  const result = await query(
    `SELECT id, type, name, is_default, created_at
     FROM connectors WHERE id = ? AND user_id = ? AND category = 'llm'`,
    [id, userId]
  );
  return (result.rows[0] as any) || null;
}

/** Get LLM config with decrypted API key. */
export async function getLLMConfigByIdWithKey(
  id: string,
  userId: string
): Promise<{ id: string; provider: string; model: string; apiKey: string; displayName: string | null } | null> {
  const result = await query(
    `SELECT id, type, name, config FROM connectors WHERE id = ? AND user_id = ? AND category = 'llm'`,
    [id, userId]
  );
  const row = result.rows[0] as any;
  if (!row) return null;
  const { api_key, model } = extractConfig(row.config);
  return {
    id: row.id,
    provider: row.type,
    model,
    apiKey: api_key,
    displayName: row.name || null,
  };
}

/** Get default LLM config (reads connectors table only). */
export async function getDefaultLLMConfig(userId: string): Promise<{
  id: string;
  provider: string;
  model: string;
  displayName: string | null;
  apiKey: string;
} | null> {
  const result = await query(
    `SELECT id, type, name, config FROM connectors
     WHERE user_id = ? AND category = 'llm' AND is_default = 1 LIMIT 1`,
    [userId]
  );
  const row = result.rows[0] as any;
  if (!row) {
    // Fallback: return any LLM connector if no default is set
    const anyResult = await query(
      `SELECT id, type, name, config FROM connectors
       WHERE user_id = ? AND category = 'llm' ORDER BY created_at ASC LIMIT 1`,
      [userId]
    );
    const anyRow = anyResult.rows[0] as any;
    if (!anyRow) return null;
    const { api_key, model } = extractConfig(anyRow.config);
    return { id: anyRow.id, provider: anyRow.type, model, displayName: anyRow.name || null, apiKey: api_key };
  }
  const { api_key, model } = extractConfig(row.config);
  return { id: row.id, provider: row.type, model, displayName: row.name || null, apiKey: api_key };
}

export async function updateLLMConfig(
  id: string,
  userId: string,
  data: { provider?: string; apiKey?: string; model?: string; displayName?: string }
) {
  const existing = await getLLMConfigByIdWithKey(id, userId);
  if (!existing) return;

  const newProvider = data.provider || existing.provider;
  const newModel = data.model || existing.model;
  const newApiKey = data.apiKey || existing.apiKey;
  const newName = data.displayName || existing.displayName || `${newProvider} - ${newModel}`;
  const configEncrypted = encrypt(JSON.stringify({ api_key: newApiKey, model: newModel }));

  await query(
    `UPDATE connectors SET name = ?, type = ?, config = ?, updated_at = datetime('now')
     WHERE id = ? AND user_id = ? AND category = 'llm'`,
    [newName, newProvider, configEncrypted, id, userId]
  );
}

export async function setDefaultLLMConfig(id: string, userId: string) {
  // Clear all LLM defaults for this user
  await query(
    `UPDATE connectors SET is_default = 0, updated_at = datetime('now')
     WHERE user_id = ? AND category = 'llm'`,
    [userId]
  );
  // Set selected as default
  await query(
    `UPDATE connectors SET is_default = 1, updated_at = datetime('now')
     WHERE id = ? AND user_id = ? AND category = 'llm'`,
    [id, userId]
  );
}

export async function deleteLLMConfig(id: string, userId: string) {
  await query(
    `DELETE FROM connectors WHERE id = ? AND user_id = ? AND category = 'llm'`,
    [id, userId]
  );
}
