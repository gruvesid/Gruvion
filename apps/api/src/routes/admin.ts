import { Hono } from 'hono';
import { authMiddleware, adminMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import { approveTrialRequest } from '../services/trial';
import { sendActivationEmail } from '../services/otp';

const admin = new Hono();

// All admin routes require auth + admin role
admin.use('/api/admin/*', authMiddleware, adminMiddleware);

// Admin stats
admin.get('/api/admin/stats', async (c) => {
  const [users, pending, trialPending, orgsResult, docs] = await Promise.all([
    query('SELECT COUNT(*) as count FROM users'),
    query("SELECT COUNT(*) as count FROM users WHERE approval_status = 'pending'"),
    query("SELECT COUNT(*) as count FROM trial_requests WHERE status = 'pending'"),
    query('SELECT COUNT(*) as count FROM salesforce_orgs'),
    query('SELECT COUNT(*) as count FROM documents'),
  ]);

  return c.json({
    totalUsers: parseInt(users.rows[0].count),
    pendingApprovals: parseInt(pending.rows[0].count),
    pendingTrialRequests: parseInt(trialPending.rows[0].count),
    totalOrgs: parseInt(orgsResult.rows[0].count),
    totalDocuments: parseInt(docs.rows[0].count),
  });
});

// List all users
admin.get('/api/admin/users', async (c) => {
  const result = await query(
    `SELECT id, email, name, avatar_url, plan, role, approval_status, trial_ends_at, features, is_active, created_at, last_login_at
     FROM users ORDER BY created_at DESC`
  );

  return c.json({
    users: result.rows.map((r: any) => {
      let features: Record<string, boolean> = {};
      try {
        if (r.features) features = JSON.parse(r.features);
      } catch {}
      return {
        id: r.id,
        email: r.email,
        name: r.name,
        avatarUrl: r.avatar_url,
        plan: r.plan || 'free',
        role: r.role,
        approvalStatus: r.approval_status,
        trialEndsAt: r.trial_ends_at,
        features,
        isActive: r.is_active,
        createdAt: r.created_at,
        lastLoginAt: r.last_login_at,
      };
    }),
  });
});

// Update user plan and features
admin.patch('/api/admin/users/:userId/plan', async (c) => {
  const userId = c.req.param('userId');
  const body = await c.req.json();
  const { plan, trialEndsAt, features } = body;

  const updates: string[] = [];
  const values: unknown[] = [];
  let i = 1;

  if (plan !== undefined) {
    if (!['free', 'pro', 'premium', 'trial'].includes(plan)) {
      return c.json({ error: 'Invalid plan' }, 400);
    }
    updates.push(`plan = $${i++}`);
    values.push(plan);
  }
  if (trialEndsAt !== undefined) {
    updates.push(`trial_ends_at = $${i++}`);
    values.push(trialEndsAt || null);
  }
  if (features !== undefined) {
    updates.push(`features = $${i++}`);
    values.push(JSON.stringify(features || {}));
  }

  if (updates.length === 0) {
    return c.json({ error: 'No updates provided' }, 400);
  }
  values.push(userId);
  await query(
    `UPDATE users SET ${updates.join(', ')}, updated_at = datetime('now') WHERE id = $${i}`,
    values
  );
  return c.json({ message: 'User plan updated' });
});

// Trial requests (Ask for Trial flow)
admin.get('/api/admin/trial-requests', async (c) => {
  const status = c.req.query('status') || 'pending';
  const result = await query(
    `SELECT id, email, name, company, status, created_at, approved_at
     FROM trial_requests
     WHERE status = $1
     ORDER BY created_at ASC`,
    [status]
  );
  return c.json({
    requests: result.rows.map((r: any) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      company: r.company,
      status: r.status,
      createdAt: r.created_at,
      approvedAt: r.approved_at,
    })),
  });
});

