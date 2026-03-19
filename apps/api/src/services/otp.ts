import { randomInt } from 'crypto';
import nodemailer from 'nodemailer';
import { query } from './database';

const OTP_EXPIRY_MINUTES = 10;
const MAX_ATTEMPTS = 5;

export function generateOTP(): string {
  return String(randomInt(100000, 999999));
}

/** Store OTP in database (persists across API restarts). Uses SMTP from .env to send email. */
export async function storeOTP(
  email: string,
  purpose: 'verify-email' | 'reset-password',
  code: string
): Promise<void> {
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();
  await query(
    `DELETE FROM otp_tokens WHERE LOWER(email) = LOWER($1) AND purpose = $2`,
    [email, purpose]
  );
  await query(
    `INSERT INTO otp_tokens (email, purpose, code, expires_at) VALUES ($1, $2, $3, $4)`,
    [email.toLowerCase(), purpose, code, expiresAt]
  );
}

/** Verify OTP from database. Returns valid or error message. */
export async function verifyOTP(
  email: string,
  purpose: 'verify-email' | 'reset-password',
  code: string
): Promise<{ valid: boolean; error?: string }> {
  const result = await query(
    `SELECT id, code, attempts, expires_at FROM otp_tokens WHERE LOWER(email) = LOWER($1) AND purpose = $2 ORDER BY created_at DESC LIMIT 1`,
    [email, purpose]
  );
  const row = result.rows[0] as { id: string; code: string; attempts: number; expires_at: string } | undefined;

  if (!row) {
    return { valid: false, error: 'No OTP found. Please request a new one.' };
  }

  const now = new Date();
  const expiresAt = new Date(row.expires_at);
  if (now > expiresAt) {
    await query(`DELETE FROM otp_tokens WHERE id = $1`, [row.id]);
    return { valid: false, error: 'OTP has expired. Please request a new one.' };
  }

  const attempts = (row.attempts || 0) + 1;
  await query(`UPDATE otp_tokens SET attempts = $1 WHERE id = $2`, [attempts, row.id]);

  if (attempts > MAX_ATTEMPTS) {
    await query(`DELETE FROM otp_tokens WHERE id = $1`, [row.id]);
    return { valid: false, error: 'Too many attempts. Please request a new OTP.' };
  }

  if (row.code !== code) {
    return { valid: false, error: 'Invalid OTP code.' };
  }

  await query(`DELETE FROM otp_tokens WHERE id = $1`, [row.id]);
  return { valid: true };
}

// ─── Email Sending ───

let transporter: nodemailer.Transporter | null = null;

function getTransporter() {
  if (transporter) return transporter;

  const smtpHost = process.env.SMTP_HOST;
  const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
  const smtpUser = process.env.SMTP_USER;
  const smtpPass = process.env.SMTP_PASS;

  if (smtpHost && smtpUser && smtpPass) {
    transporter = nodemailer.createTransport({
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });
    console.log(`[otp] SMTP configured: ${smtpHost}:${smtpPort}`);
  } else {
    console.log(
      '[otp] No SMTP configured — set SMTP_HOST, SMTP_USER, SMTP_PASS in .env. OTPs and notifications will not be sent.'
    );
    transporter = null;
  }

  return transporter;
}

// ─── Shared HTML Layout ───

function emailLayout(content: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Gruveon by Gruve</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.06);">
          <tr>
            <td style="background:#18181b;padding:24px 36px;">
              <span style="font-size:20px;font-weight:700;color:#ffffff;letter-spacing:-0.5px;">Gruveon</span>
              <span style="font-size:11px;color:#a3e635;margin-left:8px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;">by Gruve</span>
            </td>
          </tr>
          <tr>
            <td style="padding:36px 36px 28px;">
              ${content}
            </td>
          </tr>
          <tr>
            <td style="background:#f9f9f9;border-top:1px solid #e4e4e7;padding:18px 36px;text-align:center;">
              <p style="margin:0;font-size:12px;color:#71717a;line-height:1.6;">
                Gruveon &mdash; Intelligent CRM Migration &bull; Gruve<br/>
                <span style="color:#a1a1aa;">If you did not expect this email, you can safely ignore it.</span>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function ctaButton(href: string, text: string): string {
  return `<a href="${href}" target="_blank" style="display:inline-block;margin-top:4px;padding:13px 28px;background:#a3e635;color:#000000;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;">
    ${text} &rarr;
  </a>`;
}

