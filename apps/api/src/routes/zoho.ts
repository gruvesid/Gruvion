import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { getOrgById } from '../services/org';
import { query } from '../services/database';
import { encrypt } from '../utils/encryption';
import { deploySchemaToZoho } from '../services/zoho-deployer';
import crypto from 'crypto';

const zoho = new Hono();

// In-memory state store (orgId + credentials keyed by state, TTL 10 min)
const zohoStateStore = new Map<string, {
  orgId: string;
  clientId: string;
  clientSecret: string;
  createdAt: number;
}>();

const ZOHO_REDIRECT_URI = `${process.env.API_URL || 'http://localhost:4001'}/api/auth/zoho/callback`;
// Use India DC (.in) — client IDs starting with 1000. are registered on accounts.zoho.in
const ZOHO_DC         = process.env.ZOHO_DC || 'in';
const ZOHO_AUTH_URL   = `https://accounts.zoho.${ZOHO_DC}/oauth/v2/auth`;
const ZOHO_TOKEN_URL  = `https://accounts.zoho.${ZOHO_DC}/oauth/v2/token`;
const ZOHO_API_BASE   = `https://www.zohoapis.${ZOHO_DC}`;
const ZOHO_SCOPES     = 'ZohoCRM.modules.ALL,ZohoCRM.settings.ALL,ZohoCRM.org.READ,ZohoCRM.users.READ';

function cleanExpiredStates() {
  const cutoff = Date.now() - 10 * 60 * 1000;
  for (const [k, v] of zohoStateStore.entries()) {
    if (v.createdAt < cutoff) zohoStateStore.delete(k);
  }
}

/**
 * POST /api/zoho/authorize
 * Returns an OAuth2 authorization URL that opens in a popup.
 */
zoho.post('/api/zoho/authorize', authMiddleware, async (c) => {
  const user = c.get('user');
  const { orgId, clientId, clientSecret } = await c.req.json();

  if (!orgId || !clientId || !clientSecret) {
    return c.json({ error: 'orgId, clientId, and clientSecret are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  cleanExpiredStates();

  const state = crypto.randomBytes(24).toString('hex');
  zohoStateStore.set(state, { orgId, clientId, clientSecret, createdAt: Date.now() });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: ZOHO_REDIRECT_URI,
    access_type: 'offline',
    scope: ZOHO_SCOPES,
    state,
    prompt: 'consent',
  });

  return c.json({ authUrl: `${ZOHO_AUTH_URL}?${params.toString()}`, state });
});

/**
 * GET /api/auth/zoho/callback
 * Handles the redirect from Zoho. Exchanges code → tokens, validates, stores.
 */
zoho.get('/api/auth/zoho/callback', async (c) => {
  const { code, state, error, error_description } = c.req.query();

  const htmlClose = (success: boolean, errMsg?: string) => {
    const payload = success
      ? JSON.stringify({ type: 'zoho-oauth-result', success: true })
      : JSON.stringify({ type: 'zoho-oauth-result', success: false, error: errMsg || 'Unknown error' });
    return c.html(`<!DOCTYPE html><html><body><script>
      if (window.opener) {
        window.opener.postMessage(${payload}, '*');
        window.close();
      } else {
        document.body.innerHTML = '<p>${success ? 'Zoho connected! You can close this tab.' : `Error: ${errMsg}`}</p>';
      }
    </script></body></html>`);
  };

  if (error) return htmlClose(false, error_description || error);
  if (!code || !state) return htmlClose(false, 'Missing code or state');

  const stored = zohoStateStore.get(state);
  if (!stored) return htmlClose(false, 'Invalid or expired state. Please retry.');
  zohoStateStore.delete(state);

  const { orgId, clientId, clientSecret } = stored;

  try {
    // Exchange code for tokens
    const tokenRes = await fetch(ZOHO_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: ZOHO_REDIRECT_URI,
        code,
      }),
    });

    const tokenData = await tokenRes.json() as any;

    if (!tokenData.access_token) {
      const msg = tokenData.error || 'Zoho token exchange failed';
      await query(
        `UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`,
        ['error', msg, orgId]
      ).catch(() => {});
      return htmlClose(false, msg);
    }

    // Validate connection by fetching org info
    const apiBase = ZOHO_API_BASE;
    const orgRes = await fetch(`${apiBase}/crm/v2/org`, {
      headers: { Authorization: `Zoho-oauthtoken ${tokenData.access_token}` },
    });

    let zohoOrgId: string | null = null;
    let orgName: string | null = null;

    if (orgRes.ok) {
      const orgData = await orgRes.json() as any;
      zohoOrgId = orgData?.org?.[0]?.id ?? null;
      orgName   = orgData?.org?.[0]?.company_name ?? null;
    }

    // Store encrypted config
    const targetConfig = encrypt(JSON.stringify({
      clientId,
      clientSecret,
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || null,
      zohoOrgId,
      orgName,
      apiBase,
      tokenType: tokenData.token_type || 'Zoho-oauthtoken',
    }));

    await query(
      `UPDATE salesforce_orgs SET target_config = $1, target_connection_status = $2, error_message = NULL, updated_at = NOW() WHERE id = $3`,
      [targetConfig, 'connected', orgId]
    );

    return htmlClose(true);
  } catch (err: any) {
    console.error('[zoho] OAuth callback error:', err);
    await query(
      `UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`,
      ['error', err.message, orgId]
    ).catch(() => {});
    return htmlClose(false, err.message || 'Zoho OAuth failed');
  }
});

