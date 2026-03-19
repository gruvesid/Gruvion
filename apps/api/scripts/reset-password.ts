/**
 * Reset password for a user by email.
 * Usage: npx tsx scripts/reset-password.ts <email> <new-password>
 */
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { query } from '../src/services/database';

const email = process.argv[2];
const newPassword = process.argv[3];

if (!email || !newPassword) {
  console.error('Usage: npx tsx scripts/reset-password.ts <email> <new-password>');
  process.exit(1);
}

if (newPassword.length < 8) {
  console.error('Password must be at least 8 characters');
  process.exit(1);
}

async function main() {
  const result = await query(
    "SELECT id, email FROM users WHERE LOWER(email) = LOWER($1)",
    [email]
  );
  const user = result.rows[0] as { id: string; email: string } | undefined;
  if (!user) {
    console.error(`User not found for email: ${email}`);
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await query(
    'UPDATE users SET password_hash = $1, updated_at = datetime(\'now\') WHERE id = $2',
    [passwordHash, user.id]
  );

  console.log(`Password reset successfully for ${user.email}`);
  console.log(`You can now log in with the new password.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
