import { randomBytes } from 'crypto';
import { query } from './database';

let cronParser: typeof import('cron-parser') | null = null;
try {
  cronParser = require('cron-parser');
} catch {
  cronParser = null;
}

export type TriggerType = 'cron' | 'webhook' | 'manual';

export interface WorkflowSchedule {
  id: string;
  user_id: string;
  workflow_id: string;
  trigger_type: string;
  cron_expr: string | null;
  cron_timezone: string | null;
  webhook_token: string | null;
  is_active: number;
  last_run_at: string | null;
  next_run_at: string | null;
  run_count: number;
  created_at: string;
}

export interface CreateScheduleParams {
  workflowId: string;
  userId: string;
  triggerType: TriggerType;
  cronExpr?: string;
  cronTimezone?: string;
}

/**
 * Generate a secure random token for webhook auth.
 */
export function generateWebhookToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * Compute next run time from cron expression in given timezone.
 * Returns SQLite datetime string (UTC) or null if invalid.
 */
export function computeNextRunAt(cronExpr: string, timezone: string = 'UTC'): string | null {
  if (!cronParser) return null;
  try {
    const interval = cronParser.parseExpression(cronExpr, { tz: timezone });
    const next = interval.next();
    const date = typeof (next as any).toDate === 'function' ? (next as any).toDate() : next;
    return new Date(date).toISOString().replace('T', ' ').slice(0, 19);
  } catch {
    return null;
  }
}

/**
 * List schedules for a workflow (user-scoped).
 */
export async function listSchedules(workflowId: string, userId: string): Promise<WorkflowSchedule[]> {
  const result = await query(
    `SELECT * FROM workflow_schedules WHERE workflow_id = ? AND user_id = ? ORDER BY created_at ASC`,
    [workflowId, userId]
  );
  return (result.rows as WorkflowSchedule[]) || [];
}

/**
 * Get a single schedule by id (user-scoped).
 */
export async function getScheduleById(scheduleId: string, userId: string): Promise<WorkflowSchedule | null> {
  const result = await query(
    'SELECT * FROM workflow_schedules WHERE id = ? AND user_id = ?',
    [scheduleId, userId]
  );
  return (result.rows[0] as WorkflowSchedule) || null;
}

/**
 * Get schedule by webhook token (for public webhook trigger).
 */
export async function getScheduleByWebhookToken(token: string): Promise<WorkflowSchedule | null> {
  const result = await query(
    'SELECT * FROM workflow_schedules WHERE webhook_token = ? AND is_active = 1',
    [token]
  );
  return (result.rows[0] as WorkflowSchedule) || null;
}

/**
 * Create a new schedule. For webhook type, generates and returns the token.
 */
