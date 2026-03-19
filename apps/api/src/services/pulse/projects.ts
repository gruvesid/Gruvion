/**
 * Pulse Projects — CRUD for project signal monitoring.
 */
import { query } from '../database';
import { randomUUID } from 'crypto';

export interface PulseProjectConfig {
  search_query?: string;
  retention_days?: number;
  opt_in_confirmed?: boolean;
  max_emails_per_poll?: number;
  mask_emails?: boolean;
  redact_pii?: boolean;
  health_window_days?: number;
  escalation_amber_threshold?: number;
  escalation_red_threshold?: number;
  /** Outlook-specific: mail folder to poll (e.g. 'inbox', 'sentItems') */
  folder?: string;
  /** Comma-separated extra alert email addresses */
  alert_emails?: string;
  /** Slack incoming webhook URL for RED health alerts */
  slack_webhook_url?: string;
  /** Microsoft Teams incoming webhook URL for RED health alerts */
  teams_webhook_url?: string;
  /** Comma-separated Orbit workflow IDs to trigger on RED health transition */
  orbit_workflow_ids?: string;
}

export interface PulseProject {
  id: string;
  userId: string;
  orgId?: string;
  name: string;
  connectorId: string;
  connectorInstanceId: string;
  monitoringEmail?: string;
  config: PulseProjectConfig;
  status: string;
  lastIngestedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export async function listProjects(userId: string, orgId?: string): Promise<PulseProject[]> {
  let sql = 'SELECT * FROM pulse_projects WHERE user_id = ? AND deleted_at IS NULL';
  const params: unknown[] = [userId];
  if (orgId) {
    sql += ' AND (org_id = ? OR org_id IS NULL)';
    params.push(orgId);
  }
  sql += ' ORDER BY created_at DESC';
  const result = await query(sql, params);
  return (result.rows as Record<string, unknown>[]).map(rowToProject);
}

export async function getProject(id: string, userId: string): Promise<PulseProject | null> {
  const result = await query(
    'SELECT * FROM pulse_projects WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    [id, userId]
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? rowToProject(row) : null;
}

/** Get project by id only (for scheduler/workers). */
export async function getProjectById(projectId: string): Promise<PulseProject | null> {
  const result = await query(
    'SELECT * FROM pulse_projects WHERE id = ? AND deleted_at IS NULL',
    [projectId]
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  return row ? rowToProject(row) : null;
}

/** List all active projects (for scheduler). */
export async function listAllActiveProjects(): Promise<PulseProject[]> {
  const result = await query(
    "SELECT * FROM pulse_projects WHERE status = 'active' AND deleted_at IS NULL ORDER BY created_at DESC"
  );
  return (result.rows as Record<string, unknown>[]).map(rowToProject);
}

export async function createProject(
  userId: string,
  data: {
    name: string;
    connectorId: string;
    connectorInstanceId: string;
    monitoringEmail?: string;
    config?: PulseProjectConfig;
    orgId?: string;
  }
): Promise<PulseProject> {
  const id = randomUUID();
  const config = JSON.stringify(data.config || {});
  const now = new Date().toISOString();
  await query(
    `INSERT INTO pulse_projects (id, user_id, org_id, name, connector_id, connector_instance_id, monitoring_email, config, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    [
      id,
      userId,
      data.orgId || null,
      data.name,
      data.connectorId,
      data.connectorInstanceId,
      data.monitoringEmail || null,
      config,
      now,
      now,
    ]
  );
  const proj = await getProject(id, userId);
  if (!proj) throw new Error('Failed to create project');
  return proj;
}

export async function updateProject(
  id: string,
  userId: string,
  updates: Partial<{
    name: string;
    connectorInstanceId: string;
    monitoringEmail: string;
    config: PulseProjectConfig;
    status: string;
  }>
): Promise<PulseProject | null> {
  const proj = await getProject(id, userId);
  if (!proj) return null;
  const parts: string[] = ['updated_at = ?'];
  const params: unknown[] = [new Date().toISOString()];
  if (updates.name !== undefined) {
    parts.push('name = ?');
    params.push(updates.name);
  }
  if (updates.connectorInstanceId !== undefined) {
    parts.push('connector_instance_id = ?');
    params.push(updates.connectorInstanceId);
  }
  if (updates.monitoringEmail !== undefined) {
    parts.push('monitoring_email = ?');
    params.push(updates.monitoringEmail);
  }
  if (updates.config !== undefined) {
    parts.push('config = ?');
    params.push(JSON.stringify(updates.config));
  }
  if (updates.status !== undefined) {
    parts.push('status = ?');
    params.push(updates.status);
  }
  params.push(id, userId);
  await query(`UPDATE pulse_projects SET ${parts.join(', ')} WHERE id = ? AND user_id = ?`, params);
  return getProject(id, userId);
}

/** Soft-delete: sets deleted_at; cascaded child data is preserved and can be recovered. */
export async function deleteProject(id: string, userId: string): Promise<boolean> {
  const result = await query(
    `UPDATE pulse_projects SET deleted_at = datetime('now'), updated_at = datetime('now'), status = 'deleted'
     WHERE id = ? AND user_id = ? AND deleted_at IS NULL`,
    [id, userId]
  );
  return result.rowCount > 0;
}

export async function updateLastIngested(projectId: string, at: string): Promise<void> {
  await query(
    'UPDATE pulse_projects SET last_ingested_at = ?, updated_at = ? WHERE id = ?',
    [at, at, projectId]
  );
}

function rowToProject(row: Record<string, unknown>): PulseProject {
  return {
    id: row.id as string,
    userId: row.user_id as string,
    orgId: (row.org_id as string) || undefined,
    name: row.name as string,
    connectorId: row.connector_id as string,
    connectorInstanceId: row.connector_instance_id as string,
    monitoringEmail: (row.monitoring_email as string) || undefined,
    config: (typeof row.config === 'string' ? JSON.parse(row.config || '{}') : row.config || {}) as PulseProjectConfig,
    status: (row.status as string) || 'active',
    lastIngestedAt: (row.last_ingested_at as string) || undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}
