import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import {
  listSchedules,
  getScheduleById,
  getScheduleByWebhookToken,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  regenerateWebhookToken,
  type CreateScheduleParams,
  type TriggerType,
} from '../services/scheduler';
import { runWorkflowById } from '../routes/orbit';

const scheduler = new Hono();

/** Ensure workflow exists and belongs to user */
async function getWorkflowForUser(workflowId: string, userId: string): Promise<{ id: string } | null> {
  const result = await query('SELECT id FROM orbit_workflows WHERE id = ? AND user_id = ?', [workflowId, userId]);
  return (result.rows[0] as { id: string }) || null;
}

/** GET /v1/workflows/:id/schedules — List schedules for workflow */
scheduler.get('/workflows/:id/schedules', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const wf = await getWorkflowForUser(workflowId, user.id);
  if (!wf) return c.json({ error: 'Workflow not found' }, 404);

  const schedules = await listSchedules(workflowId, user.id);
  const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');

  return c.json({
    schedules: schedules.map((s) => ({
      id: s.id,
      workflowId: s.workflow_id,
      triggerType: s.trigger_type,
      cronExpr: s.cron_expr,
      cronTimezone: s.cron_timezone,
      isActive: s.is_active === 1,
      lastRunAt: s.last_run_at,
      nextRunAt: s.next_run_at,
      runCount: s.run_count,
      createdAt: s.created_at,
      webhookUrl: s.trigger_type === 'webhook' && s.webhook_token ? `${apiUrl}/v1/webhooks/workflow/${s.webhook_token}` : null,
    })),
  });
});

/** POST /v1/workflows/:id/schedules — Create schedule */
scheduler.post('/workflows/:id/schedules', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const wf = await getWorkflowForUser(workflowId, user.id);
  if (!wf) return c.json({ error: 'Workflow not found' }, 404);

  const body = await c.req.json().catch(() => ({}));
  const triggerType = (body.triggerType || body.trigger_type) as TriggerType;
  if (!['cron', 'webhook', 'manual'].includes(triggerType)) {
    return c.json({ error: 'triggerType must be cron, webhook, or manual' }, 400);
  }

  const params: CreateScheduleParams = {
    workflowId,
    userId: user.id,
    triggerType,
    cronExpr: body.cronExpr ?? body.cron_expr,
    cronTimezone: body.cronTimezone ?? body.cron_timezone ?? 'UTC',
  };

  if (triggerType === 'cron' && !params.cronExpr) {
    return c.json({ error: 'cronExpr is required for cron trigger' }, 400);
  }

  const { schedule, webhookToken } = await createSchedule(params);
  const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');

  return c.json({
    schedule: {
      id: schedule.id,
      workflowId: schedule.workflow_id,
      triggerType: schedule.trigger_type,
      cronExpr: schedule.cron_expr,
      cronTimezone: schedule.cron_timezone,
      isActive: schedule.is_active === 1,
      nextRunAt: schedule.next_run_at,
      runCount: schedule.run_count,
      createdAt: schedule.created_at,
      webhookUrl: schedule.trigger_type === 'webhook' ? `${apiUrl}/v1/webhooks/workflow/${schedule.webhook_token}` : null,
      webhookToken: webhookToken ?? undefined,
    },
    message: webhookToken ? 'Save webhook_token securely — you need it to trigger this workflow.' : undefined,
  });
});

/** PUT /v1/workflows/:id/schedules/:sid — Update schedule */
scheduler.put('/workflows/:id/schedules/:sid', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const scheduleId = c.req.param('sid');
  const wf = await getWorkflowForUser(workflowId, user.id);
  if (!wf) return c.json({ error: 'Workflow not found' }, 404);

  const existing = await getScheduleById(scheduleId, user.id);
  if (!existing || existing.workflow_id !== workflowId) return c.json({ error: 'Schedule not found' }, 404);

  const body = await c.req.json().catch(() => ({}));
  const updated = await updateSchedule(scheduleId, user.id, {
    cronExpr: body.cronExpr ?? body.cron_expr,
    cronTimezone: body.cronTimezone ?? body.cron_timezone,
    isActive: body.isActive ?? body.is_active,
  });
  if (!updated) return c.json({ error: 'Update failed' }, 500);

  return c.json({
    schedule: {
      id: updated.id,
      workflowId: updated.workflow_id,
      triggerType: updated.trigger_type,
      cronExpr: updated.cron_expr,
      cronTimezone: updated.cron_timezone,
      isActive: updated.is_active === 1,
      lastRunAt: updated.last_run_at,
      nextRunAt: updated.next_run_at,
      runCount: updated.run_count,
    },
  });
});

/** DELETE /v1/workflows/:id/schedules/:sid — Remove schedule */
scheduler.delete('/workflows/:id/schedules/:sid', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const scheduleId = c.req.param('sid');
  const wf = await getWorkflowForUser(workflowId, user.id);
  if (!wf) return c.json({ error: 'Workflow not found' }, 404);

  const deleted = await deleteSchedule(scheduleId, user.id);
  if (!deleted) return c.json({ error: 'Schedule not found' }, 404);
  return c.json({ message: 'Schedule deleted' });
});

/** POST /v1/workflows/:id/schedules/:sid/regenerate-webhook — Regenerate webhook token */
scheduler.post('/workflows/:id/schedules/:sid/regenerate-webhook', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const scheduleId = c.req.param('sid');
  const wf = await getWorkflowForUser(workflowId, user.id);
  if (!wf) return c.json({ error: 'Workflow not found' }, 404);

  const result = await regenerateWebhookToken(scheduleId, user.id);
  if (!result) return c.json({ error: 'Schedule not found or not a webhook schedule' }, 404);

  const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  return c.json({
    webhookUrl: `${apiUrl}/v1/webhooks/workflow/${result.webhookToken}`,
    webhookToken: result.webhookToken,
    message: 'Save webhook_token securely — it will not be shown again.',
  });
});

/** POST /v1/webhooks/workflow/:token — Public webhook trigger (no JWT) */
scheduler.post('/webhooks/workflow/:token', async (c) => {
  const token = c.req.param('token');
  const body = await c.req.json().catch(() => ({}));
  const input = body.input ?? body.trigger_input ?? '';

  const schedule = await getScheduleByWebhookToken(token);
  if (!schedule) return c.json({ error: 'Invalid or inactive webhook token' }, 404);

  const result = await runWorkflowById(schedule.workflow_id, schedule.user_id, input);
  if (!result.success) {
    return c.json({ error: result.error || 'Workflow run failed' }, 500);
  }

  return c.json({
    run_id: result.runId,
    message: 'Workflow triggered',
  });
});

export default scheduler;
