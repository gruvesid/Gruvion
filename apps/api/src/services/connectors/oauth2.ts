import { randomBytes, createHash } from 'crypto';
import type { OAuth2State, OAuth2TokenResponse, ConnectorDefinition } from './types';
import { createCredential, updateCredential, getCredential } from './credentials';

const pendingStates = new Map<string, OAuth2State>();

const STATE_EXPIRY_MS = 10 * 60 * 1000;

function generateState(): string {
  return randomBytes(32).toString('hex');
}

function generateCodeVerifier(): string {
  return randomBytes(32).toString('base64url');
}

function generateCodeChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

export function initiateOAuth2Flow(
  connector: ConnectorDefinition,
  userId: string,
  credentialId: string,
  redirectUri: string,
  options?: {
    environment?: string;
    clientId?: string;
    clientSecret?: string;
    instanceUrl?: string;
    credentialName?: string;
  }
): { authUrl: string; state: string } {
  if (connector.auth.type !== 'oauth2' || !connector.auth.oauth2) {
    throw new Error('Connector does not support OAuth2');
  }

  const { authorizationUrl, scopes, pkce } = connector.auth.oauth2;
  const state = generateState();

  const clientId = options?.clientId || getClientId(connector.id);

  const stateData: OAuth2State = {
    userId,
    connectorId: connector.id,
    credentialId,
    redirectUri,
    expiresAt: Date.now() + STATE_EXPIRY_MS,
    ...(options?.environment && { environment: options.environment }),
    ...(options?.clientId && { clientId: options.clientId }),
    ...(options?.clientSecret && { clientSecret: options.clientSecret }),
    ...(options?.instanceUrl && { instanceUrl: options.instanceUrl }),
    ...(options?.credentialName && { credentialName: options.credentialName }),
  };

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: scopes.join(' '),
    state,
  });

  if (pkce) {
    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    stateData.codeVerifier = codeVerifier;
    params.set('code_challenge', codeChallenge);
    params.set('code_challenge_method', 'S256');
  }

  pendingStates.set(state, stateData);

  setTimeout(() => {
    pendingStates.delete(state);
  }, STATE_EXPIRY_MS);

  const authUrl = `${authorizationUrl}?${params.toString()}`;

  return { authUrl, state };
}

export async function handleOAuth2Callback(
  state: string,
  code: string,
  connector: ConnectorDefinition
): Promise<{ success: boolean; credentialId?: string; error?: string }> {
  const stateData = pendingStates.get(state);

  if (!stateData) {
    return { success: false, error: 'Invalid or expired state' };
  }

  if (stateData.expiresAt < Date.now()) {
    pendingStates.delete(state);
    return { success: false, error: 'State expired' };
  }

  if (stateData.connectorId !== connector.id) {
    return { success: false, error: 'Connector mismatch' };
  }

  pendingStates.delete(state);

  if (!connector.auth.oauth2) {
    return { success: false, error: 'Connector does not support OAuth2' };
  }

  // Salesforce: use Instance URL from state for token exchange when provided (custom/My Domain)
  let resolvedConnector = connector;
  if (connector.id === 'salesforce' && stateData.instanceUrl) {
    let base: string;
    try {
      const parsed = new URL(
        stateData.instanceUrl.startsWith('http') ? stateData.instanceUrl : `https://${stateData.instanceUrl}`
      );
      base = parsed.origin;
    } catch {
      base =
        stateData.environment === 'sandbox'
          ? 'https://test.salesforce.com'
          : 'https://login.salesforce.com';
    }
    resolvedConnector = {
      ...connector,
      auth: {
        ...connector.auth,
        oauth2: connector.auth.oauth2
          ? {
              ...connector.auth.oauth2,
              authorizationUrl: `${base}/services/oauth2/authorize`,
              tokenUrl: `${base}/services/oauth2/token`,
              refreshUrl: `${base}/services/oauth2/token`,
            }
          : undefined!,
      },
    };
  } else if (connector.id === 'salesforce' && stateData.environment === 'sandbox') {
    resolvedConnector = {
      ...connector,
      auth: {
        ...connector.auth,
        oauth2: connector.auth.oauth2
          ? {
              ...connector.auth.oauth2,
              authorizationUrl: 'https://test.salesforce.com/services/oauth2/authorize',
              tokenUrl: 'https://test.salesforce.com/services/oauth2/token',
              refreshUrl: 'https://test.salesforce.com/services/oauth2/token',
            }
          : undefined!,
      },
    };
  }

  try {
    const tokenResponse = await exchangeCodeForToken(
      resolvedConnector,
      code,
      stateData.redirectUri,
      stateData.codeVerifier,
      {
        clientId: stateData.clientId,
        clientSecret: stateData.clientSecret,
      }
    );

    const tokenData = tokenResponse as Record<string, unknown>;
    const credentialData: Record<string, unknown> = {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      tokenType: tokenData.token_type,
      scope: tokenData.scope,
      expires_in: tokenData.expires_in,
    };
    if (tokenData.instance_url) credentialData.instance_url = tokenData.instance_url;
    if (typeof tokenData.id === 'string') {
      const idParts = tokenData.id.replace(/\/$/, '').split('/');
      const orgIdIdx = idParts.indexOf('id');
      if (orgIdIdx >= 0 && idParts[orgIdIdx + 1]) {
        credentialData.org_id = idParts[orgIdIdx + 1];
      }
    }
    if (stateData.clientId) credentialData.clientId = stateData.clientId;
    if (stateData.clientSecret) credentialData.clientSecret = stateData.clientSecret;

    if (stateData.credentialId) {
      await updateCredential(stateData.credentialId, stateData.userId, {
        data: credentialData,
      });
      return { success: true, credentialId: stateData.credentialId };
    } else {
      const name =
        stateData.credentialName || `${connector.name} OAuth`;
      const credential = await createCredential(
        stateData.userId,
        connector.id,
        name,
        'oauth2',
        credentialData
      );
      return { success: true, credentialId: credential.id };
    }
  } catch (error) {
    console.error('OAuth2 token exchange failed:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Token exchange failed',
    };
  }
}