function infoBox(bgColor: string, borderColor: string, textColor: string, text: string): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;">
    <tr>
      <td style="background:${bgColor};border-left:3px solid ${borderColor};border-radius:0 6px 6px 0;padding:12px 16px;">
        <p style="margin:0;font-size:13px;color:${textColor};">${text}</p>
      </td>
    </tr>
  </table>`;
}

// ─── Email Functions ───

export async function sendOTPEmail(
  email: string,
  code: string,
  purpose: 'verify-email' | 'reset-password'
): Promise<{ sent: boolean; devCode?: string }> {
  const isVerify = purpose === 'verify-email';
  const subject = isVerify
    ? 'Verify your email address — Gruveon'
    : 'Your password reset code — Gruveon';

  const headingText = isVerify ? 'Verify your email address' : 'Reset your password';
  const introText = isVerify
    ? 'Thanks for signing up for Gruveon. Enter the verification code below to confirm your email address and activate your account.'
    : 'We received a request to reset your Gruveon account password. Use the code below to set a new password.';
  const noteText = isVerify
    ? "Didn't create a Gruveon account? You can safely ignore this email."
    : "Didn't request a reset? Your account is safe — you can ignore this email.";

  const html = emailLayout(`
    <h2 style="margin:0 0 10px;font-size:22px;font-weight:700;color:#18181b;">${headingText}</h2>
    <p style="margin:0 0 28px;font-size:15px;color:#52525b;line-height:1.6;">${introText}</p>

    <p style="margin:0 0 10px;font-size:12px;font-weight:600;color:#71717a;text-transform:uppercase;letter-spacing:0.05em;">Your ${isVerify ? 'verification' : 'reset'} code</p>
    <div style="background:#f4f4f5;border-radius:10px;padding:24px;text-align:center;margin-bottom:24px;">
      <span style="font-size:42px;font-weight:800;letter-spacing:14px;color:#18181b;font-variant-numeric:tabular-nums;">${code}</span>
    </div>

    ${infoBox('#fef9c3', '#eab308', '#713f12', `<strong>This code expires in ${OTP_EXPIRY_MINUTES} minutes.</strong> Do not share it with anyone.`)}

    <p style="margin:0;font-size:13px;color:#a1a1aa;">${noteText}</p>
  `);

  const transport = getTransporter();

  if (transport) {
    try {
      await transport.sendMail({
        from: process.env.SMTP_FROM || '"Gruveon" <gruvesid@gmail.com>',
        to: email,
        subject,
        html,
      });
      console.log(`[otp] Email sent to ${email} (${purpose})`);
      return { sent: true };
    } catch (err: any) {
      console.error(`[otp] Failed to send email to ${email}:`, err.message);
    }
  }

  // Dev mode — log OTP to console
  console.log(`\n${'='.repeat(50)}`);
  console.log(`  OTP for ${email} (${purpose}): ${code}`);
  console.log(`${'='.repeat(50)}\n`);

  return { sent: false, devCode: code };
}

/** Send a generic notification email. Uses same SMTP as OTP. */
export async function sendNotificationEmail(
  to: string,
  subject: string,
  htmlBody: string
): Promise<{ sent: boolean }> {
  const transport = getTransporter();
  if (transport) {
    try {
      await transport.sendMail({
        from: process.env.SMTP_FROM || '"Gruveon" <gruvesid@gmail.com>',
        to,
        subject,
        html: htmlBody,
      });
      console.log(`[notification] Email sent to ${to}: ${subject}`);
      return { sent: true };
    } catch (err: any) {
      console.error(`[notification] Failed to send to ${to}:`, err.message);
      return { sent: false };
    }
  }
  console.log(`[notification] No SMTP configured — would have sent to ${to}: ${subject}`);
  return { sent: false };
}

/** Admin email for trial requests. */
const ADMIN_TRIAL_EMAIL = process.env.ADMIN_TRIAL_EMAIL || 'siddhrajsinh.atodaria@gruve.ai';

/** Send trial request notification to admin. */
export async function sendTrialRequestToAdmin(data: {
  email: string;
  name: string;
  company?: string;
  loginUrl: string;
}): Promise<{ sent: boolean }> {
  const subject = `[Gruveon] New trial request — ${data.name} (${data.email})`;
  const adminPanelUrl = data.loginUrl.replace('/login', '/admin/trial-requests');

  const html = emailLayout(`
    <h2 style="margin:0 0 8px;font-size:22px;font-weight:700;color:#18181b;">New Trial Request</h2>
    <p style="margin:0 0 28px;font-size:15px;color:#52525b;">A new user has requested access to Gruveon. Review and approve from the admin panel.</p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;border:1px solid #e4e4e7;border-radius:8px;overflow:hidden;">
      <tr>
        <td style="padding:12px 18px;background:#f9f9f9;border-bottom:1px solid #e4e4e7;">
          <span style="font-size:12px;font-weight:600;color:#71717a;text-transform:uppercase;letter-spacing:0.05em;">Requester Details</span>
        </td>
      </tr>
      <tr>
        <td style="padding:16px 18px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="padding:5px 0;width:80px;font-size:13px;font-weight:600;color:#71717a;vertical-align:top;">Name</td>
              <td style="padding:5px 0;font-size:14px;color:#18181b;font-weight:500;">${data.name}</td>
            </tr>
            <tr>
              <td style="padding:5px 0;font-size:13px;font-weight:600;color:#71717a;vertical-align:top;">Email</td>
              <td style="padding:5px 0;font-size:14px;color:#18181b;">
                <a href="mailto:${data.email}" style="color:#18181b;">${data.email}</a>
              </td>
            </tr>
            ${data.company ? `
            <tr>
              <td style="padding:5px 0;font-size:13px;font-weight:600;color:#71717a;vertical-align:top;">Company</td>
              <td style="padding:5px 0;font-size:14px;color:#18181b;">${data.company}</td>
            </tr>` : ''}
          </table>
        </td>
      </tr>
    </table>

    ${ctaButton(adminPanelUrl, 'Review in Admin Panel')}

    <p style="margin:18px 0 0;font-size:13px;color:#a1a1aa;">
      Or navigate to <strong>Admin Panel → Trial Requests</strong> to approve or reject.
    </p>
  `);

  return sendNotificationEmail(ADMIN_TRIAL_EMAIL, subject, html);
}

/** Send activation email to user after admin approves trial. */
export async function sendActivationEmail(
  to: string,
  name: string,
  activationUrl: string,
  trialDays: number = 30
): Promise<{ sent: boolean }> {
  const subject = 'Your Gruveon trial is approved — Activate your account';
  const firstName = name.split(' ')[0] || name;

  const html = emailLayout(`
    <h2 style="margin:0 0 10px;font-size:22px;font-weight:700;color:#18181b;">Welcome to Gruveon, ${firstName}!</h2>
    <p style="margin:0 0 24px;font-size:15px;color:#52525b;line-height:1.6;">
      Great news — your trial request has been approved. You now have <strong>${trialDays} days of full access</strong> to Gruveon, the intelligent CRM migration platform.
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;border:1px solid #d1fae5;border-radius:8px;background:#f0fdf4;overflow:hidden;">
      <tr>
        <td style="padding:14px 18px;">
          <p style="margin:0 0 3px;font-size:13px;font-weight:700;color:#166534;">Trial Access Granted</p>
          <p style="margin:0;font-size:13px;color:#15803d;">
            ${trialDays} days full access &bull; No credit card required &bull; All features unlocked
          </p>
        </td>
      </tr>
    </table>

    <p style="margin:0 0 14px;font-size:14px;color:#18181b;">To get started, set your password and activate your account:</p>
    ${ctaButton(activationUrl, 'Activate My Account')}

    ${infoBox('#fef2f2', '#f87171', '#991b1b', '<strong>This activation link expires in 72 hours.</strong> If it expires before you activate, please contact support for a new link.')}

    <p style="margin:0;font-size:13px;color:#a1a1aa;">
      Need help? Reply to this email and we will get back to you.
    </p>
  `);

  return sendNotificationEmail(to, subject, html);
}
