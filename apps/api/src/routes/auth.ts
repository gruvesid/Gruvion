import { Hono } from 'hono';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import {
  createOrUpdateUser,
  getUserByEmail,
  getUserById,
  createUserWithPassword,
  getUserByEmailWithPassword,
  updateLastLogin,
  verifyUserEmail,
  updateUserPassword,
  updateUserPreferences,
} from '../services/user';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import { generateOTP, storeOTP, verifyOTP, sendOTPEmail, sendTrialRequestToAdmin } from '../services/otp';
import { createTrialRequest, activateAccount, getTrialByToken } from '../services/trial';
import { writeAudit } from '../services/audit';

const auth = new Hono();

function getClientIp(c: { req: { header: (name: string) => string | undefined } }): string {
  return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || c.req.header('x-real-ip') || '';
}

const trialRequestSchema = z.object({
  email: z.string().email('Invalid email address'),
  name: z.string().min(1, 'Name is required').max(255),
  company: z.string().max(255).optional(),
});

const signupSchema = z.object({
  email: z.string().email('Invalid email address'),
  name: z.string().min(1, 'Name is required').max(255),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

// Ask for Trial (no sign up — replaces public signup)
auth.post('/api/auth/request-trial', async (c) => {
  try {
    const body = await c.req.json();
    const parsed = trialRequestSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: parsed.error.errors[0].message }, 400);
    }
    const { email, name, company } = parsed.data;

    const result = await createTrialRequest({ email, name, company });

    const appUrl = process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001';
    const loginUrl = `${appUrl}/login`;

    await sendTrialRequestToAdmin({ email, name, company, loginUrl }).catch((e) =>
      console.warn('[trial] Failed to notify admin:', e?.message)
    );

    return c.json(result, 201);
  } catch (error) {
    console.error('Request trial error:', error);
    return c.json({ error: 'Failed to submit trial request' }, 500);
  }
});

// Signup with email/password — sends verification OTP (kept for admin/internal use)
auth.post('/api/auth/signup', async (c) => {
  try {
    const body = await c.req.json();
    const parsed = signupSchema.safeParse(body);

    if (!parsed.success) {
      return c.json({ error: parsed.error.errors[0].message }, 400);
    }

    const { email, name, password } = parsed.data;

    const existingUser = await getUserByEmail(email);
    if (existingUser) {
      return c.json({ error: 'An account with this email already exists' }, 409);
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await createUserWithPassword({ email, name, passwordHash });

    // Generate and send verification OTP
    const code = generateOTP();
    await storeOTP(email, 'verify-email', code);
    const emailResult = await sendOTPEmail(email, code, 'verify-email');

    return c.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      approvalStatus: user.approval_status,
      requiresVerification: true,
      ...(emailResult.devCode ? { devOTP: emailResult.devCode } : {}),
    }, 201);
  } catch (error) {
    console.error('Signup error:', error);
    return c.json({ error: 'Signup failed' }, 500);
  }
});

// Verify email with OTP
auth.post('/api/auth/verify-email', async (c) => {
  try {
    const body = await c.req.json();
    const { email, code } = body;

    if (!email || !code) {
      return c.json({ error: 'Email and code are required' }, 400);
    }

    const result = await verifyOTP(email, 'verify-email', code);
    if (!result.valid) {
      return c.json({ error: result.error }, 400);
    }

    await verifyUserEmail(email);

    return c.json({ message: 'Email verified successfully', verified: true });
  } catch (error) {
    console.error('Verify email error:', error);
    return c.json({ error: 'Verification failed' }, 500);
  }
});

// Resend OTP
auth.post('/api/auth/resend-otp', async (c) => {
  try {
    const body = await c.req.json();
    const { email, purpose } = body;

    if (!email || !purpose) {
      return c.json({ error: 'Email and purpose are required' }, 400);
    }

    if (purpose !== 'verify-email' && purpose !== 'reset-password') {
      return c.json({ error: 'Invalid purpose' }, 400);
    }

    const user = await getUserByEmail(email);
    if (!user) {
      return c.json({ message: 'If an account exists, an OTP has been sent.' });
    }

    const code = generateOTP();
    await storeOTP(email, purpose, code);
    const emailResult = await sendOTPEmail(email, code, purpose);

    return c.json({
      message: 'OTP sent successfully',
      ...(emailResult.devCode ? { devOTP: emailResult.devCode } : {}),
    });
  } catch (error) {
    console.error('Resend OTP error:', error);
    return c.json({ error: 'Failed to resend OTP' }, 500);
  }
});