/**
 * POST /api/zoho/deploy-schema
 * Deploy a Salesforce object schema (module + fields) to Zoho CRM.
 */
zoho.post('/api/zoho/deploy-schema', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { orgId, entityLogicalName, entityDisplayName, entitySchemaName, isCustomEntity, fields } = body;

  if (!orgId || !entityLogicalName || !fields) {
    return c.json({ error: 'orgId, entityLogicalName, and fields are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  if (org.target_connection_status !== 'connected') {
    return c.json({ error: 'Zoho CRM is not connected. Please authorize first.' }, 400);
  }

  try {
    const result = await deploySchemaToZoho({
      orgId,
      entityLogicalName,
      entityDisplayName: entityDisplayName || entityLogicalName,
      entitySchemaName: entitySchemaName || entityLogicalName,
      isCustomEntity: !!isCustomEntity,
      fields,
    });

    // Save to deployment history
    const skipped = result.details.filter((d: any) => d.status === 'skipped').length;
    await query(
      `INSERT INTO deployment_history (id, org_id, user_id, entity_name, entity_display_name, entity_logical_name, is_custom_entity, fields_deployed, fields_errored, fields_skipped, entity_created, success, errors, details, deployed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())`,
      [
        crypto.randomUUID(),
        orgId,
        user.id,
        entityDisplayName || entityLogicalName,
        entityDisplayName || entityLogicalName,
        entityLogicalName,
        isCustomEntity ? 1 : 0,
        result.fieldsCreated,
        result.fieldsErrored,
        skipped,
        result.entityCreated ? 1 : 0,
        result.success ? 1 : 0,
        JSON.stringify(result.errors),
        JSON.stringify(result.details),
      ]
    ).catch((e: any) => console.warn('[zoho] Failed to save deployment history:', e.message));

    return c.json(result);
  } catch (error: any) {
    console.error('[zoho] Deploy schema error:', error);

    await query(
      `INSERT INTO deployment_history (id, org_id, user_id, entity_name, entity_display_name, entity_logical_name, is_custom_entity, fields_deployed, fields_errored, fields_skipped, entity_created, success, errors, details, deployed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, NOW())`,
      [
        crypto.randomUUID(),
        orgId,
        user.id,
        entityDisplayName || entityLogicalName,
        entityDisplayName || entityLogicalName,
        entityLogicalName,
        isCustomEntity ? 1 : 0,
        0, 0, 0, 0, 0,
        JSON.stringify([error.message || 'Deployment failed']),
        JSON.stringify([]),
      ]
    ).catch(() => {});

    return c.json({
      success: false,
      entityCreated: false,
      fieldsCreated: 0,
      fieldsErrored: 0,
      errors: [error.message || 'Deployment failed'],
      details: [],
    }, 500);
  }
});

export default zoho;
