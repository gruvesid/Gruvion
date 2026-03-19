import { query } from './database';
import { encrypt, decrypt } from '../utils/encryption';

// ─── Public Functions (always use SQL — works with PG or SQLite) ───

export async function createOrg(data: {
  userId: string;
  clientId: string;
  clientSecret: string;
  instanceUrl: string;
  targetCrmId?: string;
  orgName?: string;
  targetConfig?: Record<string, string>;
}) {
  const clientIdEncrypted = encrypt(data.clientId);
  const clientSecretEncrypted = encrypt(data.clientSecret);
  const targetConfigEncrypted = data.targetConfig
    ? encrypt(JSON.stringify(data.targetConfig))
    : null;

  const result = await query(
    `INSERT INTO salesforce_orgs (user_id, org_id, org_name, instance_url, client_id_encrypted, client_secret_encrypted, target_crm_id, target_config, connection_status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending')
     RETURNING id, org_id, org_name, instance_url, connection_status, created_at`,
    [
      data.userId,
      'pending-' + Date.now(),
      data.orgName || null,
      data.instanceUrl,
      clientIdEncrypted,
      clientSecretEncrypted,
      data.targetCrmId || null,
      targetConfigEncrypted,
    ]
  );

  return result.rows[0];
}

export async function getOrgsByUser(userId: string) {
  const result = await query(
    `SELECT id, org_id, org_name, instance_url, connection_status, metadata_status, last_sync_at, target_crm_id, target_connection_status, created_at
     FROM salesforce_orgs WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId]
  );
  return result.rows;
}

export async function getOrgById(orgId: string, userId: string) {
  const result = await query(
    `SELECT s.*, m.object_count, m.field_count, m.apex_class_count, m.trigger_count, m.flow_count, m.validation_rule_count, m.lwc_count, m.aura_count
     FROM salesforce_orgs s
     LEFT JOIN org_metadata m ON s.id = m.org_id
     WHERE s.id = $1 AND s.user_id = $2`,
    [orgId, userId]
  );
  return result.rows[0] || null;
}

export async function updateOrgConnection(orgId: string, data: {
  orgSfId?: string;
  orgName?: string;
  accessToken?: string;
  refreshToken?: string;
  sfUserId?: string;
  sfUsername?: string;
  connectionStatus?: string;
  errorMessage?: string;
}) {
  const updates: string[] = [];
  const values: unknown[] = [];
  let paramIndex = 1;

  if (data.orgSfId) {
    // Allow multiple connections to the same SF org (different Connected Apps).
    // Append suffix if another row already uses this org_id for the same user.
    const existing = await query(
      'SELECT id FROM salesforce_orgs WHERE user_id = (SELECT user_id FROM salesforce_orgs WHERE id = $1) AND org_id = $2 AND id != $3',
      [orgId, data.orgSfId, orgId]
    );
    const orgIdValue = existing.rows.length > 0
      ? `${data.orgSfId}:${orgId.slice(0, 8)}`
      : data.orgSfId;
    updates.push(`org_id = $${paramIndex++}`);
    values.push(orgIdValue);
  }
  if (data.orgName) {
    updates.push(`org_name = $${paramIndex++}`);
    values.push(data.orgName);
  }
  if (data.accessToken) {
    updates.push(`access_token_encrypted = $${paramIndex++}`);
    values.push(encrypt(data.accessToken));
  }
  if (data.refreshToken) {
    updates.push(`refresh_token_encrypted = $${paramIndex++}`);
    values.push(encrypt(data.refreshToken));
  }
  if (data.sfUserId) {
    updates.push(`sf_user_id = $${paramIndex++}`);
    values.push(data.sfUserId);
  }
  if (data.sfUsername) {
    updates.push(`sf_username = $${paramIndex++}`);
    values.push(data.sfUsername);
  }
  if (data.connectionStatus) {
    updates.push(`connection_status = $${paramIndex++}`);
    values.push(data.connectionStatus);
  }
  if (data.errorMessage !== undefined) {
    updates.push(`error_message = $${paramIndex++}`);
    values.push(data.errorMessage);
  }

  updates.push(`updated_at = NOW()`);
  values.push(orgId);

  await query(
    `UPDATE salesforce_orgs SET ${updates.join(', ')} WHERE id = $${paramIndex}`,
    values
  );
}

export async function updateOrgCredentials(
  orgId: string,
  userId: string,
  data: { clientId?: string; clientSecret?: string; instanceUrl?: string; orgName?: string }
) {
  const updates: string[] = [];
  const values: unknown[] = [];
  let i = 1;

  if (data.clientId) {
    updates.push(`client_id_encrypted = $${i++}`);
    values.push(encrypt(data.clientId));
  }
  if (data.clientSecret) {
    updates.push(`client_secret_encrypted = $${i++}`);
    values.push(encrypt(data.clientSecret));
  }
  if (data.instanceUrl) {
    updates.push(`instance_url = $${i++}`);
    values.push(data.instanceUrl);
  }
  if (data.orgName !== undefined) {
    updates.push(`org_name = $${i++}`);
    values.push(data.orgName || null);
  }

  if (updates.length === 0) return false;

  updates.push(`connection_status = 'pending'`);
  updates.push(`error_message = NULL`);
  updates.push(`updated_at = NOW()`);

  values.push(orgId);
  values.push(userId);

  const result = await query(
    `UPDATE salesforce_orgs SET ${updates.join(', ')} WHERE id = $${i} AND user_id = $${i + 1}`,
    values
  );
  return (result.rowCount ?? 0) > 0;
}

export async function deleteOrg(orgId: string, userId: string) {
  await query(
    'DELETE FROM salesforce_orgs WHERE id = $1 AND user_id = $2',
    [orgId, userId]
  );
}

export async function updateOrgMetadataStatus(
  orgId: string,
  status: string,
  errorMessage?: string
) {
  const updates = [`metadata_status = $1`, `updated_at = NOW()`];
  const values: unknown[] = [status];
  let paramIndex = 2;

  if (status === 'completed') {
    updates.push(`last_sync_at = NOW()`);
  }

  if (errorMessage !== undefined) {
    updates.push(`error_message = $${paramIndex++}`);
    values.push(errorMessage);
  }

  values.push(orgId);
  // When setting 'completed', only update if still 'extracting' so timeout/mark-failed error is not overwritten
  const whereClause =
    status === 'completed'
      ? `WHERE id = $${paramIndex} AND metadata_status = 'extracting'`
      : `WHERE id = $${paramIndex}`;
  await query(
    `UPDATE salesforce_orgs SET ${updates.join(', ')} ${whereClause}`,
    values
  );
}

/** Set org to error only if it is still extracting (e.g. timeout or user stopped). Returns true if updated. */
export async function setOrgMetadataErrorIfStillExtracting(
  orgId: string,
  errorMessage: string
): Promise<boolean> {
  const result = await query(
    `UPDATE salesforce_orgs SET metadata_status = 'error', error_message = $1, updated_at = NOW() WHERE id = $2 AND metadata_status = 'extracting'`,
    [errorMessage, orgId]
  );
  return (result.rowCount ?? 0) > 0;
}

export async function getOrgCredentials(orgId: string) {
  const result = await query(
    'SELECT client_id_encrypted, client_secret_encrypted, access_token_encrypted, refresh_token_encrypted, instance_url FROM salesforce_orgs WHERE id = $1',
    [orgId]
  );

  if (!result.rows[0]) return null;

  const row = result.rows[0];
  return {
    clientId: decrypt(row.client_id_encrypted),
    clientSecret: decrypt(row.client_secret_encrypted),
    accessToken: row.access_token_encrypted ? decrypt(row.access_token_encrypted) : null,
    refreshToken: row.refresh_token_encrypted ? decrypt(row.refresh_token_encrypted) : null,
    instanceUrl: row.instance_url,
  };
}

export async function storeOrgMetadata(orgId: string, metadata: any, counts: {
  objectCount: number;
  fieldCount: number;
  apexClassCount: number;
  triggerCount: number;
  flowCount: number;
}) {
  await query(
    `INSERT INTO org_metadata (org_id, metadata_json, object_count, field_count, apex_class_count, trigger_count, flow_count)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (org_id) DO UPDATE SET
       metadata_json = excluded.metadata_json,
       object_count = excluded.object_count,
       field_count = excluded.field_count,
       apex_class_count = excluded.apex_class_count,
       trigger_count = excluded.trigger_count,
       flow_count = excluded.flow_count,
       extracted_at = NOW()`,
    [orgId, JSON.stringify(metadata), counts.objectCount, counts.fieldCount, counts.apexClassCount, counts.triggerCount, counts.flowCount]
  );
}

export async function clearOrgMetadata(orgId: string, userId: string) {
  // Verify ownership
  const org = await getOrgById(orgId, userId);
  if (!org) throw new Error('Org not found');

  // Delete metadata row
  await query('DELETE FROM org_metadata WHERE org_id = $1', [orgId]);

  // Reset metadata status on the org
  await query(
    `UPDATE salesforce_orgs SET metadata_status = 'pending', last_sync_at = NULL, error_message = NULL, updated_at = NOW() WHERE id = $1`,
    [orgId]
  );
}

/** Returns the decrypted target_config JSON (D365, Zoho, etc.) for an org. */
export async function getOrgTargetConfig(orgId: string): Promise<Record<string, string> | null> {
  const result = await query(
    'SELECT target_config FROM salesforce_orgs WHERE id = $1',
    [orgId]
  );
  if (!result.rows[0]?.target_config) return null;
  try {
    return JSON.parse(decrypt(result.rows[0].target_config));
  } catch {
    return null;
  }
}

export async function getOrgMetadata(orgId: string) {
  const result = await query(
    'SELECT metadata_json FROM org_metadata WHERE org_id = $1',
    [orgId]
  );
  if (!result.rows[0]) return null;
  const json = result.rows[0].metadata_json;
  return typeof json === 'string' ? JSON.parse(json) : json;
}
