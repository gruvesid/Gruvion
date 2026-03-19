/**
 * Phase 4.1 — SSO config service. Phase 4.2: config encrypted at rest via vault when available.
 */
import { randomBytes } from 'crypto';
import { query } from './database';
import { encryptForOrg, decryptForOrg, isVaultEncrypted } from './vault';

export type SsoProvider = 'saml' | 'google' | 'microsoft' | 'okta';

export interface OidcConfig {
  client_id: string;
  client_secret: string;
  /** Microsoft: tenant id or 'common' | 'organizations' */
  tenant?: string;
  /** Okta: full issuer URL e.g. https://dev-123.okta.com */
  issuer?: string;
}

export interface SamlConfig {
  entity_id: string;
  idp_metadata_url?: string;
  idp_metadata_xml?: string;
  cert?: string;
}

export type SsoConfigPayload = OidcConfig | SamlConfig;

export interface SsoConfigRow {
  id: string;
  org_id: string;
  provider: string;
  config: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export async function listSsoConfigs(orgId: string): Promise<SsoConfigRow[]> {
  const result = await query(
    'SELECT id, org_id, provider, is_active, created_at, updated_at FROM sso_configs WHERE org_id = ? AND is_active = 1',
    [orgId]
  );
  return (result.rows as SsoConfigRow[]) || [];
}

export async function getSsoConfig(orgId: string, provider: SsoProvider): Promise<{ id: string; config: SsoConfigPayload } | null> {
  const result = await query(
    'SELECT id, config FROM sso_configs WHERE org_id = ? AND provider = ? AND is_active = 1',
    [orgId, provider]
  );
  const row = result.rows[0] as { id: string; config: string } | undefined;
  if (!row) return null;
  try {
    let configStr: string;
    if (isVaultEncrypted(row.config)) {
      configStr = await decryptForOrg(orgId, row.config);
    } else {
      configStr = row.config;
    }
    const config = JSON.parse(configStr) as SsoConfigPayload;
    return { id: row.id, config };
  } catch {
    return null;
  }
}

export async function upsertSsoConfig(
  orgId: string,
  provider: SsoProvider,
  config: SsoConfigPayload
): Promise<string> {
  const configStr = JSON.stringify(config);
  let toStore: string;
  try {
    toStore = await encryptForOrg(orgId, configStr);
  } catch {
    toStore = configStr;
  }
  const existing = await query(
    'SELECT id FROM sso_configs WHERE org_id = ? AND provider = ?',
    [orgId, provider]
  );
  const row = existing.rows[0] as { id: string } | undefined;
  if (row) {
    await query(
      'UPDATE sso_configs SET config = ?, updated_at = datetime(\'now\') WHERE id = ?',
      [toStore, row.id]
    );
    return row.id;
  }
  const id = randomBytes(16).toString('hex').toLowerCase();
  await query(
    `INSERT INTO sso_configs (id, org_id, provider, config, is_active) VALUES (?, ?, ?, ?, 1)`,
    [id, orgId, provider, toStore, 1]
  );
  return id;
}

export async function deleteSsoConfig(orgId: string, provider: SsoProvider): Promise<boolean> {
  const result = await query(
    'DELETE FROM sso_configs WHERE org_id = ? AND provider = ?',
    [orgId, provider]
  );
  return (result as { rowCount: number }).rowCount > 0;
}

export async function getOidcConfig(orgId: string, provider: 'google' | 'microsoft' | 'okta'): Promise<OidcConfig | null> {
  const out = await getSsoConfig(orgId, provider);
  if (!out || !('client_id' in out.config)) return null;
  return out.config as OidcConfig;
}