async function exchangeCodeForToken(
  connector: ConnectorDefinition,
  code: string,
  redirectUri: string,
  codeVerifier?: string,
  overrides?: { clientId?: string; clientSecret?: string }
): Promise<OAuth2TokenResponse> {
  if (!connector.auth.oauth2) {
    throw new Error('Connector does not support OAuth2');
  }

  const { tokenUrl, pkce } = connector.auth.oauth2;

  const body: Record<string, string> = {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: overrides?.clientId || getClientId(connector.id),
    client_secret: overrides?.clientSecret || getClientSecret(connector.id),
  };

  if (pkce && codeVerifier) {
    body.code_verifier = codeVerifier;
  }

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Token exchange failed: ${response.status} - ${errorText}`);
  }

  return response.json();
}

export async function refreshAccessToken(
  connector: ConnectorDefinition,
  credentialId: string,
  userId: string
): Promise<{ success: boolean; error?: string }> {
  if (!connector.auth.oauth2) {
    return { success: false, error: 'Connector does not support OAuth2' };
  }

  const credential = await getCredential(credentialId, userId);
  if (!credential || !credential.data.refreshToken) {
    return { success: false, error: 'No refresh token available' };
  }

  const { tokenUrl, refreshUrl } = connector.auth.oauth2;
  const url = refreshUrl || tokenUrl;

  const clientId =
    (credential.data.clientId as string) || getClientId(connector.id);
  const clientSecret =
    (credential.data.clientSecret as string) || getClientSecret(connector.id);

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: credential.data.refreshToken as string,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      return { success: false, error: `Refresh failed: ${response.status} - ${errorText}` };
    }

    const tokenResponse: OAuth2TokenResponse = await response.json();

    await updateCredential(credentialId, userId, {
      data: {
        ...credential.data,
        accessToken: tokenResponse.access_token,
        refreshToken: tokenResponse.refresh_token || credential.data.refreshToken,
        expires_in: tokenResponse.expires_in,
      },
    });

    return { success: true };
  } catch (error) {
    console.error('Token refresh failed:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Refresh failed',
    };
  }
}

function getClientId(connectorId: string): string {
  const envKey = `OAUTH_${connectorId.toUpperCase()}_CLIENT_ID`;
  return process.env[envKey] || process.env[`${connectorId.toUpperCase()}_CLIENT_ID`] || '';
}

function getClientSecret(connectorId: string): string {
  const envKey = `OAUTH_${connectorId.toUpperCase()}_CLIENT_SECRET`;
  return process.env[envKey] || process.env[`${connectorId.toUpperCase()}_CLIENT_SECRET`] || '';
}

export function getOAuth2RedirectUri(baseUrl: string, connectorId: string): string {
  const base = baseUrl.replace(/\/$/, '');
  return `${base}/v1/connectors/oauth2/callback/${connectorId}`;
}

export function validateOAuth2Config(connector: ConnectorDefinition): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (connector.auth.type !== 'oauth2') {
    errors.push('Connector auth type is not oauth2');
    return { valid: false, errors };
  }

  const oauth2 = connector.auth.oauth2;
  if (!oauth2) {
    errors.push('OAuth2 configuration is missing');
    return { valid: false, errors };
  }

  if (!oauth2.authorizationUrl) {
    errors.push('Authorization URL is required');
  }

  if (!oauth2.tokenUrl) {
    errors.push('Token URL is required');
  }

  if (!oauth2.scopes || oauth2.scopes.length === 0) {
    errors.push('At least one scope is required');
  }

  const clientId = getClientId(connector.id);
  const clientSecret = getClientSecret(connector.id);

  if (!clientId) {
    errors.push(`Client ID not configured for ${connector.id}`);
  }

  if (!clientSecret) {
    errors.push(`Client Secret not configured for ${connector.id}`);
  }

  return { valid: errors.length === 0, errors };
}
