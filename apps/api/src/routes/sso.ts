/**
 * Phase 4.1 — SSO: Config API + OIDC start/callback (Google, Microsoft, Okta).
 * SAML can be added later; config table supports it.
 */
import { Hono } from 'hono';
import jwt from 'jsonwebtoken';
import { randomBytes } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { getOrgByIdForUser, ensureOrgMember } from '../services/organization';
import {
  listSsoConfigs,
  getOidcConfig,
  upsertSsoConfig,
  deleteSsoConfig,
  type SsoProvider,
  type OidcConfig,
} from '../services/sso';
import {
  getDiscovery,
  buildAuthUrl,
  exchangeCode,
  decodeIdToken,
} from '../services/sso-oidc';
import { createOrUpdateUser, updateLastLogin } from '../services/user';

const sso = new Hono();

const APP_URL = (process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3001').replace(/\/$/, '');
const API_URL = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');

function redirectUri(): string {
  return `${API_URL}/v1/sso/oidc/callback`;
}

// ─── Config API (auth + org admin) ───

/** GET /v1/sso/config — List SSO configs for an org (no secrets). */
sso.get('/sso/config', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('org_id') || c.req.header('X-Org-Id');
  if (!orgId) return c.json({ error: 'org_id or X-Org-Id required' }, 400);
  const org = await getOrgByIdForUser(orgId.trim(), user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);
  const configs = await listSsoConfigs(org.id);
  return c.json({
    configs: configs.map((row) => ({
      id: row.id,
      provider: row.provider,
      is_active: !!row.is_active,
      created_at: row.created_at,
      updated_at: row.updated_at,
    })),
  });
});

/** POST /v1/sso/config — Create or update SSO config (admin). */
sso.post('/sso/config', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { org_id, provider, client_id, client_secret, tenant, issuer } = body;
  const orgId = (org_id || c.req.header('X-Org-Id'))?.trim();
  if (!orgId) return c.json({ error: 'org_id required' }, 400);
  const org = await getOrgByIdForUser(orgId, user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);
  const p = (provider || '').toLowerCase();
  if (!['google', 'microsoft', 'okta'].includes(p)) {
    return c.json({ error: 'provider must be google, microsoft, or okta' }, 400);
  }
  if (!client_id || !client_secret) return c.json({ error: 'client_id and client_secret required' }, 400);
  const config: OidcConfig = { client_id, client_secret };
  if (p === 'microsoft' && tenant) config.tenant = tenant;
  if (p === 'okta' && issuer) config.issuer = issuer;
  const id = await upsertSsoConfig(orgId, p as SsoProvider, config);
  return c.json({ id, provider: p }, 201);
});

/** DELETE /v1/sso/config — Remove SSO config (admin). */
sso.delete('/sso/config', authMiddleware, requirePermission('members:manage'), async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('org_id') || c.req.header('X-Org-Id');
  const provider = c.req.query('provider');
  if (!orgId || !provider) return c.json({ error: 'org_id and provider required' }, 400);
  const org = await getOrgByIdForUser(orgId.trim(), user.id);
  if (!org) return c.json({ error: 'Organization not found' }, 404);
  if (org.role !== 'admin') return c.json({ error: 'Admin role required' }, 403);
  const ok = await deleteSsoConfig(orgId, provider as SsoProvider);
  if (!ok) return c.json({ error: 'Config not found' }, 404);
  return c.json({ success: true });
});

// ─── OIDC start (public redirect) ───

/** GET /v1/sso/oidc/start?org_id=...&provider=google|microsoft|okta — Redirect to IdP. */
sso.get('/sso/oidc/start', async (c) => {
  const orgId = c.req.query('org_id');
  const provider = (c.req.query('provider') || '').toLowerCase();
  if (!orgId || !['google', 'microsoft', 'okta'].includes(provider)) {
    return c.redirect(`${APP_URL}/login?error=invalid_sso_params`);
  }
  const config = await getOidcConfig(orgId, provider as 'google' | 'microsoft' | 'okta');
  if (!config) {
    return c.redirect(`${APP_URL}/login?error=sso_not_configured`);
  }
  const state = Buffer.from(JSON.stringify({
    org_id: orgId,
    provider,
    nonce: randomBytes(12).toString('hex'),
  })).toString('base64url');
  try {
    const discovery = await getDiscovery(provider as 'google' | 'microsoft' | 'okta', config);
    const url = buildAuthUrl(discovery, config.client_id, redirectUri(), state, provider as 'google' | 'microsoft' | 'okta');
    return c.redirect(url);
  } catch (e) {
    console.error('[sso] OIDC start error:', e);
    return c.redirect(`${APP_URL}/login?error=sso_start_failed`);
  }
});

// ─── OIDC callback (public, then redirect with token) ───

/** GET /v1/sso/oidc/callback?code=...&state=... — Exchange code, create/update user, redirect with token. */
sso.get('/sso/oidc/callback', async (c) => {
  const code = c.req.query('code');
  const stateEnc = c.req.query('state');
  const errorParam = c.req.query('error');
  if (errorParam) {
    return c.redirect(`${APP_URL}/login?error=sso_denied`);
  }
  if (!code || !stateEnc) {
    return c.redirect(`${APP_URL}/login?error=missing_callback_params`);
  }
  let state: { org_id: string; provider: string; nonce: string };
  try {
    state = JSON.parse(Buffer.from(stateEnc, 'base64url').toString()) as typeof state;
  } catch {
    return c.redirect(`${APP_URL}/login?error=invalid_state`);
  }
  const { org_id: orgId, provider } = state;
  if (!orgId || !provider) {
    return c.redirect(`${APP_URL}/login?error=invalid_state`);
  }
  const config = await getOidcConfig(orgId, provider as 'google' | 'microsoft' | 'okta');
  if (!config) {
    return c.redirect(`${APP_URL}/login?error=sso_not_configured`);
  }
  try {
    const discovery = await getDiscovery(provider as 'google' | 'microsoft' | 'okta', config);
    const tokens = await exchangeCode(
      discovery,
      config.client_id,
      config.client_secret,
      redirectUri(),
      code
    );
    const idToken = tokens.id_token;
    if (!idToken) {
      return c.redirect(`${APP_URL}/login?error=no_id_token`);
    }
    const claims = decodeIdToken(idToken);
    if (!claims || !claims.email) {
      return c.redirect(`${APP_URL}/login?error=no_email`);
    }
    const email = claims.email.trim().toLowerCase();
    const name = (claims.name || claims.preferred_username || email).trim();
    const oauthId = claims.sub || `oidc_${provider}_${email}`;
    const created = await createOrUpdateUser({
      email,
      name,
      googleId: oauthId,
    });
    const userId = (created as { id: string }).id;
    await updateLastLogin(userId);
    await ensureOrgMember(orgId, userId, 'editor');
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      return c.redirect(`${APP_URL}/login?error=server_config`);
    }
    const token = jwt.sign(
      { sub: userId, email, name, role: (created as { role?: string }).role || 'user' },
      secret,
      { expiresIn: '7d' }
    );
    return c.redirect(`${APP_URL}/login?token=${encodeURIComponent(token)}&sso=1`);
  } catch (e) {
    console.error('[sso] OIDC callback error:', e);
    return c.redirect(`${APP_URL}/login?error=sso_callback_failed`);
  }
});

export default sso;
