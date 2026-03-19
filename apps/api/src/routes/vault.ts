/**
 * Phase 4.2 — Vault API: key rotation for an org.
 */
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { getOrgByIdForUser } from '../services/organization';
import { rotateOrgKeyForSso } from '../services/vault';

const vault = new Hono();

/** POST /v1/vault/rotate — Rotate org key (re-encrypt SSO configs). Org admin only. */
vault.post('/vault/rotate', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const orgId = (c.req.query('org_id') || c.req.header('X-Org-Id'))?.trim();
  if (!orgId) return c.json({ error: 'org_id or X-Org-Id required' }, 400);
  const org = await getOrgByIdForUser(orgId, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);
  try {
    await rotateOrgKeyForSso(orgId);
    return c.json({ success: true, message: 'Org key rotated; SSO configs re-encrypted.' });
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Rotation failed';
    if (msg.includes('no key envelope')) {
      return c.json({ error: 'Org has no vault key yet. Save an SSO config first to create one.' }, 400);
    }
    if (msg.includes('VAULT_MASTER_KEY') || msg.includes('ENCRYPTION_KEY')) {
      return c.json({ error: 'Vault not configured. Set VAULT_MASTER_KEY or ENCRYPTION_KEY (32 chars).' }, 503);
    }
    console.error('[vault] rotate error:', e);
    return c.json({ error: msg }, 500);
  }
});

export default vault;
