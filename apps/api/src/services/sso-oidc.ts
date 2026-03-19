/**
 * Phase 4.1 — OIDC helper: discovery, auth URL, token exchange. Uses fetch + JWT decode (no openid-client).
 * For production, add ID token signature verification via JWKS.
 */
import jwt from 'jsonwebtoken';
import type { OidcConfig } from './sso';

const GOOGLE_DISCOVERY = 'https://accounts.google.com/.well-known/openid-configuration';
const MICROSOFT_DISCOVERY_TENANT = 'common'; // or org-specific tenant

export interface DiscoveryDoc {
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri?: string;
}

export async function getDiscovery(provider: 'google' | 'microsoft' | 'okta', config: OidcConfig): Promise<DiscoveryDoc> {
  if (provider === 'google') {
    const res = await fetch(GOOGLE_DISCOVERY);
    if (!res.ok) throw new Error('Google discovery failed');
    return res.json();
  }
  if (provider === 'microsoft') {
    const tenant = config.tenant || MICROSOFT_DISCOVERY_TENANT;
    const url = `https://login.microsoftonline.com/${tenant}/v2.0/.well-known/openid-configuration`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Microsoft discovery failed');
    return res.json();
  }
  if (provider === 'okta' && config.issuer) {
    const url = `${config.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`;
    const res = await fetch(url);
    if (!res.ok) throw new Error('Okta discovery failed');
    return res.json();
  }
  throw new Error(`Unknown OIDC provider or missing config: ${provider}`);
}

export function buildAuthUrl(
  discovery: DiscoveryDoc,
  clientId: string,
  redirectUri: string,
  state: string,
  provider: 'google' | 'microsoft' | 'okta'
): string {
  const scope = provider === 'microsoft'
    ? 'openid email profile'
    : 'openid email profile';
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
    nonce: state.slice(-16),
  });
  return `${discovery.authorization_endpoint}?${params.toString()}`;
}

export interface TokenResponse {
  id_token?: string;
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
}

export async function exchangeCode(
  discovery: DiscoveryDoc,
  clientId: string,
  clientSecret: string,
  redirectUri: string,
  code: string
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    client_secret: clientSecret,
  });
  const res = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Token exchange failed: ${res.status} ${text}`);
  }
  return res.json();
}

/** Decode id_token payload without verification (caller should verify in production via JWKS). */
export function decodeIdToken(idToken: string): { sub?: string; email?: string; name?: string; preferred_username?: string } | null {
  try {
    const decoded = jwt.decode(idToken) as Record<string, unknown> | null;
    if (!decoded || typeof decoded !== 'object') return null;
    return {
      sub: decoded.sub as string | undefined,
      email: (decoded.email as string) || (decoded.preferred_username as string),
      name: (decoded.name as string) || (decoded.given_name as string) || (decoded.preferred_username as string),
      preferred_username: decoded.preferred_username as string | undefined,
    };
  } catch {
    return null;
  }
}