export async function createSchedule(params: CreateScheduleParams): Promise<{ schedule: WorkflowSchedule; webhookToken?: string }> {
  const id = randomBytes(16).toString('hex').toLowerCase();
  const { workflowId, userId, triggerType, cronExpr, cronTimezone = 'UTC' } = params;

  let webhookToken: string | undefined;
  let nextRunAt: string | null = null;

  if (triggerType === 'webhook') {
    webhookToken = generateWebhookToken();
  } else if (triggerType === 'cron' && cronExpr) {
    nextRunAt = computeNextRunAt(cronExpr, cronTimezone);
  }

  await query(
    `INSERT INTO workflow_schedules (id, user_id, workflow_id, trigger_type, cron_expr, cron_timezone, webhook_token, is_active, next_run_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [id, userId, workflowId, triggerType, cronExpr || null, triggerType === 'cron' ? cronTimezone : null, webhookToken || null, nextRunAt]
  );

  const row = await query('SELECT * FROM workflow_schedules WHERE id = ?', [id]);
  const schedule = row.rows[0] as WorkflowSchedule;
  return { schedule, webhookToken };
}

/**
 * Update schedule (cron expr, timezone, or is_active).
 */
export async function updateSchedule(
  scheduleId: string,
  userId: string,
  updates: { cronExpr?: string; cronTimezone?: string; isActive?: boolean }
): Promise<WorkflowSchedule | null> {
  const existing = await getScheduleById(scheduleId, userId);
  if (!existing) return null;

  let nextRunAt = existing.next_run_at;
  if (updates.cronExpr !== undefined && existing.trigger_type === 'cron') {
    nextRunAt = computeNextRunAt(updates.cronExpr, updates.cronTimezone ?? existing.cron_timezone ?? 'UTC');
  }
  if (updates.isActive !== undefined) {
    if (!updates.isActive) nextRunAt = null;
    else if (existing.trigger_type === 'cron' && existing.cron_expr) {
      nextRunAt = computeNextRunAt(updates.cronExpr ?? existing.cron_expr, updates.cronTimezone ?? existing.cron_timezone ?? 'UTC');
    }
  }

  const cronExpr = updates.cronExpr !== undefined ? updates.cronExpr : existing.cron_expr;
  const cronTimezone = updates.cronTimezone !== undefined ? updates.cronTimezone : existing.cron_timezone;
  const isActive = updates.isActive !== undefined ? (updates.isActive ? 1 : 0) : existing.is_active;

  await query(
    `UPDATE workflow_schedules SET cron_expr = ?, cron_timezone = ?, is_active = ?, next_run_at = ?
     WHERE id = ? AND user_id = ?`,
    [cronExpr, cronTimezone, isActive, nextRunAt, scheduleId, userId]
  );

  const row = await query('SELECT * FROM workflow_schedules WHERE id = ?', [scheduleId]);
  return (row.rows[0] as WorkflowSchedule) || null;
}

/**
 * Delete a schedule.
 */
export async function deleteSchedule(scheduleId: string, userId: string): Promise<boolean> {
  const result = await query('DELETE FROM workflow_schedules WHERE id = ? AND user_id = ?', [scheduleId, userId]);
  return (result.rowCount ?? 0) > 0;
}

/**
 * Regenerate webhook token for a schedule. Returns new token (only time it's visible).
 */
export async function regenerateWebhookToken(scheduleId: string, userId: string): Promise<{ schedule: WorkflowSchedule; webhookToken: string } | null> {
  const existing = await getScheduleById(scheduleId, userId);
  if (!existing || existing.trigger_type !== 'webhook') return null;

  const webhookToken = generateWebhookToken();
  await query(
    'UPDATE workflow_schedules SET webhook_token = ? WHERE id = ? AND user_id = ?',
    [webhookToken, scheduleId, userId]
  );
  const row = await query('SELECT * FROM workflow_schedules WHERE id = ?', [scheduleId]);
  const schedule = row.rows[0] as WorkflowSchedule;
  return { schedule, webhookToken };
}

/**
 * Get all cron schedules that are due (next_run_at <= now, is_active = 1).
 */
export async function getDueCronSchedules(): Promise<WorkflowSchedule[]> {
  const result = await query(
    `SELECT * FROM workflow_schedules
     WHERE trigger_type = 'cron' AND is_active = 1 AND next_run_at IS NOT NULL AND next_run_at <= datetime('now')`
  );
  return (result.rows as WorkflowSchedule[]) || [];
}

/**
 * Update last run and compute next run for a cron schedule.
 */
export async function markScheduleRunAndNext(schedule: WorkflowSchedule): Promise<void> {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const nextRunAt = schedule.cron_expr
    ? computeNextRunAt(schedule.cron_expr, schedule.cron_timezone || 'UTC')
    : null;
  await query(
    `UPDATE workflow_schedules SET last_run_at = ?, next_run_at = ?, run_count = run_count + 1
     WHERE id = ?`,
    [now, nextRunAt, schedule.id]
  );
}

const TICK_MS = 60 * 1000; // 60 seconds

/**
 * Start the cron runner: every 60s, run due workflow_schedules (trigger_type = cron).
 * Call once at app startup.
 */
export function startCronRunner(): ReturnType<typeof setInterval> {
  if (!cronParser) {
    console.warn('[workflow-scheduler] cron-parser not installed — cron schedules will not run. Run: pnpm add cron-parser --filter api');
  }
  const runTick = async () => {
    try {
      const due = await getDueCronSchedules();
      const { runWorkflowById } = await import('../routes/orbit');
      for (const schedule of due) {
        const result = await runWorkflowById(schedule.workflow_id, schedule.user_id, '');
        await markScheduleRunAndNext(schedule);
        console.log(
          `[workflow-scheduler] Ran schedule ${schedule.id} (workflow ${schedule.workflow_id}) — runId: ${result.runId}${result.error ? ` error: ${result.error}` : ''}`
        );
      }
    } catch (e: any) {
      console.error('[workflow-scheduler] Cron tick error:', e.message);
    }
  };

  runTick();
  const timer = setInterval(runTick, TICK_MS);
  console.log('[workflow-scheduler] Cron runner started (every 60s)');
  return timer;
}
