import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { listAudit, getAuditById } from '../services/audit';

const audit = new Hono();

/** List audit entries for the current user (optional filters). */
audit.get('/audit', authMiddleware, requirePermission('audit:read'), async (c) => {
  const user = c.get('user');
  const sourceApp = c.req.query('source_app');
  const action = c.req.query('action');
  const severity = c.req.query('severity');
  const from = c.req.query('from');
  const to = c.req.query('to');
  const limit = c.req.query('limit');
  const offset = c.req.query('offset');

  const entries = await listAudit({
    userId: user.id,
    sourceApp: sourceApp || undefined,
    action: action || undefined,
    severity: severity || undefined,
    from: from || undefined,
    to: to || undefined,
    limit: limit ? parseInt(limit, 10) : 50,
    offset: offset ? parseInt(offset, 10) : 0,
  });

  return c.json({
    entries: entries.map((e) => ({
      id: e.id,
      userId: e.user_id,
      action: e.action,
      resourceType: e.resource_type,
      resourceId: e.resource_id,
      sourceApp: e.source_app,
      metadata: e.metadata ? JSON.parse(e.metadata) : null,
      ipAddress: e.ip_address,
      severity: e.severity,
      createdAt: e.created_at,
    })),
  });
});

/** Get a single audit entry by id. */
audit.get('/audit/:id', authMiddleware, requirePermission('audit:read'), async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const entry = await getAuditById(id, user.id);
  if (!entry) return c.json({ error: 'Not found' }, 404);
  return c.json({
    id: entry.id,
    userId: entry.user_id,
    action: entry.action,
    resourceType: entry.resource_type,
    resourceId: entry.resource_id,
    sourceApp: entry.source_app,
    metadata: entry.metadata ? JSON.parse(entry.metadata) : null,
    ipAddress: entry.ip_address,
    severity: entry.severity,
    createdAt: entry.created_at,
  });
});

export default audit;
