/**
 * Phase 4.1 — Security Middleware
 * Request-level security checks, rate limiting, and audit logging.
 */

import { Context, Next } from 'hono';
import {
  detectPromptInjection,
  getSecurityReport,
  detectPII,
  filterPIIFromOutput,
  logAuth,
  logSecurityEvent,
  logDataAccess,
  checkGuardrails,
  GuardrailConfig,
} from '../services/security';

interface RateLimitEntry {
  count: number;
  windowStart: number;
}

const rateLimitStore = new Map<string, RateLimitEntry>();

export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (c: Context) => string;
  skipFailedRequests?: boolean;
  message?: string;
}

const DEFAULT_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60000,
  maxRequests: 100,
  message: 'Too many requests, please try again later',
};

export function rateLimiter(config: Partial<RateLimitConfig> = {}) {
  const finalConfig = { ...DEFAULT_RATE_LIMIT, ...config };

  return async (c: Context, next: Next) => {
    const key = finalConfig.keyGenerator?.(c) ?? getRateLimitKey(c);
    const now = Date.now();

    let entry = rateLimitStore.get(key);

    if (!entry || now - entry.windowStart > finalConfig.windowMs) {
      entry = { count: 0, windowStart: now };
    }

    entry.count++;
    rateLimitStore.set(key, entry);

    const remaining = Math.max(0, finalConfig.maxRequests - entry.count);
    const resetTime = entry.windowStart + finalConfig.windowMs;

    c.header('X-RateLimit-Limit', String(finalConfig.maxRequests));
    c.header('X-RateLimit-Remaining', String(remaining));
    c.header('X-RateLimit-Reset', String(Math.ceil(resetTime / 1000)));

    if (entry.count > finalConfig.maxRequests) {
      const userId = (c.get('user') as { id?: string } | undefined)?.id;

      await logSecurityEvent(
        'rate_limit_exceeded',
        'warning',
        userId,
        undefined,
        {
          key,
          count: entry.count,
          limit: finalConfig.maxRequests,
          path: c.req.path,
        },
        { ipAddress: getClientIP(c), userAgent: c.req.header('user-agent') }
      );

      return c.json(
        { error: finalConfig.message, retryAfter: Math.ceil((resetTime - now) / 1000) },
        429
      );
    }

    await next();
  };
}

function getRateLimitKey(c: Context): string {
  const userId = (c.get('user') as { id?: string } | undefined)?.id;
  if (userId) return `user:${userId}`;

  const ip = getClientIP(c);
  return `ip:${ip}`;
}

function getClientIP(c: Context): string {
  return (
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
    c.req.header('x-real-ip') ||
    'unknown'
  );
}

export function securityHeadersMiddleware() {
  return async (c: Context, next: Next) => {
    await next();

    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('X-XSS-Protection', '1; mode=block');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', 'geolocation=(), camera=(), microphone=()');

    if (c.req.url.startsWith('https://')) {
      c.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
  };
}

export interface InputValidationConfig {
  checkInjection: boolean;
  checkPII: boolean;
  injectionsBlockLevel: 'none' | 'warning' | 'block';
  piiBlockLevel: 'none' | 'warning' | 'mask' | 'block';
  fields?: string[];
}

const DEFAULT_INPUT_VALIDATION: InputValidationConfig = {
  checkInjection: true,
  checkPII: true,
  injectionsBlockLevel: 'block',
  piiBlockLevel: 'warning',
};

export function inputValidationMiddleware(config: Partial<InputValidationConfig> = {}) {
  const finalConfig = { ...DEFAULT_INPUT_VALIDATION, ...config };

  return async (c: Context, next: Next) => {
    if (!['POST', 'PUT', 'PATCH'].includes(c.req.method)) {
      return next();
    }

    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return next();
    }

    const fieldsToCheck = finalConfig.fields || getTextFields(body);

    for (const field of fieldsToCheck) {
      const value = getNestedValue(body, field);
      if (typeof value !== 'string') continue;

      if (finalConfig.checkInjection) {
        const report = getSecurityReport(value);

        if (report.riskLevel === 'critical' || report.riskLevel === 'high') {
          const userId = (c.get('user') as { id?: string } | undefined)?.id;

          await logSecurityEvent(
            'injection_detected',
            report.riskLevel === 'critical' ? 'critical' : 'error',
            userId,
            undefined,
            {
              field,
              riskLevel: report.riskLevel,
              threats: report.details.threats.map((t) => t.type),
              path: c.req.path,
            },
            { ipAddress: getClientIP(c), userAgent: c.req.header('user-agent') }
          );

          if (finalConfig.injectionsBlockLevel === 'block') {
            return c.json(
              {
                error: 'Request blocked due to potential security threat',
                field,
                riskLevel: report.riskLevel,
              },
              400
            );
          }
        }
      }

      if (finalConfig.checkPII) {
        const piiResult = detectPII(value);

        if (piiResult.hasPII) {
          const userId = (c.get('user') as { id?: string } | undefined)?.id;

          await logSecurityEvent(
            'pii_in_input',
            'warning',
            userId,
            undefined,
            {
              field,
              piiTypes: Object.keys(piiResult.statistics.byType),
              count: piiResult.statistics.totalEntities,
              path: c.req.path,
            },
            { ipAddress: getClientIP(c), userAgent: c.req.header('user-agent') }
          );

          if (finalConfig.piiBlockLevel === 'block') {
            return c.json(
              {
                error: 'Request contains sensitive personal information',
                field,
                piiTypes: Object.keys(piiResult.statistics.byType),
              },
              400
            );
          }
        }
      }
    }

    await next();
  };
}

