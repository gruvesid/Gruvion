import { query } from './database';

export type AuditSeverity = 'info' | 'warning' | 'critical';

export interface WriteAuditParams {
  userId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  sourceApp?: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string;
  severity?: AuditSeverity;
}

/**
 * Append an audit log entry. Call from API handlers for significant actions.
 * Never throws; logs and returns on error.
 */
export async function writeAudit(params: WriteAuditParams): Promise<void> {
  try {
    const metadataJson = params.metadata ? JSON.stringify(params.metadata) : null;
    await query(
      `INSERT INTO audit_log (user_id, action, resource_type, resource_id, source_app, metadata, ip_address, severity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        params.userId,
        params.action,
        params.resourceType,
        params.resourceId ?? null,
        params.sourceApp ?? null,
        metadataJson,
        params.ipAddress ?? null,
        params.severity ?? 'info',
      ]
    );
  } catch (e) {
    console.warn('[audit] writeAudit failed:', (e as Error).message);
  }
}

export interface AuditEntry {
  id: string;
  user_id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  source_app: string | null;
  metadata: string | null;
  ip_address: string | null;
  severity: string;
  created_at: string;
}

export interface ListAuditOptions {
  userId?: string;
  sourceApp?: string;
  action?: string;
  severity?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

/**
 * List audit log entries with optional filters. For Settings/Activity viewer.
 */
export async function listAudit(options: ListAuditOptions = {}): Promise<AuditEntry[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];
  let paramIndex = 0;

  if (options.userId) {
    conditions.push('user_id = ?');
    params.push(options.userId);
    paramIndex++;
  }
  if (options.sourceApp) {
    conditions.push('source_app = ?');
    params.push(options.sourceApp);
    paramIndex++;
  }
  if (options.action) {
    conditions.push('action = ?');
    params.push(options.action);
    paramIndex++;
  }
  if (options.severity) {
    conditions.push('severity = ?');
    params.push(options.severity);
    paramIndex++;
  }
  if (options.from) {
    conditions.push('created_at >= ?');
    params.push(options.from);
    paramIndex++;
  }
  if (options.to) {
    conditions.push('created_at <= ?');
    params.push(options.to);
    paramIndex++;
  }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const limit = Math.min(Math.max(1, options.limit ?? 50), 200);
  const offset = Math.max(0, options.offset ?? 0);
  params.push(limit, offset);

  const result = await query(
    `SELECT id, user_id, action, resource_type, resource_id, source_app, metadata, ip_address, severity, created_at
     FROM audit_log ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    params
  );
  return (result.rows as AuditEntry[]) || [];
}

/**
 * Get a single audit entry by id.
 */
export async function getAuditById(id: string, userId?: string): Promise<AuditEntry | null> {
  let sql = `SELECT id, user_id, action, resource_type, resource_id, source_app, metadata, ip_address, severity, created_at
             FROM audit_log WHERE id = ?`;
  const params: unknown[] = [id];
  if (userId) {
    sql += ` AND user_id = ?`;
    params.push(userId);
  }
  const result = await query(sql, params);
  return (result.rows[0] as AuditEntry) || null;
}
