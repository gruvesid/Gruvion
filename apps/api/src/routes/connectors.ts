import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import {
  getAllConnectorDefinitions,
  getConnectorDefinition,
  getConnectorsByCategory,
  createConnectorInstance,
  getConnectorInstance,
  listConnectorInstances,
  updateConnectorInstance,
  deleteConnectorInstance,
  executeConnectorAction,
  testConnectorInstance,
  getConnector,
} from '../services/connectors/index';
import {
  createCredential,
  getCredential,
  listCredentials,
  updateCredential,
  deleteCredential,
} from '../services/connectors/credentials';
import {
  initiateOAuth2Flow,
  handleOAuth2Callback,
  getOAuth2RedirectUri,
  validateOAuth2Config,
} from '../services/connectors/oauth2';
import { handleSalesforceOrgOAuthCallback } from './salesforce';

const connectors = new Hono();

connectors.get('/connectors/definitions', authMiddleware, async (c) => {
  const category = c.req.query('category');

  const definitions = category
    ? getConnectorsByCategory(category)
    : getAllConnectorDefinitions();

  return c.json({
    success: true,
    connectors: definitions.map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      version: d.version,
      icon: d.icon,
      category: d.category,
      authType: d.auth.type,
      triggersCount: d.triggers.length,
      actionsCount: d.actions.length,
    })),
  });
});

connectors.get('/connectors/definitions/:id', authMiddleware, async (c) => {
  const { id } = c.req.param();
  const definition = getConnectorDefinition(id);

  if (!definition) {
    return c.json({ success: false, error: 'Connector not found' }, 404);
  }

  return c.json({ success: true, connector: definition });
});

connectors.get('/connectors/instances', authMiddleware, async (c) => {
  const user = c.get('user');
  const connectorId = c.req.query('connector_id');

  const instances = await listConnectorInstances(user.id, user.org_id, connectorId);

  const enriched = await Promise.all(
    instances.map(async (i) => {
      const base: Record<string, unknown> = {
        ...i,
        connectorName: getConnectorDefinition(i.connectorId)?.name,
      };
      if (i.connectorId === 'salesforce' && i.credentialId) {
        try {
          const cred = await getCredential(i.credentialId, user.id);
          if (cred?.data) {
            if (cred.data.instance_url) base.instanceUrl = cred.data.instance_url;
            if (cred.data.org_id) base.orgId = cred.data.org_id;
          }
        } catch { /* credential may belong to another user in shared org */ }
      }
      return base;
    })
  );

  return c.json({ success: true, instances: enriched });
});

connectors.post('/connectors/instances', authMiddleware, requirePermission('connectors:write'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json();

  const { connectorId, name, credentialId, config } = body;

  if (!connectorId || !name || !credentialId) {
    return c.json({ success: false, error: 'Missing required fields' }, 400);
  }

  const definition = getConnectorDefinition(connectorId);
  if (!definition) {
    return c.json({ success: false, error: 'Connector not found' }, 404);
  }

  try {
    const instance = await createConnectorInstance(
      connectorId,
      user.id,
      name,
      credentialId,
      config || {},
      user.org_id
    );

    return c.json({ success: true, instance }, 201);
  } catch (error) {
    return c.json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create instance',
    }, 500);
  }
});

connectors.get('/connectors/instances/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();

  const instance = await getConnectorInstance(id, user.id);

  if (!instance) {
    return c.json({ success: false, error: 'Instance not found' }, 404);
  }

  return c.json({
    success: true,
    instance: {
      ...instance,
      connectorName: getConnectorDefinition(instance.connectorId)?.name,
    },
  });
});

connectors.put('/connectors/instances/:id', authMiddleware, requirePermission('connectors:write'), async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();
  const body = await c.req.json();

  const { name, config, isActive } = body;

  const updated = await updateConnectorInstance(id, user.id, { name, config, isActive });

  if (!updated) {
    return c.json({ success: false, error: 'Instance not found' }, 404);
  }

  return c.json({ success: true, message: 'Instance updated' });
});

connectors.delete('/connectors/instances/:id', authMiddleware, requirePermission('connectors:write'), async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();

  const deleted = await deleteConnectorInstance(id, user.id);

  if (!deleted) {
    return c.json({ success: false, error: 'Instance not found' }, 404);
  }

  return c.json({ success: true, message: 'Instance deleted' });
});

connectors.post('/connectors/instances/:id/execute', authMiddleware, requirePermission('connectors:execute'), async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();
  const body = await c.req.json();

  const { actionId, inputs } = body;

  if (!actionId) {
    return c.json({ success: false, error: 'Missing action ID' }, 400);
  }

  const result = await executeConnectorAction(id, actionId, inputs || {}, user.id);

  return c.json({ success: result.success, result });
});

