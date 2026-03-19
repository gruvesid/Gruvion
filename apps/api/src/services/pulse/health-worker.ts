/**
 * Pulse Health Worker — compute and persist health scores.
 */
import { getProject } from './projects';
import { computeHealthScore, persistHealthScore, type HealthScore } from './health-engine';
import { cacheDelete, CacheNamespace } from '../cache';
import { emit, EventTypes } from '../events';
import { query } from '../database';
import { getUserById } from '../user';
import { sendNotificationEmail } from '../otp';
import { sendSlackAlert, sendTeamsAlert } from './webhook-notifier';

export interface HealthPayload {
  projectId: string;
  userId: string;
}

async function getPreviousHealthScore(projectId: string): Promise<HealthScore | null> {
  try {
    const result = await query(
      `SELECT score FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`,
      [projectId]
    );
    const row = result.rows[0] as { score: string } | undefined;
    return (row?.score as HealthScore) ?? null;
  } catch {
    return null;
  }
}

async function sendHealthAlert(
  userId: string,
  projectName: string,
  projectId: string,
  newScore: HealthScore,
  previousScore: HealthScore | null,
  configAlertEmails?: string
): Promise<void> {
  try {
    const user = await getUserById(userId) as { email?: string; name?: string } | null;
    const ownerEmail = user?.email;

    // Build recipient list: owner + any configured alert_emails
    const extra = configAlertEmails
      ? configAlertEmails.split(',').map((e) => e.trim()).filter(Boolean)
      : [];
    const recipients = Array.from(new Set([...(ownerEmail ? [ownerEmail] : []), ...extra]));
    if (recipients.length === 0) return;

    const isRed = newScore === 'red';
    const prevLabel = previousScore
      ? previousScore.charAt(0).toUpperCase() + previousScore.slice(1)
      : 'Unknown';
    const alertColor = isRed ? '#ef4444' : '#f59e0b';
    const alertBg = isRed ? '#fef2f2' : '#fffbeb';
    const alertTextColor = isRed ? '#991b1b' : '#92400e';
    const alertBodyColor = isRed ? '#7f1d1d' : '#78350f';
    const scoreLabel = isRed ? 'RED — At Risk' : 'AMBER — Needs Attention';
    const emoji = isRed ? '🔴' : '🟡';
    const appUrl = process.env.APP_URL || 'http://localhost:3001';
    const projectUrl = `${appUrl}/pulse/projects/${projectId}`;

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Pulse Health Alert</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:32px 16px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.06);">
        <tr><td style="background:#18181b;padding:24px 36px;">
          <span style="font-size:20px;font-weight:700;color:#fff;letter-spacing:-0.5px;">Gruveon</span>
          <span style="font-size:11px;color:#a3e635;margin-left:8px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">Pulse</span>
        </td></tr>
        <tr><td style="padding:32px 36px;">
          <div style="margin-bottom:20px;padding:16px;background:${alertBg};border-left:4px solid ${alertColor};border-radius:0 8px 8px 0;">
            <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:${alertTextColor};text-transform:uppercase;letter-spacing:0.05em;">${emoji} Health Alert</p>
            <p style="margin:0;font-size:15px;color:${alertBodyColor};">Project health has dropped to <strong>${scoreLabel}</strong></p>
          </div>
          <h2 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#18181b;">${projectName}</h2>
          <p style="margin:0 0 24px;font-size:15px;color:#52525b;line-height:1.6;">
            This project's health score has changed from <strong>${prevLabel}</strong> to <strong style="color:${alertColor};">${scoreLabel}</strong>.
            ${isRed ? 'Immediate attention may be required — please review escalations, sentiment trends, and recent activity.' : 'Review recent signals and open action items to prevent further escalation.'}
          </p>
          <a href="${projectUrl}" target="_blank" style="display:inline-block;padding:13px 28px;background:${alertColor};color:#fff;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;">
            View Project &rarr;
          </a>
        </td></tr>
        <tr><td style="background:#f9f9f9;border-top:1px solid #e4e4e7;padding:16px 36px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#71717a;">Gruveon Pulse &mdash; AI-powered email relationship health monitoring</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;

    const subject = `${emoji} Pulse Alert: "${projectName}" health is now ${newScore.toUpperCase()}`;
    await Promise.all(recipients.map((r) => sendNotificationEmail(r, subject, html)));
  } catch (e) {
    console.error('[pulse/health-worker] Failed to send health alert email:', (e as Error).message);
  }
}

export async function runHealthComputation(payload: HealthPayload): Promise<void> {
  const { projectId, userId } = payload;
  const project = await getProject(projectId, userId);
  if (!project) {
    throw new Error(`Project not found: ${projectId}`);
  }
  const config = project.config as Record<string, unknown> | undefined;
  const healthConfig = config?.health as Record<string, unknown> | undefined;

  const previousScore = await getPreviousHealthScore(projectId);
  const result = await computeHealthScore(projectId, userId, healthConfig as any);
  await persistHealthScore(projectId, userId, result);
  cacheDelete(CacheNamespace.PULSE, `health:${projectId}`).catch(() => {});
  cacheDelete(CacheNamespace.PULSE, `health-full:${projectId}`).catch(() => {});
  emit({
    type: EventTypes.PULSE_HEALTH_CHANGED,
    source_app: 'pulse',
    org_id: project.orgId ?? '',
    user_id: userId,
    payload: { projectId, projectName: project.name, score: result.score, scoreNumeric: result.scoreNumeric, factors: result.factors },
  }).catch(() => {});

  // Send alerts on RED transition, and on GREEN→AMBER transition
  const wentRed = result.score === 'red' && previousScore !== 'red';
  const wentAmber = result.score === 'amber' && previousScore === 'green';
  if (wentRed || wentAmber) {
    const alertEmails = config?.alert_emails as string | undefined;
    const slackUrl = config?.slack_webhook_url as string | undefined;
    const teamsUrl = config?.teams_webhook_url as string | undefined;
    const orbitWorkflowIds = config?.orbit_workflow_ids as string | undefined;
    const appUrl = process.env.APP_URL || 'http://localhost:3001';

    sendHealthAlert(userId, project.name, projectId, result.score, previousScore, alertEmails).catch(() => {});

    // Slack / Teams / Orbit workflows only fire on RED (not amber)
    if (wentRed) {
      if (slackUrl) {
        sendSlackAlert(slackUrl, { projectName: project.name, projectId, previousScore, appUrl }).catch(() => {});
      }
      if (teamsUrl) {
        sendTeamsAlert(teamsUrl, { projectName: project.name, projectId, previousScore, appUrl }).catch(() => {});
      }
    }

    // Trigger Orbit workflows if configured
    if (wentRed && orbitWorkflowIds) {
      const ids = orbitWorkflowIds.split(',').map((s) => s.trim()).filter(Boolean);
      const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';
      for (const wfId of ids) {
        fetch(`${process.env.API_URL || 'http://localhost:4001'}/v1/workflows/${wfId}/run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Internal-Token': process.env.INTERNAL_TOKEN || '' },
          body: JSON.stringify({
            input: {
              trigger: 'pulse_red_alert',
              projectId,
              projectName: project.name,
              previousScore,
              score: result.score,
              scoreNumeric: result.scoreNumeric,
            },
          }),
        }).catch(() => {});
      }
    }
  }
}
