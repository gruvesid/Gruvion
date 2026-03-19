/**
 * Pulse retention — purge emails older than retention_days per project.
 * Non-destructive: only removes data beyond retention; does not touch project config.
 */
import { query } from '../database';

export interface RetentionResult {
  projectId: string;
  projectName: string;
  retentionDays: number;
  purgedEmails: number;
  purgedSignals: number;
  purgedSentiments: number;
}

const DEFAULT_RETENTION_DAYS = 90;

/**
 * Get retention_days from project config, or default.
 */
function getRetentionDays(config: Record<string, unknown> | null | undefined): number {
  if (!config || typeof config !== 'object') return DEFAULT_RETENTION_DAYS;
  const days = config.retention_days;
  if (typeof days === 'number' && days >= 1 && days <= 3650) return days;
  return DEFAULT_RETENTION_DAYS;
}

/**
 * Purge emails (and cascade: signals, sentiments) older than retention_days for a project.
 * Keeps health scores and summaries as aggregates.
 */
export async function purgeProjectRetention(
  projectId: string,
  retentionDaysOverride?: number
): Promise<RetentionResult | null> {
  const proj = await query('SELECT id, name, config FROM pulse_projects WHERE id = ?', [projectId]);
  const row = proj.rows[0] as { id?: string; name?: string; config?: string } | undefined;
  if (!row) return null;

  const config = typeof row.config === 'string' ? JSON.parse(row.config || '{}') : row.config;
  const retentionDays = retentionDaysOverride ?? getRetentionDays(config);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - retentionDays);
  const cutoffStr = cutoff.toISOString();

  // Find emails to purge
  const oldEmails = await query(
    'SELECT id FROM pulse_emails WHERE project_id = ? AND received_at < ?',
    [projectId, cutoffStr]
  );
  const emailIds = (oldEmails.rows as { id: string }[]).map((r) => r.id);
  if (emailIds.length === 0) {
    return { projectId, projectName: row.name ?? '', retentionDays, purgedEmails: 0, purgedSignals: 0, purgedSentiments: 0 };
  }

  const placeholders = emailIds.map(() => '?').join(',');
  const [delSignals, delSents, delEmails] = await Promise.all([
    query(`DELETE FROM pulse_signals WHERE email_id IN (${placeholders})`, emailIds),
    query(`DELETE FROM pulse_sentiments WHERE email_id IN (${placeholders})`, emailIds),
    query(`DELETE FROM pulse_emails WHERE id IN (${placeholders})`, emailIds),
  ]);

  return {
    projectId,
    projectName: row.name ?? '',
    retentionDays,
    purgedEmails: delEmails.rowCount ?? 0,
    purgedSignals: delSignals.rowCount ?? 0,
    purgedSentiments: delSents.rowCount ?? 0,
  };
}

/**
 * Purge retention for all projects owned by user. Safe to run periodically.
 */
export async function purgeAllProjectsRetention(userId: string): Promise<RetentionResult[]> {
  const projects = await query('SELECT id FROM pulse_projects WHERE user_id = ?', [userId]);
  const results: RetentionResult[] = [];
  for (const r of projects.rows as { id: string }[]) {
    const res = await purgeProjectRetention(r.id);
    if (res && (res.purgedEmails > 0 || res.purgedSignals > 0 || res.purgedSentiments > 0)) {
      results.push(res);
    }
  }
  return results;
}