connectors.post('/connectors/instances/:id/test', authMiddleware, async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();

  const result = await testConnectorInstance(id, user.id);

  return c.json(result);
});

connectors.get('/connectors/credentials', authMiddleware, async (c) => {
  const user = c.get('user');

  const credentials = await listCredentials(user.id, user.org_id);

  return c.json({
    success: true,
    credentials: credentials.map((cred) => ({
      id: cred.id,
      connectorId: cred.connectorId,
      connectorName: getConnectorDefinition(cred.connectorId)?.name,
      name: cred.name,
      authType: cred.authType,
      createdAt: cred.createdAt,
      updatedAt: cred.updatedAt,
    })),
  });
});

connectors.post('/connectors/credentials', authMiddleware, requirePermission('connectors:write'), async (c) => {
  const user = c.get('user');
  const body = await c.req.json();

  const { connectorId, name, authType, data } = body;

  if (!connectorId || !name || !authType || !data) {
    return c.json({ success: false, error: 'Missing required fields' }, 400);
  }

  const definition = getConnectorDefinition(connectorId);
  if (!definition) {
    return c.json({ success: false, error: 'Connector not found' }, 404);
  }

  try {
    const credential = await createCredential(
      user.id,
      connectorId,
      name,
      authType,
      data,
      user.org_id
    );

    return c.json({
      success: true,
      credential: {
        id: credential.id,
        connectorId: credential.connectorId,
        name: credential.name,
        authType: credential.authType,
        createdAt: credential.createdAt,
      },
    }, 201);
  } catch (error) {
    return c.json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create credential',
    }, 500);
  }
});

connectors.put('/connectors/credentials/:id', authMiddleware, requirePermission('connectors:write'), async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();
  const body = await c.req.json();

  const { name, data } = body;

  const updated = await updateCredential(id, user.id, { name, data });

  if (!updated) {
    return c.json({ success: false, error: 'Credential not found' }, 404);
  }

  return c.json({ success: true, message: 'Credential updated' });
});

connectors.delete('/connectors/credentials/:id', authMiddleware, requirePermission('connectors:write'), async (c) => {
  const user = c.get('user');
  const { id } = c.req.param();

  const deleted = await deleteCredential(id, user.id);

  if (!deleted) {
    return c.json({ success: false, error: 'Credential not found' }, 404);
  }

  return c.json({ success: true, message: 'Credential deleted' });
});

connectors.get('/connectors/oauth2/authorize/:connectorId', authMiddleware, async (c) => {
  const user = c.get('user');
  const { connectorId } = c.req.param();
  const credentialId = c.req.query('credential_id') || '';
  const environment = c.req.query('environment') || 'production'; // salesforce: 'production' | 'sandbox'

  let definition = getConnectorDefinition(connectorId);
  if (!definition) {
    return c.json({ success: false, error: 'Connector not found' }, 404);
  }

  if (definition.auth.type !== 'oauth2') {
    return c.json({ success: false, error: 'Connector does not support OAuth2' }, 400);
  }

  // Salesforce: support Production (login.salesforce.com) vs Sandbox (test.salesforce.com)
  if (connectorId === 'salesforce' && environment === 'sandbox') {
    definition = {
      ...definition,
      auth: {
        ...definition.auth,
        oauth2: definition.auth.oauth2
          ? {
              ...definition.auth.oauth2,
              authorizationUrl: 'https://test.salesforce.com/services/oauth2/authorize',
              tokenUrl: 'https://test.salesforce.com/services/oauth2/token',
              refreshUrl: 'https://test.salesforce.com/services/oauth2/token',
            }
          : undefined!,
      },
    };
  }

  const validation = validateOAuth2Config(definition);
  if (!validation.valid) {
    return c.json({ success: false, errors: validation.errors }, 400);
  }

  const apiBase = process.env.API_URL || 'http://localhost:4001';
  const redirectUri = getOAuth2RedirectUri(apiBase, connectorId);

  try {
    const envOpt =
      connectorId === 'salesforce' && environment === 'sandbox' ? { environment: 'sandbox' } : undefined;
    const { authUrl, state } = initiateOAuth2Flow(
      definition,
      user.id,
      credentialId,
      redirectUri,
      envOpt
    );
    return c.json({ success: true, authUrl, state });
  } catch (error) {
    return c.json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to initiate OAuth2 flow',
    }, 500);
  }
});

