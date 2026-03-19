/**
 * One-off SMTP test: load .env from repo root and send a test notification to SMTP_USER.
 * Run from repo root: pnpm --filter api exec node scripts/test-smtp.js
 */
const path = require('path');
const fs = require('fs');
// Load repo root .env (script lives at apps/api/scripts/ -> go up 3 to root)
const rootEnv = path.resolve(__dirname, '..', '..', '..', '.env');
if (fs.existsSync(rootEnv)) {
  require('dotenv').config({ path: rootEnv });
} else {
  require('dotenv').config({ path: path.join(process.cwd(), '..', '.env') });
}
const nodemailer = require('nodemailer');

const smtpHost = process.env.SMTP_HOST;
const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
const smtpUser = process.env.SMTP_USER;
const smtpPass = process.env.SMTP_PASS;
const smtpFrom = process.env.SMTP_FROM || '"OrbitNotification" <gruvesid@gmail.com>';

if (!smtpHost || !smtpUser || !smtpPass) {
  console.error('Missing SMTP_HOST, SMTP_USER, or SMTP_PASS in .env (repo root)');
  process.exit(1);
}

const transporter = nodemailer.createTransport({
  host: smtpHost,
  port: smtpPort,
  secure: smtpPort === 465,
  auth: { user: smtpUser, pass: smtpPass },
});

async function main() {
  console.log('Sending test email to', smtpUser, 'via', smtpHost + ':' + smtpPort);
  try {
    await transporter.sendMail({
      from: smtpFrom,
      to: smtpUser,
      subject: 'Orbit — SMTP test',
      html: '<p>If you received this, SMTP is working. Orbit notifications (e.g. Index to Qdrant completed) will be sent to your inbox.</p>',
    });
    console.log('Test email sent successfully. Check', smtpUser);
  } catch (err) {
    console.error('SMTP test failed:', err.message);
    if (err.code === 'EAUTH') console.error('Tip: Use a Gmail App Password, not your normal password. See https://support.google.com/accounts/answer/185833');
    process.exit(1);
  }
}

main();
