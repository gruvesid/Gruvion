/**
 * Orbit connector config encryption at rest.
 * Uses existing ENCRYPTION_KEY. Backward compatible with plaintext configs.
 */
import { encrypt, decrypt } from './encryption';

const ENC_PREFIX = 'ENC.';

/**
 * Encrypt and store config. Call when inserting/updating orbit_data_sources.config.
 */
export function encryptOrbitConfig(config: Record<string, unknown>): string {
  try {
    return ENC_PREFIX + encrypt(JSON.stringify(config || {}));
  } catch {
    // Fallback: store as plain JSON if encryption fails (e.g. missing key)
    return JSON.stringify(config || {});
  }
}

/**
 * Parse config from DB: decrypt if encrypted, else parse as plain JSON.
 * Use when reading orbit_data_sources.config for indexing or API response.
 */
export function parseOrbitConfig(configCol: string | null): Record<string, unknown> {
  const raw = configCol || '';
  if (!raw) return {};

  if (raw.startsWith(ENC_PREFIX)) {
    try {
      return JSON.parse(decrypt(raw.slice(ENC_PREFIX.length))) as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return {};
  }
}
