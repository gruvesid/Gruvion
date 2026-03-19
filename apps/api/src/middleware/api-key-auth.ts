/**
 * Phase 4.5 — API key auth for external API. Use on /v1/external/* routes.
 */
import type { Context, Next } from 'hono';
import { validateApiKey } from '../services/api-keys';

export interface ApiKeyInfo {
  keyId: string;
  orgId: string;
  scopes: string[];
  rateLimit: number;
  createdBy: string;
}

declare module 'hono' {
  interface ContextVariableMap {
    apiKey: ApiKeyInfo;
    orgId: string;
  }
}

export async function apiKeyAuth(c: Context, next: Next) {
  const authHeader = c.req.header('Authorization');
  const rawKey = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!rawKey || !rawKey.startsWith('gvn_')) {
    return c.json({ error: 'missing_api_key', message: 'Provide Bearer token with gvn_ prefix' }, 401);
  }

  const result = await validateApiKey(rawKey);
  if (!result) {
    return c.json({ error: 'invalid_api_key', message: 'Invalid or expired API key' }, 401);
  }

  c.set('apiKey', {
    keyId: result.keyId,
    orgId: result.orgId,
    scopes: result.scopes,
    rateLimit: result.rateLimit,
    createdBy: result.createdBy,
  });
  c.set('orgId', result.orgId);
  await next();
}

export function requireScope(scope: string) {
  return async (c: Context, next: Next) => {
    const apiKey = c.get('apiKey');
    const hasScope = apiKey.scopes.includes(scope) || apiKey.scopes.includes('*');
    if (!hasScope) {
      return c.json({ error: 'insufficient_scope', required: scope }, 403);
    }
    await next();
  };
}