// POST authorize for Salesforce with per-connection credentials (Connect Org style)
connectors.post('/connectors/oauth2/authorize/salesforce', authMiddleware, async (c) => {
  const user = c.get('user');
  let body: { clientId?: string; clientSecret?: string; instanceUrl?: string; credentialName?: string };
  try {
    body = await c.req.json();
  } catch {
    return c.json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const { clientId, clientSecret, instanceUrl, credentialName } = body;
  if (!clientId || !clientSecret || !instanceUrl?.trim()) {
    return c.json({ success: false, error: 'clientId, clientSecret, and instanceUrl are required' }, 400);
  }

  let definition = getConnectorDefinition('salesforce');
  if (!definition || definition.auth.type !== 'oauth2') {
    return c.json({ success: false, error: 'Salesforce connector not found' }, 404);
  }

  const rawUrl = instanceUrl.trim();
  let oauthBase: string;
  try {
    const parsed = new URL(rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`);
    oauthBase = parsed.origin;
  } catch {
    oauthBase = 'https://login.salesforce.com';
  }

  const env = oauthBase.includes('test.salesforce.com') || oauthBase.includes('sandbox') ? 'sandbox' : 'production';
  definition = {
    ...definition,
    auth: {
      ...definition.auth,
      oauth2: definition.auth.oauth2
        ? {
            ...definition.auth.oauth2,
            authorizationUrl: `${oauthBase}/services/oauth2/authorize`,
            tokenUrl: `${oauthBase}/services/oauth2/token`,
            refreshUrl: `${oauthBase}/services/oauth2/token`,
          }
        : undefined!,
    },
  };

  const apiBase = process.env.API_URL || 'http://localhost:4001';
  const redirectUri = getOAuth2RedirectUri(apiBase, 'salesforce');

  try {
    const { authUrl, state } = initiateOAuth2Flow(
      definition,
      user.id,
      '',
      redirectUri,
      {
        environment: env,
        clientId,
        clientSecret,
        instanceUrl,
        credentialName: credentialName || undefined,
      }
    );
    return c.json({ success: true, authUrl, state });
  } catch (error) {
    return c.json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to initiate OAuth2 flow',
    }, 500);
  }
});

connectors.get('/connectors/oauth2/callback/:connectorId', async (c) => {
  const { connectorId } = c.req.param();
  const code = c.req.query('code');
  const state = c.req.query('state');
  const error = c.req.query('error');
  const errorDescription = c.req.query('error_description');

  if (error) {
    return c.html(`
      <html>
        <body>
          <h1>Authorization Failed</h1>
          <p>Error: ${error}</p>
          <p>${errorDescription || ''}</p>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'oauth2_error', error: '${error}', description: '${errorDescription || ''}' }, '*');
              window.close();
            }
          </script>
        </body>
      </html>
    `);
  }

  if (!code || !state) {
    return c.json({ success: false, error: 'Missing code or state' }, 400);
  }

  // Shift/Connect org flow uses same callback URL; try that first when connector is Salesforce
  if (connectorId === 'salesforce') {
    const orgHtml = await handleSalesforceOrgOAuthCallback(state, code);
    if (orgHtml !== null) {
      return c.html(orgHtml);
    }
  }

  const definition = getConnectorDefinition(connectorId);
  if (!definition) {
    return c.json({ success: false, error: 'Connector not found' }, 404);
  }

  const result = await handleOAuth2Callback(state, code, definition);

  if (!result.success) {
    return c.html(`
      <html>
        <body>
          <h1>Authorization Failed</h1>
          <p>${result.error}</p>
          <script>
            if (window.opener) {
              window.opener.postMessage({ type: 'oauth2_error', error: '${result.error}' }, '*');
              window.close();
            }
          </script>
        </body>
      </html>
    `);
  }

  return c.html(`
    <html>
      <body>
        <h1>Authorization Successful</h1>
        <p>You can close this window.</p>
        <script>
          if (window.opener) {
            window.opener.postMessage({ type: 'oauth2_success', credentialId: '${result.credentialId}' }, '*');
            window.close();
          }
        </script>
      </body>
    </html>
  `);
});

connectors.get('/connectors/categories', authMiddleware, async (c) => {
  const categories = [
    { id: 'communication', name: 'Communication', icon: 'message-circle' },
    { id: 'crm', name: 'CRM', icon: 'users' },
    { id: 'storage', name: 'Storage', icon: 'hard-drive' },
    { id: 'database', name: 'Database', icon: 'database' },
    { id: 'ai', name: 'AI & ML', icon: 'brain' },
    { id: 'webhook', name: 'Webhook & HTTP', icon: 'globe' },
    { id: 'email', name: 'Email', icon: 'mail' },
    { id: 'custom', name: 'Custom', icon: 'puzzle' },
  ];

  return c.json({ success: true, categories });
});

export default connectors;
