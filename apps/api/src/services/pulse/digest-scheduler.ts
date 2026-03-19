/**
 * Pulse Weekly Digest Scheduler — sends a Monday 8am UTC email digest
 * summarising each active project's health, signals, and open actions.
 */
import { query } from '../database';
import { sendNotificationEmail } from '../otp';

const TICK_INTERVAL_MS = 60 * 60 * 1000; // check every hour
let lastDigestRun = 0;

const HEALTH_COLOR: Record<string, string> = {
  red: '#ef4444',
  amber: '#f59e0b',
  green: '#22c55e',
};
const HEALTH_LABEL: Record<string, string> = {
  red: '🔴 At Risk',
  amber: '🟡 Needs Attention',
  green: '🟢 Healthy',
};

export async function runDigestSchedulerTick(): Promise<void> {
  const now = new Date();
  const day = now.getUTCDay(); // 1=Monday
  const hour = now.getUTCHours();
  // Run on Mondays between 08:00–09:00 UTC
  if (day !== 1 || hour !== 8) return;
  if (Date.now() - lastDigestRun < 23 * 60 * 60 * 1000) return; // already ran this week
  lastDigestRun = Date.now();

  // Load all active projects with digest enabled
  const projectsResult = await query(
    `SELECT p.id, p.name, p.tier, p.config, p.user_id,
            u.email as owner_email, u.name as owner_name
     FROM pulse_projects p
     LEFT JOIN users u ON u.id = p.user_id
     WHERE p.status = 'active' AND (p.deleted_at IS NULL) AND (p.digest_enabled IS NULL OR p.digest_enabled = 1)
     ORDER BY p.user_id, p.name`
  );

  const projects = projectsResult.rows as {
    id: string; name: string; tier: string | null; config: string | null;
    user_id: string; owner_email: string | null; owner_name: string | null;
  }[];

  if (projects.length === 0) return;

  // Group by owner email
  const byOwner: Record<string, typeof projects> = {};
  for (const p of projects) {
    if (!p.owner_email) continue;
    if (!byOwner[p.owner_email]) byOwner[p.owner_email] = [];
    byOwner[p.owner_email].push(p);
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  let digestsSent = 0;

  for (const [ownerEmail, ownerProjects] of Object.entries(byOwner)) {
    const projectSections: string[] = [];

    for (const p of ownerProjects) {
      // Latest health score
      const healthRes = await query(
        `SELECT score, score_numeric FROM pulse_health_scores
         WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`,
        [p.id]
      );
      const health = healthRes.rows[0] as { score: string; score_numeric: number } | undefined;

      // Signal counts last 7 days
      const signalRes = await query(
        `SELECT signal_type, COUNT(*) as count FROM pulse_signals
         WHERE project_id = ? AND created_at >= ? GROUP BY signal_type`,
        [p.id, sevenDaysAgo]
      );
      const signals: Record<string, number> = {};
      for (const r of signalRes.rows as { signal_type: string; count: number }[]) {
        signals[r.signal_type] = r.count;
      }

      // Open action items count
      const actionRes = await query(
        `SELECT COUNT(*) as count FROM pulse_action_items WHERE project_id = ? AND status = 'open'`,
        [p.id]
      );
      const openActions = (actionRes.rows[0] as { count: number } | undefined)?.count ?? 0;

      // Top escalation snippet
      const snippetRes = await query(
        `SELECT ps.snippet FROM pulse_signals ps
         WHERE ps.project_id = ? AND ps.signal_type = 'escalation' AND ps.created_at >= ?
         ORDER BY ps.confidence DESC LIMIT 1`,
        [p.id, sevenDaysAgo]
      );
      const topSnippet = (snippetRes.rows[0] as { snippet?: string } | undefined)?.snippet;

      const scoreLabel = health ? (HEALTH_LABEL[health.score] ?? health.score) : '⚪ No Data';
      const scoreColor = health ? (HEALTH_COLOR[health.score] ?? '#71717a') : '#a1a1aa';
      const tierBadge = p.tier ? `<span style="font-size:11px;padding:2px 6px;border-radius:4px;background:#f4f4f5;color:#71717a;font-weight:600;margin-left:8px;">${p.tier.toUpperCase()}</span>` : '';

      projectSections.push(`
        <tr>
          <td style="padding:20px 24px;border-bottom:1px solid #e4e4e7;">
            <div style="display:flex;align-items:center;margin-bottom:10px;">
              <span style="font-size:15px;font-weight:700;color:#18181b;">${p.name}</span>${tierBadge}
              <span style="margin-left:auto;font-size:13px;font-weight:600;color:${scoreColor};">${scoreLabel}</span>
            </div>
            <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;">
              <tr>
                <td style="padding:4px 0;font-size:13px;color:#52525b;">
                  📊 Signals this week:
                  <strong style="color:#ef4444;">${signals.escalation ?? 0} escalation</strong> ·
                  <strong style="color:#f59e0b;">${signals.risk ?? 0} risk</strong> ·
                  <strong style="color:#22c55e;">${signals.appreciation ?? 0} appreciation</strong>
                </td>
              </tr>
              ${openActions > 0 ? `
              <tr>
                <td style="padding:4px 0;font-size:13px;color:#52525b;">
                  📋 Open action items: <strong style="color:#18181b;">${openActions}</strong>
                </td>
              </tr>` : ''}
              ${topSnippet ? `
              <tr>
                <td style="padding:8px 0 0;">
                  <div style="background:#fef2f2;border-left:3px solid #ef4444;border-radius:0 4px 4px 0;padding:8px 12px;font-size:12px;color:#7f1d1d;font-style:italic;">
                    ${topSnippet.slice(0, 200)}
                  </div>
                </td>
              </tr>` : ''}
            </table>
          </td>
        </tr>
      `);
    }

    const ownerName = ownerProjects[0]?.owner_name?.split(' ')[0] || 'there';
    const totalRed = ownerProjects.length; // placeholder — full count loaded above
    const dateStr = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>Weekly Pulse Digest — Gruveon</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;background:#f4f4f5;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.06);">
        <tr><td style="background:#18181b;padding:20px 32px;">
          <span style="font-size:18px;font-weight:700;color:#fff;">Gruveon</span>
          <span style="font-size:11px;color:#a3e635;margin-left:8px;font-weight:600;text-transform:uppercase;">Pulse</span>
          <span style="float:right;font-size:12px;color:#71717a;line-height:28px;">Weekly Digest</span>
        </td></tr>
        <tr><td style="padding:28px 32px 16px;">
          <h2 style="margin:0 0 6px;font-size:20px;font-weight:700;color:#18181b;">Good morning, ${ownerName} 👋</h2>
          <p style="margin:0 0 24px;font-size:14px;color:#71717a;">Here's your account health digest for the week of ${dateStr}.</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;">
            ${projectSections.join('')}
          </table>
          <p style="margin:20px 0 0;font-size:13px;color:#a1a1aa;text-align:center;">
            To manage your digest settings, visit Pulse → Project Settings → Notifications.
          </p>
        </td></tr>
        <tr><td style="background:#f9f9f9;border-top:1px solid #e4e4e7;padding:16px 32px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#71717a;">Gruveon Pulse &mdash; Weekly Account Health Digest</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    const subject = `[Pulse Digest] Weekly account health report — ${dateStr}`;

    // Collect unique additional recipients from each project's config.alert_emails
    const extraEmails = new Set<string>();
    for (const p of ownerProjects) {
      try {
        const cfg = p.config ? JSON.parse(p.config) : {};
        if (Array.isArray(cfg.alert_emails)) {
          for (const e of cfg.alert_emails as string[]) {
            const em = (e || '').trim().toLowerCase();
            if (em && em !== ownerEmail.toLowerCase()) extraEmails.add(em);
          }
        }
      } catch { /* ignore malformed config */ }
    }

    const { sent } = await sendNotificationEmail(ownerEmail, subject, html);
    if (sent) {
      console.log(`[pulse-digest] Weekly digest sent to ${ownerEmail} (${ownerProjects.length} projects)`);
    } else {
      console.log(`[pulse-digest] (no SMTP) Would have sent weekly digest to ${ownerEmail}`);
    }
    for (const extra of extraEmails) {
      await sendNotificationEmail(extra, subject, html).catch(() => {});
      console.log(`[pulse-digest] Weekly digest CC'd to ${extra}`);
    }
    digestsSent++;
  }

  console.log(`[pulse-digest] Weekly digest run complete — ${digestsSent} owner(s) notified`);
}

export function startPulseDigestScheduler(): ReturnType<typeof setInterval> {
  runDigestSchedulerTick().catch((e) =>
    console.error('[pulse-digest] Tick error:', (e as Error).message)
  );
  const timer = setInterval(() => {
    runDigestSchedulerTick().catch((e) =>
      console.error('[pulse-digest] Tick error:', (e as Error).message)
    );
  }, TICK_INTERVAL_MS);
  console.log('[pulse-digest] Weekly digest scheduler started (Mondays 08:00 UTC)');
  return timer;
}