function getTextFields(obj: Record<string, unknown>, prefix = ''): string[] {
  const fields: string[] = [];

  for (const [key, value] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${key}` : key;

    if (typeof value === 'string') {
      fields.push(path);
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      fields.push(...getTextFields(value as Record<string, unknown>, path));
    }
  }

  return fields;
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split('.');
  let current: unknown = obj;

  for (const part of parts) {
    if (current === null || current === undefined) return undefined;
    current = (current as Record<string, unknown>)[part];
  }

  return current;
}

export interface OutputFilterConfig {
  filterPII: boolean;
  piiMode: 'mask' | 'redact' | 'remove';
  minimumConfidence?: number;
}

const DEFAULT_OUTPUT_FILTER: OutputFilterConfig = {
  filterPII: true,
  piiMode: 'mask',
  minimumConfidence: 0.7,
};

export function outputFilterMiddleware(config: Partial<OutputFilterConfig> = {}) {
  const finalConfig = { ...DEFAULT_OUTPUT_FILTER, ...config };

  return async (c: Context, next: Next) => {
    await next();

    if (!finalConfig.filterPII) return;

    const contentType = c.res.headers.get('content-type');
    if (!contentType?.includes('application/json')) return;

    const originalBody = await c.res.text();
    if (!originalBody) return;

    try {
      const json = JSON.parse(originalBody);
      const filtered = filterObjectPII(json, finalConfig);

      c.res = new Response(JSON.stringify(filtered), {
        status: c.res.status,
        headers: c.res.headers,
      });
    } catch {
      // Not valid JSON, skip filtering
    }
  };
}

function filterObjectPII(obj: unknown, config: OutputFilterConfig): unknown {
  if (typeof obj === 'string') {
    return filterPIIFromOutput(obj, {
      mode: config.piiMode,
      minimumConfidence: config.minimumConfidence,
    });
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => filterObjectPII(item, config));
  }

  if (obj && typeof obj === 'object') {
    const filtered: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      filtered[key] = filterObjectPII(value, config);
    }
    return filtered;
  }

  return obj;
}

export function guardrailMiddleware(config: Partial<GuardrailConfig> = {}) {
  return async (c: Context, next: Next) => {
    if (!['POST', 'PUT', 'PATCH'].includes(c.req.method)) {
      return next();
    }

    const aiPaths = ['/chat', '/agents', '/rag', '/search'];
    const isAIPath = aiPaths.some((path) => c.req.path.includes(path));
    if (!isAIPath) {
      return next();
    }

    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return next();
    }

    const contentFields = ['message', 'prompt', 'query', 'input', 'content'];
    let contentToCheck: string | undefined;

    for (const field of contentFields) {
      if (typeof body[field] === 'string') {
        contentToCheck = body[field] as string;
        break;
      }
    }

    if (!contentToCheck) {
      return next();
    }

    const result = checkGuardrails(contentToCheck, config);

    if (!result.allowed) {
      const userId = (c.get('user') as { id?: string } | undefined)?.id;

      await logSecurityEvent(
        'guardrail_blocked',
        result.violations.some((v) => v.severity === 'critical') ? 'critical' : 'warning',
        userId,
        undefined,
        {
          violations: result.violations.map((v) => ({ type: v.type, severity: v.severity })),
          score: result.score,
          path: c.req.path,
        },
        { ipAddress: getClientIP(c), userAgent: c.req.header('user-agent') }
      );

      return c.json(
        {
          error: 'Content blocked by safety guardrails',
          violations: result.violations.map((v) => ({
            type: v.type,
            message: v.message,
          })),
        },
        400
      );
    }

    await next();
  };
}

export function requestAuditMiddleware() {
  return async (c: Context, next: Next) => {
    const startTime = Date.now();

    await next();

    const duration = Date.now() - startTime;
    const user = c.get('user') as { id?: string; orgId?: string } | undefined;

    if (user?.id) {
      const method = c.req.method;
      const isRead = method === 'GET' || method === 'HEAD';
      const isWrite = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

      if (isRead || isWrite) {
        await logDataAccess(
          isWrite ? 'write' : 'read',
          user.id,
          user.orgId,
          'api_endpoint',
          c.req.path,
          {
            method,
            path: c.req.path,
            status: c.res.status,
            duration,
          },
          {
            ipAddress: getClientIP(c),
            userAgent: c.req.header('user-agent'),
            duration,
          }
        );
      }
    }
  };
}