admin.post('/api/admin/trial-requests/:id/approve', async (c) => {
  const adminUser = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const trialDays = body.trialDays ?? 30;

  const result = await approveTrialRequest(id, adminUser.id, trialDays);
  if (!result) {
    return c.json({ error: 'Trial request not found or already processed' }, 404);
  }

  const trial = await query('SELECT email, name FROM trial_requests WHERE id = $1', [id]);
  const row = trial.rows[0] as { email: string; name: string };
  await sendActivationEmail(row.email, row.name, result.activationUrl, trialDays).catch((e) =>
    console.warn('[admin] Failed to send activation email:', e?.message)
  );

  return c.json({
    message: 'Trial approved. Activation email sent to user.',
    activationUrl: result.activationUrl,
  });
});

admin.post('/api/admin/trial-requests/:id/reject', async (c) => {
  const id = c.req.param('id');
  await query(
    `UPDATE trial_requests SET status = 'rejected' WHERE id = $1 AND status = 'pending'`,
    [id]
  );
  return c.json({ message: 'Trial request rejected' });
});

// Pending users (legacy — users who signed up before trial flow)
admin.get('/api/admin/users/pending', async (c) => {
  const result = await query(
    `SELECT id, email, name, avatar_url, created_at
     FROM users WHERE approval_status = 'pending' ORDER BY created_at ASC`
  );

  return c.json({
    users: result.rows.map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      avatarUrl: r.avatar_url,
      createdAt: r.created_at,
    })),
  });
});

// Approve user
admin.post('/api/admin/users/:userId/approve', async (c) => {
  const adminUser = c.get('user');
  const userId = c.req.param('userId');

  await query(
    `UPDATE users SET approval_status = 'approved', approved_by = $1, approved_at = NOW(), updated_at = NOW()
     WHERE id = $2`,
    [adminUser.id, userId]
  );

  return c.json({ message: 'User approved' });
});

// Reject user
admin.post('/api/admin/users/:userId/reject', async (c) => {
  const userId = c.req.param('userId');
  const body = await c.req.json().catch(() => ({}));

  await query(
    `UPDATE users SET approval_status = 'rejected', rejection_reason = $1, updated_at = NOW()
     WHERE id = $2`,
    [body.reason || null, userId]
  );

  return c.json({ message: 'User rejected' });
});

// Change user role
admin.patch('/api/admin/users/:userId/role', async (c) => {
  const userId = c.req.param('userId');
  const body = await c.req.json();

  if (!['admin', 'user'].includes(body.role)) {
    return c.json({ error: 'Invalid role' }, 400);
  }

  await query('UPDATE users SET role = $1, updated_at = NOW() WHERE id = $2', [body.role, userId]);
  return c.json({ message: 'Role updated' });
});

// System settings
admin.get('/api/admin/settings', async (c) => {
  const result = await query('SELECT key, value, description FROM system_settings ORDER BY key');
  return c.json({
    settings: result.rows.map((r) => ({
      key: r.key,
      value: JSON.parse(JSON.stringify(r.value)),
      description: r.description,
    })),
  });
});

admin.put('/api/admin/settings', async (c) => {
  const adminUser = c.get('user');
  const body = await c.req.json();

  for (const setting of body.settings) {
    await query(
      `UPDATE system_settings SET value = $1, updated_by = $2, updated_at = NOW() WHERE key = $3`,
      [JSON.stringify(setting.value), adminUser.id, setting.key]
    );
  }

  return c.json({ message: 'Settings updated' });
});

// Documents
admin.get('/api/admin/documents', async (c) => {
  const result = await query(
    `SELECT d.id, d.name, d.status, d.chunk_count, d.created_at, c.name as category
     FROM documents d
     LEFT JOIN document_categories c ON d.category_id = c.id
     ORDER BY d.created_at DESC`
  );

  return c.json({
    documents: result.rows.map((r) => ({
      id: r.id,
      name: r.name,
      category: r.category,
      chunkCount: r.chunk_count,
      status: r.status,
      createdAt: r.created_at,
    })),
  });
});

export default admin;
