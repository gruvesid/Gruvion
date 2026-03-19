/**
 * Pulse SLA Worker — checks email response SLAs every 30 minutes.
 * For each active SLA rule, finds unreplied emails older than window_hours
 * and sends an alert email to the configured address.
 */
import { query } from '../database';
import { sendNotificationEmail } from '../otp';

const TICK_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes

export async function runSlaWorkerTick(): Promise<void> {
  // Load all active SLA rules with project info
  const rulesResult = await query(
    `SELECT r.id, r.project_id, r.name, r.window_hours, r.applies_to, r.alert_email,
            p.name as project_name, p.user_id,
            u.email as owner_email
     FROM pulse_sla_rules r
     JOIN pulse_projects p ON p.id = r.project_id
     LEFT JOIN users u ON u.id = p.user_id
     WHERE r.active = 1 AND p.status = 'active'`
  );

  const rules = rulesResult.rows as {
    id: string;
    project_id: string;
    name: string;
    window_hours: number;
    applies_to: string;
    alert_email: string | null;
    project_name: string;
    user_id: string;
    owner_email: string | null;
  }[];

  if (rules.length === 0) return;

  let alertsSent = 0;

  for (const rule of rules) {
    const windowMs = rule.window_hours * 60 * 60 * 1000;
    const cutoff = new Date(Date.now() - windowMs).toISOString();

    // Find emails that:
    // 1. Are older than the SLA window
    // 2. Have no reply (replied_at IS NULL)
    // 3. Have not already been alerted for this breach
    let emailSql = `
      SELECT e.id, e.subject, e.sender_email, e.sender_name, e.received_at
      FROM pulse_emails e
      WHERE e.project_id = ?
        AND e.received_at < ?
        AND e.replied_at IS NULL
        AND e.sla_alerted_at IS NULL`;

    const emailParams: unknown[] = [rule.project_id, cutoff];

    // Filter by signal type if rule applies to specific signal types
    if (rule.applies_to !== 'all') {
      emailSql += `
        AND EXISTS (
          SELECT 1 FROM pulse_signals ps
          WHERE ps.email_id = e.id AND ps.signal_type = ?
        )`;
      emailParams.push(rule.applies_to);
    }

    emailSql += ` ORDER BY e.received_at ASC LIMIT 20`;

    const breachedEmails = await query(emailSql, emailParams);
    const emails = breachedEmails.rows as {
      id: string; subject: string; sender_email: string;
      sender_name: string | null; received_at: string;
    }[];

    if (emails.length === 0) continue;

    const alertTo = rule.alert_email || rule.owner_email;
    if (!alertTo) continue;

    // Build alert email
    const hoursStr = rule.window_hours >= 24
      ? `${Math.round(rule.window_hours / 24)} day(s)`
      : `${rule.window_hours} hour(s)`;

    const emailRows = emails
      .slice(0, 10)
      .map(
        (e) =>
          `<tr>
            <td style="padding:8px 12px;border-bottom:1px solid #e4e4e7;font-size:13px;color:#18181b;">${
              e.sender_name || e.sender_email
            }</td>
            <td style="padding:8px 12px;border-bottom:1px solid #e4e4e7;font-size:13px;color:#52525b;">${
              (e.subject || '(no subject)').slice(0, 80)
            }</td>
            <td style="padding:8px 12px;border-bottom:1px solid #e4e4e7;font-size:13px;color:#71717a;white-space:nowrap;">${
              new Date(e.received_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
            }</td>
          </tr>`
      )
      .join('');

    const moreCount = emails.length > 10 ? emails.length - 10 : 0;

    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /><title>SLA Breach Alert — Gruveon</title></head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;background:#f4f4f5;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.06);">
        <tr><td style="background:#18181b;padding:20px 32px;">
          <span style="font-size:18px;font-weight:700;color:#fff;">Gruveon</span>
          <span style="font-size:11px;color:#a3e635;margin-left:8px;font-weight:600;text-transform:uppercase;">Pulse</span>
        </td></tr>
        <tr><td style="padding:32px;">
          <div style="background:#fef2f2;border-left:4px solid #ef4444;border-radius:0 6px 6px 0;padding:12px 16px;margin-bottom:24px;">
            <p style="margin:0;font-size:13px;font-weight:700;color:#991b1b;">⚠ SLA Breach — Response time exceeded</p>
          </div>
          <h2 style="margin:0 0 8px;font-size:20px;font-weight:700;color:#18181b;">${rule.name}</h2>
          <p style="margin:0 0 20px;font-size:14px;color:#52525b;">
            <strong>${emails.length} email${emails.length !== 1 ? 's' : ''}</strong> in
            <strong>${rule.project_name}</strong> ${emails.length !== 1 ? 'have' : 'has'} not been
            replied to within <strong>${hoursStr}</strong>.
          </p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;">
            <thead>
              <tr style="background:#f9f9f9;">
                <th style="padding:10px 12px;text-align:left;font-size:12px;font-weight:600;color:#71717a;text-transform:uppercase;">From</th>
                <th style="padding:10px 12px;text-align:left;font-size:12px;font-weight:600;color:#71717a;text-transform:uppercase;">Subject</th>
                <th style="padding:10px 12px;text-align:left;font-size:12px;font-weight:600;color:#71717a;text-transform:uppercase;">Received</th>
              </tr>
            </thead>
            <tbody>${emailRows}</tbody>
          </table>
          ${moreCount > 0 ? `<p style="margin:10px 0 0;font-size:13px;color:#71717a;">…and ${moreCount} more.</p>` : ''}
          <p style="margin:24px 0 0;font-size:13px;color:#a1a1aa;">
            Rule: <em>${rule.name}</em> · Project: <em>${rule.project_name}</em> · SLA window: ${hoursStr}
          </p>
        </td></tr>
        <tr><td style="background:#f9f9f9;border-top:1px solid #e4e4e7;padding:16px 32px;text-align:center;">
          <p style="margin:0;font-size:12px;color:#71717a;">Gruveon Pulse · Automated SLA Alert</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

    const subject = `[Pulse SLA] ${emails.length} unanswered email${emails.length !== 1 ? 's' : ''} in ${rule.project_name} (${hoursStr})`;
    const { sent } = await sendNotificationEmail(alertTo, subject, html);

    if (sent || process.env.NODE_ENV !== 'production') {
      // Mark emails as alerted so we don't re-alert on next tick
      const ids = emails.map((e) => e.id);
      const placeholders = ids.map(() => '?').join(',');
      await query(
        `UPDATE pulse_emails SET sla_alerted_at = datetime('now') WHERE id IN (${placeholders})`,
        ids
      );
      alertsSent++;
      if (sent) {
        console.log(
          `[pulse-sla-worker] Alert sent to ${alertTo} for rule "${rule.name}" (${emails.length} emails)`
        );
      } else {
        console.log(
          `[pulse-sla-worker] (no SMTP) SLA breach: rule "${rule.name}", ${emails.length} unreplied emails in ${rule.project_name}`
        );
      }
    }
  }

  if (alertsSent > 0) {
    console.log(`[pulse-sla-worker] Processed ${alertsSent} SLA breach alert(s)`);
  }
}

export function startPulseSlaWorker(): ReturnType<typeof setInterval> {
  runSlaWorkerTick().catch((e) =>
    console.error('[pulse-sla-worker] Tick error:', (e as Error).message)
  );
  const timer = setInterval(() => {
    runSlaWorkerTick().catch((e) =>
      console.error('[pulse-sla-worker] Tick error:', (e as Error).message)
    );
  }, TICK_INTERVAL_MS);
  console.log('[pulse-sla-worker] SLA breach checker started (every 30m)');
  return timer;
}
