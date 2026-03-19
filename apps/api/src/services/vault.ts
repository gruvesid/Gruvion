/**
 * Phase 4.2 — Secret Vault. Per-org DEK (Data Encryption Key) wrapped with platform master key.
 * Use for sso_configs.config and optionally connectors.config (org-scoped).
 */
import crypto from 'crypto';
import { randomBytes } from 'crypto';
import { query } from './database';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const DEK_LENGTH = 32;
const ENCODING = 'base64' as const;

const VAULT_PREFIX = 'vault.1.';

function getMasterKey(): Buffer {
  const raw = process.env.VAULT_MASTER_KEY || process.env.ENCRYPTION_KEY;
  if (!raw || raw.length !== 32) {
    throw new Error('VAULT_MASTER_KEY or ENCRYPTION_KEY must be exactly 32 characters');
  }
  return Buffer.from(raw, 'utf8');
}

function wrapKey(plainKey: Buffer, masterKey: Buffer): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, masterKey, iv);
  let encrypted = cipher.update(plainKey);
  encrypted = Buffer.concat([encrypted, cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString(ENCODING);
}

function unwrapKey(wrapped: string, masterKey: Buffer): Buffer {
  const buffer = Buffer.from(wrapped, ENCODING);
  const iv = buffer.subarray(0, IV_LENGTH);
  const tag = buffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, masterKey, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(plaintext, 'utf8', ENCODING);
  encrypted += cipher.final(ENCODING);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, Buffer.from(encrypted, ENCODING)]).toString(ENCODING);
}

function decryptWithKey(ciphertext: string, key: Buffer): string {
  const buffer = Buffer.from(ciphertext, ENCODING);
  const iv = buffer.subarray(0, IV_LENGTH);
  const tag = buffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const encrypted = buffer.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return decipher.update(encrypted.toString(ENCODING), ENCODING, 'utf8') + decipher.final('utf8');
}

/** Get or create the org's DEK. Returns raw DEK buffer. */
export async function getOrCreateOrgDek(orgId: string): Promise<Buffer> {
  const masterKey = getMasterKey();
  const result = await query(
    'SELECT envelope FROM key_envelopes WHERE org_id = ?',
    [orgId]
  );
  const row = result.rows[0] as { envelope: string } | undefined;
  if (row) {
    return unwrapKey(row.envelope, masterKey);
  }
  const dek = randomBytes(DEK_LENGTH);
  const envelope = wrapKey(dek, masterKey);
  const id = randomBytes(16).toString('hex').toLowerCase();
  await query(
    'INSERT INTO key_envelopes (id, org_id, envelope, version) VALUES (?, ?, ?, 1)',
    [id, orgId, envelope]
  );
  return dek;
}

/** Check if org has a key envelope (vault enabled). */
export async function hasVault(orgId: string): Promise<boolean> {
  const result = await query(
    'SELECT 1 FROM key_envelopes WHERE org_id = ?',
    [orgId]
  );
  return result.rows.length > 0;
}

/** Encrypt plaintext for an org. Prefix with vault.1. so we can detect and rotate later. */
export async function encryptForOrg(orgId: string, plaintext: string): Promise<string> {
  const dek = await getOrCreateOrgDek(orgId);
  return VAULT_PREFIX + encryptWithKey(plaintext, dek);
}

/** Decrypt ciphertext for an org. Expects value prefixed with vault.1. */
export async function decryptForOrg(orgId: string, ciphertext: string): Promise<string> {
  if (!ciphertext.startsWith(VAULT_PREFIX)) {
    throw new Error('Not a vault-encrypted value');
  }
  const dek = await getOrCreateOrgDek(orgId);
  return decryptWithKey(ciphertext.slice(VAULT_PREFIX.length), dek);
}

/** Return true if the value appears to be vault-encrypted. */
export function isVaultEncrypted(value: string): boolean {
  return value.startsWith(VAULT_PREFIX);
}

/**
 * Rotate org key: generate new DEK, re-encrypt all vault-encrypted data for this org, update envelope.
 * Caller must pass a function that returns rows to re-encrypt and a function that writes back.
 */
export async function rotateOrgKey(
  orgId: string,
  readRows: (orgId: string) => Promise<{ id: string; value: string }[]>,
  writeRow: (id: string, value: string) => Promise<void>
): Promise<void> {
  const masterKey = getMasterKey();
  const oldResult = await query('SELECT envelope FROM key_envelopes WHERE org_id = ?', [orgId]);
  const oldRow = oldResult.rows[0] as { envelope: string } | undefined;
  if (!oldRow) {
    throw new Error('Org has no key envelope');
  }
  const oldDek = unwrapKey(oldRow.envelope, masterKey);
  const newDek = randomBytes(DEK_LENGTH);
  const rows = await readRows(orgId);
  for (const row of rows) {
    if (!row.value || !isVaultEncrypted(row.value)) continue;
    const plain = decryptWithKey(row.value.slice(VAULT_PREFIX.length), oldDek);
    const reEncrypted = VAULT_PREFIX + encryptWithKey(plain, newDek);
    await writeRow(row.id, reEncrypted);
  }
  const newEnvelope = wrapKey(newDek, masterKey);
  await query(
    `UPDATE key_envelopes SET envelope = ?, version = version + 1, rotated_at = datetime('now') WHERE org_id = ?`,
    [newEnvelope, orgId]
  );
}

/** Read sso_configs rows for vault rotation (id, config as value). */
export async function readSsoConfigRowsForRotation(orgId: string): Promise<{ id: string; value: string }[]> {
  const result = await query(
    'SELECT id, config AS value FROM sso_configs WHERE org_id = ?',
    [orgId]
  );
  return (result.rows as { id: string; value: string }[]) || [];
}

/** Write sso_configs row (for vault rotation). */
export async function writeSsoConfigRow(id: string, value: string): Promise<void> {
  await query('UPDATE sso_configs SET config = ?, updated_at = datetime(\'now\') WHERE id = ?', [value, id]);
}

/** Rotate org key and re-encrypt SSO configs for that org. */
export async function rotateOrgKeyForSso(orgId: string): Promise<void> {
  await rotateOrgKey(orgId, readSsoConfigRowsForRotation, writeSsoConfigRow);
}
