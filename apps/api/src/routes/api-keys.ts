import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { getOrgById } from '../services/org';
import { listApiKeys, createApiKey, revokeApiKey, getApiKeyUsage } from '../services/api-keys';

const apiKeys = new Hono();

/** GET /v1/settings/api-keys — List keys for an org (query: orgId) */
apiKeys.get('/settings/api-keys', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('orgId');
  if (!orgId) return c.json({ error: 'orgId query is required' }, 400);

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const keys = await listApiKeys(orgId);
  return c.json({
    keys: keys.map((k) => ({
      id: k.id,
      orgId: k.org_id,
      name: k.name,
      keyPrefix: k.key_prefix,
      environment: k.environment,
      scopes: typeof k.scopes === 'string' ? (() => { try { return JSON.parse(k.scopes); } catch { return []; } })() : k.scopes,
      rateLimit: k.rate_limit,
      lastUsedAt: k.last_used_at,
      expiresAt: k.expires_at,
      isActive: k.is_active === 1,
      createdAt: k.created_at,
    })),
  });
});

/** POST /v1/settings/api-keys — Create key (body: orgId, name, environment?, scopes?, expiresAt?) */
apiKeys.post('/settings/api-keys', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { orgId, name, environment, scopes, expiresAt } = body;
  if (!orgId || !name || typeof name !== 'string' || !name.trim()) {
    return c.json({ error: 'orgId and name are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const { key, rawKey } = await createApiKey({
    orgId,
    userId: user.id,
    name: name.trim(),
    environment: environment === 'test' ? 'test' : 'live',
    scopes: Array.isArray(scopes) ? scopes : undefined,
    expiresAt: expiresAt && typeof expiresAt === 'string' ? expiresAt : undefined,
  });

  return c.json({
    key: {
      id: key.id,
      orgId: key.org_id,
      name: key.name,
      keyPrefix: key.key_prefix,
      environment: key.environment,
      scopes: typeof key.scopes === 'string' ? (() => { try { return JSON.parse(key.scopes); } catch { return []; } })() : key.scopes,
      rateLimit: key.rate_limit,
      expiresAt: key.expires_at,
      isActive: true,
      createdAt: key.created_at,
    },
    rawKey,
    message: 'Save this key now — it will never be shown again.',
  });
});

/** DELETE /v1/settings/api-keys/:id — Revoke key */
apiKeys.delete('/settings/api-keys/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const keyId = c.req.param('id');
  const orgId = c.req.query('orgId');
  if (!orgId) return c.json({ error: 'orgId query is required' }, 400);

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const revoked = await revokeApiKey(keyId, orgId);
  if (!revoked) return c.json({ error: 'Key not found or already revoked' }, 404);
  return c.json({ message: 'Key revoked' });
});

/** GET /v1/settings/api-keys/:id/usage — Usage stats for a key */
apiKeys.get('/settings/api-keys/:id/usage', authMiddleware, async (c) => {
  const user = c.get('user');
  const keyId = c.req.param('id');
  const orgId = c.req.query('orgId');
  if (!orgId) return c.json({ error: 'orgId query is required' }, 400);

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const limit = Math.min(100, parseInt(c.req.query('limit') || '50', 10) || 50);
  const usage = await getApiKeyUsage(keyId, orgId, limit);
  return c.json({ usage });
});

export default apiKeys;
