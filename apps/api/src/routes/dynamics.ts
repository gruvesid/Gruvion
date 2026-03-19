import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { getOrgById, getOrgTargetConfig } from '../services/org';
import { query } from '../services/database';
import { encrypt } from '../utils/encryption';
import { deploySchemaToD365 } from '../services/dynamics-deployer';
import crypto from 'crypto';

const dynamics = new Hono();

/**
 * POST /api/dynamics/authorize
 * Test & authorize a D365 connection using Azure AD Client Credentials flow.
 * No popup needed — server-to-server auth.
 */
dynamics.post('/api/dynamics/authorize', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { orgId, tenantId, clientId, clientSecret, environmentUrl } = body;

  if (!orgId || !tenantId || !clientId || !clientSecret || !environmentUrl) {
    return c.json({ error: 'All D365 fields are required' }, 400);
  }

  // Verify org ownership
  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const envUrl = environmentUrl.replace(/\/+$/, ''); // strip trailing slash

  try {
    // Step 1: Request token from Azure AD
    const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;

    const tokenResponse = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: `${envUrl}/.default`,
      }),
    });

    const tokenData = await tokenResponse.json() as any;

    if (!tokenData.access_token) {
      const errorMsg = tokenData.error_description || tokenData.error || 'Azure AD authentication failed';
      // Update status to error
      await query(
        `UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`,
        ['error', errorMsg, orgId]
      );
      return c.json({ error: errorMsg }, 401);
    }

    // Step 2: Validate connection with WhoAmI
    const whoAmIResponse = await fetch(`${envUrl}/api/data/v9.2/WhoAmI`, {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        'OData-MaxVersion': '4.0',
        'OData-Version': '4.0',
        Accept: 'application/json',
      },
    });

    if (!whoAmIResponse.ok) {
      const errText = await whoAmIResponse.text();
      await query(
        `UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`,
        ['error', `WhoAmI failed: ${whoAmIResponse.status}`, orgId]
      );
      return c.json({ error: `D365 connection failed: ${whoAmIResponse.status}` }, 400);
    }

    const whoAmI = await whoAmIResponse.json() as any;

    // Step 3: Store encrypted config + mark connected
    const targetConfig = encrypt(
      JSON.stringify({ tenantId, clientId, clientSecret, environmentUrl: envUrl })
    );

    await query(
      `UPDATE salesforce_orgs SET target_config = $1, target_connection_status = $2, error_message = NULL, updated_at = NOW() WHERE id = $3`,
      [targetConfig, 'connected', orgId]
    );

    return c.json({
      success: true,
      organizationId: whoAmI.OrganizationId,
      userId: whoAmI.UserId,
      businessUnitId: whoAmI.BusinessUnitId,
      environmentUrl: envUrl,
    });
  } catch (error: any) {
    console.error('D365 authorize error:', error);
    await query(
      `UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`,
      ['error', error.message, orgId]
    ).catch(() => {});
    return c.json({ error: error.message || 'D365 authorization failed' }, 500);
  }
});

/**
 * POST /api/dynamics/reconnect
 * Re-authorize D365 using stored target_config. Client secret never goes to frontend.
 * Optionally accepts field overrides if user changed tenantId / clientId / clientSecret / environmentUrl.
 */
dynamics.post('/api/dynamics/reconnect', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({})) as any;
  const { orgId, tenantId: tenantOverride, clientId: clientIdOverride, clientSecret: secretOverride, environmentUrl: envOverride } = body;

  if (!orgId) return c.json({ error: 'orgId is required' }, 400);

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const stored = await getOrgTargetConfig(orgId);
  if (!stored && !secretOverride) {
    return c.json({ error: 'No stored D365 credentials. Please enter all fields and authorize.' }, 400);
  }

  const tenantId = tenantOverride || stored?.tenantId;
  const clientId = clientIdOverride || stored?.clientId;
  const clientSecret = secretOverride || stored?.clientSecret;
  const environmentUrl = (envOverride || stored?.environmentUrl || '').replace(/\/+$/, '');

  if (!tenantId || !clientId || !clientSecret || !environmentUrl) {
    return c.json({ error: 'Missing D365 credentials. Please enter all fields.' }, 400);
  }

  try {
    const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
    const tokenResponse = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope: `${environmentUrl}/.default`,
      }),
    });

    const tokenData = await tokenResponse.json() as any;
    if (!tokenData.access_token) {
      const errorMsg = tokenData.error_description || tokenData.error || 'Azure AD authentication failed';
      await query(`UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`, ['error', errorMsg, orgId]);
      return c.json({ error: errorMsg }, 401);
    }

    const whoAmIResponse = await fetch(`${environmentUrl}/api/data/v9.2/WhoAmI`, {
      headers: { Authorization: `Bearer ${tokenData.access_token}`, 'OData-MaxVersion': '4.0', 'OData-Version': '4.0', Accept: 'application/json' },
    });

    if (!whoAmIResponse.ok) {
      await query(`UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`, ['error', `WhoAmI failed: ${whoAmIResponse.status}`, orgId]);
      return c.json({ error: `D365 connection failed: ${whoAmIResponse.status}` }, 400);
    }

    const whoAmI = await whoAmIResponse.json() as any;

    // Update stored config with any overrides (keep existing values otherwise)
    const updatedConfig = encrypt(JSON.stringify({
      tenantId,
      clientId,
      clientSecret,
      environmentUrl,
    }));
    await query(`UPDATE salesforce_orgs SET target_config = $1, target_connection_status = $2, error_message = NULL, updated_at = NOW() WHERE id = $3`, [updatedConfig, 'connected', orgId]);

    return c.json({ success: true, organizationId: whoAmI.OrganizationId, environmentUrl });
  } catch (error: any) {
    console.error('[D365 reconnect] error:', error);
    await query(`UPDATE salesforce_orgs SET target_connection_status = $1, error_message = $2, updated_at = NOW() WHERE id = $3`, ['error', error.message, orgId]).catch(() => {});
    return c.json({ error: error.message || 'D365 reconnect failed' }, 500);
  }
});

/**
 * POST /api/dynamics/deploy-schema
 * Deploy a Salesforce object schema (entity + fields) to D365.
 */
dynamics.post('/api/dynamics/deploy-schema', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { orgId, entityLogicalName, entityDisplayName, entitySchemaName, isCustomEntity, fields } = body;

  if (!orgId || !entityLogicalName || !fields) {
    return c.json({ error: 'orgId, entityLogicalName, and fields are required' }, 400);
  }

  // Verify org ownership
  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  if (org.target_connection_status !== 'connected') {
    return c.json({ error: 'D365 is not connected. Please authorize first.' }, 400);
  }

  try {
    const result = await deploySchemaToD365({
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
    ).catch((e: any) => console.warn('[dynamics] Failed to save deployment history:', e.message));

    return c.json(result);
  } catch (error: any) {
    console.error('Deploy schema error:', error);

    // Save failed deployment to history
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

export default dynamics;