// Forgot password — sends reset OTP
auth.post('/api/auth/forgot-password', async (c) => {
  try {
    const body = await c.req.json();
    const { email } = body;

    if (!email) {
      return c.json({ error: 'Email is required' }, 400);
    }

    const user = await getUserByEmail(email);
    if (!user) {
      return c.json({ message: 'If an account exists with this email, a reset code has been sent.' });
    }

    const code = generateOTP();
    try {
      await storeOTP(email, 'reset-password', code);
    } catch (storeErr: any) {
      console.error('[forgot-password] storeOTP failed:', storeErr);
      return c.json({
        error: storeErr?.message?.includes('locked')
          ? 'Database is busy. Please try again in a moment.'
          : 'Could not save reset code. Please try again.',
      }, 500);
    }

    let emailResult: { sent?: boolean; devCode?: string };
    try {
      emailResult = await sendOTPEmail(email, code, 'reset-password');
    } catch (emailErr: any) {
      console.error('[forgot-password] sendOTPEmail failed:', emailErr);
      return c.json({
        error: 'Could not send email. Check SMTP settings. In dev, check API console for OTP.',
        ...(process.env.NODE_ENV === 'development' ? { devCode: code } : {}),
      }, 500);
    }

    return c.json({
      message: 'If an account exists with this email, a reset code has been sent.',
      ...(emailResult.devCode ? { devOTP: emailResult.devCode } : {}),
    });
  } catch (error: any) {
    console.error('Forgot password error:', error);
    return c.json({
      error: error?.message?.includes('locked')
        ? 'Database is busy. Please try again in a moment.'
        : 'Failed to process request. Please try again.',
    }, 500);
  }
});

// Reset password with OTP
auth.post('/api/auth/reset-password', async (c) => {
  try {
    const body = await c.req.json();
    const { email, code, newPassword } = body;

    if (!email || !code || !newPassword) {
      return c.json({ error: 'Email, code, and new password are required' }, 400);
    }

    if (newPassword.length < 8) {
      return c.json({ error: 'Password must be at least 8 characters' }, 400);
    }

    const result = await verifyOTP(email, 'reset-password', code);
    if (!result.valid) {
      return c.json({ error: result.error }, 400);
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await updateUserPassword(email, passwordHash);
        return c.json({ message: 'Password reset successfully', success: true });
      } catch (e: any) {
        const isLocked = e?.code === 'SQLITE_BUSY' || e?.message?.includes('locked');
        if (isLocked && attempt < 2) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        } else {
          throw e;
        }
      }
    }
  } catch (error: any) {
    console.error('Reset password error:', error);
    const msg = error?.code === 'SQLITE_BUSY' || error?.message?.includes('locked')
      ? 'Database is busy. Please try again in a few seconds.'
      : 'Password reset failed. Please request a new code and try again.';
    return c.json({ error: msg }, 500);
  }
});

// Login with email/password
auth.post('/api/auth/login', async (c) => {
  try {
    const body = await c.req.json();
    const parsed = loginSchema.safeParse(body);

    if (!parsed.success) {
      return c.json({ error: parsed.error.errors[0].message }, 400);
    }

    const { email, password } = parsed.data;

    const user = await getUserByEmailWithPassword(email);
    if (!user || !user.password_hash) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }

    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      return c.json({ error: 'Invalid email or password' }, 401);
    }

    if (!user.is_active) {
      return c.json({ error: 'Your account has been deactivated. Please contact support.' }, 403);
    }

    // Auto-deactivate expired trial accounts
    if (user.plan === 'trial' && user.trial_ends_at && new Date(user.trial_ends_at) < new Date()) {
      await query(`UPDATE users SET is_active = 0, updated_at = datetime('now') WHERE id = $1`, [user.id]);
      return c.json({
        error: 'Your trial period has ended. Please contact us to extend or upgrade your access.',
        trialExpired: true,
      }, 403);
    }

    // Check if email is verified (skip for demo user)
    if (!user.email_verified && user.email !== 'demo@gruve.ai') {
      const code = generateOTP();
      await storeOTP(email, 'verify-email', code);
      const emailResult = await sendOTPEmail(email, code, 'verify-email');

      return c.json({
        error: 'Email not verified',
        requiresVerification: true,
        email: user.email,
        ...(emailResult.devCode ? { devOTP: emailResult.devCode } : {}),
      }, 403);
    }

    await updateLastLogin(user.id);

    await writeAudit({
      userId: user.id,
      action: 'auth.login',
      resourceType: 'user',
      resourceId: user.id,
      sourceApp: 'auth',
      ipAddress: getClientIp(c) || undefined,
    });

    let features: Record<string, boolean> = {};
    try {
      if ((user as any).features) features = JSON.parse((user as any).features);
    } catch {}

    return c.json({
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      plan: user.plan || 'free',
      trialEndsAt: user.trial_ends_at,
      features,
      approvalStatus: user.approval_status,
    });
  } catch (error) {
    console.error('Login error:', error);
    return c.json({ error: 'Login failed' }, 500);
  }
});

// Register/update user from NextAuth callback (legacy - kept for compatibility)
auth.post('/api/auth/register', async (c) => {
  try {
    const body = await c.req.json();
    const { email, name, avatarUrl, googleId } = body;

    if (!email) {
      return c.json({ error: 'Email is required' }, 400);
    }

    const user = await createOrUpdateUser({ email, name, avatarUrl, googleId: googleId || '' });
    return c.json(user);
  } catch (error) {
    console.error('Register error:', error);
    return c.json({ error: 'Registration failed' }, 500);
  }
});

// Get user by email (for NextAuth JWT callback)
auth.get('/api/auth/user-by-email', async (c) => {
  try {
    const email = c.req.query('email');
    if (!email) {
      return c.json({ error: 'Email is required' }, 400);
    }

    const user = await getUserByEmail(email);
    if (!user) {
      return c.json({ error: 'User not found' }, 404);
    }

    return c.json(user);
  } catch (error) {
    console.error('User lookup error:', error);
    return c.json({ error: 'Lookup failed' }, 500);
  }
});

// Token exchange: NextAuth session -> API JWT
auth.post('/api/auth/token', async (c) => {
  try {
    const body = await c.req.json();
    const { email } = body;

    if (!email) {
      return c.json({ error: 'Email is required' }, 400);
    }

    const user = await getUserByEmail(email);
    if (!user) {
      return c.json({ error: 'User not found' }, 404);
    }

    if (!user.is_active) {
      return c.json({ error: 'Account is inactive' }, 403);
    }

    const token = jwt.sign(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
      process.env.JWT_SECRET!,
      { expiresIn: '7d' }
    );

    return c.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });
  } catch (error) {
    console.error('Token exchange error:', error);
    return c.json({ error: 'Token exchange failed' }, 500);
  }
});

// Get trial by activation token (for activate page)
auth.get('/api/auth/activation', async (c) => {
  try {
    const token = c.req.query('token');
    if (!token) {
      return c.json({ error: 'Token required' }, 400);
    }
    const trial = await getTrialByToken(token);
    if (!trial) {
      return c.json({ error: 'Invalid or expired activation link' }, 404);
    }
    const row = trial as { email: string; name: string; activation_expires_at: string };
    if (new Date(row.activation_expires_at) < new Date()) {
      return c.json({ error: 'Activation link has expired' }, 410);
    }
    return c.json({ email: row.email, name: row.name });
  } catch (error) {
    console.error('Activation lookup error:', error);
    return c.json({ error: 'Activation lookup failed' }, 500);
  }
});

// Activate account (set password)
auth.post('/api/auth/activate', async (c) => {
  try {
    const body = await c.req.json();
    const { token, password } = body;
    if (!token || !password) {
      return c.json({ error: 'Token and password are required' }, 400);
    }
    if (password.length < 8) {
      return c.json({ error: 'Password must be at least 8 characters' }, 400);
    }
    const result = await activateAccount(token, password);
    if (!result.success) {
      return c.json({ error: result.error }, 400);
    }
    return c.json({ message: 'Account activated successfully. You can now sign in.' });
  } catch (error) {
    console.error('Activate error:', error);
    return c.json({ error: 'Activation failed' }, 500);
  }
});

// Get current user (requires auth)
auth.get('/api/auth/me', authMiddleware, async (c) => {
  const authUser = c.get('user');
  const user = await getUserById(authUser.id) as any;
  if (!user) {
    return c.json({ error: 'User not found' }, 404);
  }
  let preferences: Record<string, unknown> = {};
  try {
    if (user.preferences) preferences = JSON.parse(user.preferences);
  } catch {}
  return c.json({ ...user, preferences });
});

// Update user preferences (theme, etc.)
auth.patch('/api/auth/me/preferences', authMiddleware, async (c) => {
  try {
    const authUser = c.get('user');
    const body = await c.req.json();
    const user = await getUserById(authUser.id) as any;
    if (!user) return c.json({ error: 'User not found' }, 404);

    // Merge with existing preferences
    let existing: Record<string, unknown> = {};
    try {
      if (user.preferences) existing = JSON.parse(user.preferences);
    } catch {}
    const merged = { ...existing, ...body };
    await updateUserPreferences(authUser.id, merged);
    return c.json({ preferences: merged });
  } catch (error) {
    console.error('Preferences update error:', error);
    return c.json({ error: 'Failed to update preferences' }, 500);
  }
});

export default auth;
