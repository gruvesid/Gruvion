/**
 * Phase 4.1 — Security API Routes
 * Endpoints for security scanning, audit logs, and guardrail management.
 */

import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import {
  detectPromptInjection,
  getSecurityReport,
  detectPII,
  getPIIReport,
  filterPIIFromOutput,
  auditLogger,
  AuditLogQuery,
  checkGuardrails,
  checkWithPolicy,
  DEFAULT_POLICIES,
  getPolicy,
  GuardrailConfig,
  detectTopics,
} from '../services/security';

const security = new Hono();

security.use('*', authMiddleware);

security.post('/v1/security/scan/injection', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{ text: string }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const result = detectPromptInjection(body.text);
  const report = getSecurityReport(body.text);

  return c.json({
    safe: result.safe,
    score: result.score,
    riskLevel: report.riskLevel,
    summary: report.summary,
    threats: result.threats.map((t) => ({
      type: t.type,
      severity: t.severity,
      description: t.description,
      pattern: t.pattern,
    })),
    sanitizedText: result.sanitizedInput,
  });
});

security.post('/v1/security/scan/pii', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{ text: string; mode?: 'detect' | 'mask' | 'redact' }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const report = getPIIReport(body.text);

  const response: Record<string, unknown> = {
    hasPII: report.details.hasPII,
    riskLevel: report.riskLevel,
    summary: report.summary,
    statistics: report.details.statistics,
    recommendations: report.recommendations,
    entities: report.details.entities.map((e) => ({
      type: e.type,
      confidence: e.confidence,
      masked: e.masked,
    })),
  };

  if (body.mode === 'mask') {
    response.maskedText = report.details.maskedText;
  } else if (body.mode === 'redact') {
    response.redactedText = report.details.redactedText;
  }

  return c.json(response);
});

security.post('/v1/security/scan/guardrails', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{
    text: string;
    policyId?: string;
    config?: Partial<GuardrailConfig>;
  }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  let result;

  if (body.policyId) {
    try {
      result = checkWithPolicy(body.text, body.policyId);
    } catch (err) {
      return c.json({ error: (err as Error).message }, 400);
    }
  } else {
    result = checkGuardrails(body.text, body.config);
  }

  return c.json({
    allowed: result.allowed,
    score: result.score,
    requiresReview: result.requiresReview,
    violations: result.violations.map((v) => ({
      type: v.type,
      severity: v.severity,
      message: v.message,
      category: v.category,
    })),
    detectedTopics: detectTopics(body.text),
  });
});

security.get('/v1/security/guardrails/policies', requirePermission('security:read'), async (c) => {
  return c.json({
    policies: DEFAULT_POLICIES.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      isDefault: p.isDefault,
      enabledChecks: p.config.enabledChecks,
      strictMode: p.config.strictMode,
    })),
  });
});

security.get('/v1/security/guardrails/policies/:id', requirePermission('security:read'), async (c) => {
  const id = c.req.param('id');
  const policy = getPolicy(id);

  if (!policy) {
    return c.json({ error: 'Policy not found' }, 404);
  }

  return c.json({
    id: policy.id,
    name: policy.name,
    description: policy.description,
    isDefault: policy.isDefault,
    config: policy.config,
  });
});

security.get('/v1/security/audit', requirePermission('security:read'), async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };

  const query: AuditLogQuery = {
    orgId: user.orgId,
    userId: c.req.query('userId') || undefined,
    category: c.req.query('category') as AuditLogQuery['category'],
    action: c.req.query('action') || undefined,
    severity: c.req.query('severity')?.split(',') as AuditLogQuery['severity'],
    resourceType: c.req.query('resourceType') || undefined,
    resourceId: c.req.query('resourceId') || undefined,
    outcome: c.req.query('outcome') as AuditLogQuery['outcome'],
    startDate: c.req.query('startDate') || undefined,
    endDate: c.req.query('endDate') || undefined,
    minRiskScore: c.req.query('minRiskScore') ? parseFloat(c.req.query('minRiskScore')!) : undefined,
    limit: c.req.query('limit') ? parseInt(c.req.query('limit')!, 10) : 50,
    offset: c.req.query('offset') ? parseInt(c.req.query('offset')!, 10) : 0,
  };

  const result = await auditLogger.query(query);

  return c.json({
    entries: result.entries,
    total: result.total,
    limit: query.limit,
    offset: query.offset,
  });
});

security.get('/v1/security/audit/summary', requirePermission('security:read'), async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };

  if (!user.orgId) {
    return c.json({ error: 'Organization context required' }, 400);
  }

  const range = (c.req.query('range') as '24h' | '7d' | '30d') || '7d';
  const summary = await auditLogger.getSecuritySummary(user.orgId, range);

  return c.json(summary);
});

security.get('/v1/security/audit/:id', requirePermission('security:read'), async (c) => {
  const id = c.req.param('id');
  const user = c.get('user') as { id: string; orgId?: string };

  const result = await auditLogger.query({
    orgId: user.orgId,
    limit: 1,
    offset: 0,
  });

  const entry = result.entries.find((e) => e.id === id);

  if (!entry) {
    return c.json({ error: 'Audit entry not found' }, 404);
  }

  return c.json(entry);
});

security.post('/v1/security/filter', requirePermission('security:write'), async (c) => {
  const body = await c.req.json<{
    text: string;
    options?: {
      pii?: { mode: 'mask' | 'redact' | 'remove'; minimumConfidence?: number };
      injection?: { sanitize: boolean };
    };
  }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  let filteredText = body.text;
  const appliedFilters: string[] = [];

  if (body.options?.pii) {
    filteredText = filterPIIFromOutput(filteredText, {
      mode: body.options.pii.mode,
      minimumConfidence: body.options.pii.minimumConfidence,
    });
    appliedFilters.push(`pii:${body.options.pii.mode}`);
  }

  if (body.options?.injection?.sanitize) {
    const result = detectPromptInjection(filteredText);
    if (result.sanitizedInput) {
      filteredText = result.sanitizedInput;
      appliedFilters.push('injection:sanitize');
    }
  }

  return c.json({
    originalLength: body.text.length,
    filteredLength: filteredText.length,
    filteredText,
    appliedFilters,
  });
});

security.post('/v1/security/validate', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{
    text: string;
    checks: ('injection' | 'pii' | 'guardrails')[];
    guardrailPolicy?: string;
  }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const checks = body.checks || ['injection', 'pii', 'guardrails'];
  const results: Record<string, unknown> = {};
  let overallSafe = true;
  let highestRisk: 'none' | 'low' | 'medium' | 'high' | 'critical' = 'none';

  if (checks.includes('injection')) {
    const report = getSecurityReport(body.text);
    results.injection = {
      safe: report.details.safe,
      riskLevel: report.riskLevel,
      threatCount: report.details.threats.length,
    };
    if (!report.details.safe) overallSafe = false;
    highestRisk = compareRiskLevels(highestRisk, report.riskLevel);
  }

  if (checks.includes('pii')) {
    const report = getPIIReport(body.text);
    results.pii = {
      hasPII: report.details.hasPII,
      riskLevel: report.riskLevel,
      entityCount: report.details.statistics.totalEntities,
    };
    if (report.riskLevel === 'high' || report.riskLevel === 'critical') {
      overallSafe = false;
    }
    highestRisk = compareRiskLevels(highestRisk, report.riskLevel);
  }

  if (checks.includes('guardrails')) {
    const guardrailResult = body.guardrailPolicy
      ? checkWithPolicy(body.text, body.guardrailPolicy)
      : checkGuardrails(body.text);

    const guardrailRisk = guardrailResult.allowed
      ? guardrailResult.score < 0.3
        ? 'low'
        : 'medium'
      : guardrailResult.violations.some((v) => v.severity === 'critical')
        ? 'critical'
        : 'high';

    results.guardrails = {
      allowed: guardrailResult.allowed,
      score: guardrailResult.score,
      violationCount: guardrailResult.violations.length,
      requiresReview: guardrailResult.requiresReview,
    };

    if (!guardrailResult.allowed) overallSafe = false;
    highestRisk = compareRiskLevels(highestRisk, guardrailRisk as typeof highestRisk);
  }

  return c.json({
    overallSafe,
    highestRisk,
    results,
  });
});

function compareRiskLevels(
  a: 'none' | 'low' | 'medium' | 'high' | 'critical',
  b: 'none' | 'low' | 'medium' | 'high' | 'critical'
): 'none' | 'low' | 'medium' | 'high' | 'critical' {
  const order = ['none', 'low', 'medium', 'high', 'critical'];
  return order.indexOf(a) > order.indexOf(b) ? a : b;
}

// ---------- DLP (Data Loss Prevention) Endpoints ----------

import {
  dlpService,
  classifyContent,
  scanForDLP,
  redactContent,
  DataCategory,
  DLPPolicy,
} from '../services/security/dlp';

security.post('/v1/security/dlp/classify', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{ text: string }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const result = classifyContent(body.text);

  return c.json({
    sensitivityLevel: result.sensitivityLevel,
    categories: result.categories,
    confidence: result.confidence,
    requiresEncryption: result.requiresEncryption,
    retentionPolicy: result.retentionPolicy,
    recommendations: result.recommendations,
    detectedElementCount: result.detectedElements.length,
  });
});

security.post('/v1/security/dlp/scan', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{ text: string }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const result = scanForDLP(body.text);

  return c.json({
    allowed: result.allowed,
    scanId: result.scanId,
    timestamp: result.timestamp,
    classification: {
      sensitivityLevel: result.classification.sensitivityLevel,
      categories: result.classification.categories,
      confidence: result.classification.confidence,
    },
    triggeredPolicies: result.triggeredPolicies.map((tp) => ({
      policyId: tp.policy.id,
      policyName: tp.policy.name,
      matchedRules: tp.matchedRules,
    })),
    actions: result.actions.map((a) => a.type),
  });
});

security.post('/v1/security/dlp/redact', requirePermission('security:write'), async (c) => {
  const body = await c.req.json<{ text: string; categories?: DataCategory[] }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const redactedText = redactContent(body.text, body.categories);

  return c.json({
    originalLength: body.text.length,
    redactedLength: redactedText.length,
    redactedText,
    categoriesRedacted: body.categories || 'all',
  });
});

security.get('/v1/security/dlp/policies', requirePermission('security:read'), async (c) => {
  const policies = dlpService.getPolicies();

  return c.json({
    policies: policies.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description,
      enabled: p.enabled,
      priority: p.priority,
      ruleCount: p.rules.length,
      actions: p.actions.map((a) => a.type),
    })),
  });
});

security.post('/v1/security/dlp/policies', requirePermission('security:admin'), async (c) => {
  const body = await c.req.json<DLPPolicy>();

  if (!body.id || !body.name || !body.rules || !body.actions) {
    return c.json({ error: 'Invalid policy format' }, 400);
  }

  dlpService.addPolicy(body);

  return c.json({ success: true, policyId: body.id });
});

security.delete('/v1/security/dlp/policies/:id', requirePermission('security:admin'), async (c) => {
  const id = c.req.param('id');

  const removed = dlpService.removePolicy(id);

  if (!removed) {
    return c.json({ error: 'Policy not found' }, 404);
  }

  return c.json({ success: true, removedPolicyId: id });
});

// ---------- Topic Classification Endpoints ----------

import {
  topicClassifier,
  classifyTopics,
  isContentSafe,
  getBlockedTopics,
  SensitiveTopic,
} from '../services/security/topic-classifier';

security.post('/v1/security/topics/classify', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{ text: string }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const result = classifyTopics(body.text);

  return c.json({
    isSecure: result.isSecure,
    overallRisk: result.overallRisk,
    blockedTopics: result.blockedTopics,
    warnings: result.warnings,
    processingTimeMs: result.processingTimeMs,
    topics: result.topics.map((t) => ({
      topic: t.topic,
      confidence: t.confidence,
      severity: t.severity,
      indicatorCount: t.matchedIndicators.length,
    })),
  });
});

security.post('/v1/security/topics/check', requirePermission('security:read'), async (c) => {
  const body = await c.req.json<{ text: string }>();

  if (!body.text || typeof body.text !== 'string') {
    return c.json({ error: 'Text is required' }, 400);
  }

  const safe = isContentSafe(body.text);
  const blocked = getBlockedTopics(body.text);

  return c.json({
    safe,
    blockedTopics: blocked,
  });
});

security.get('/v1/security/topics/config', requirePermission('security:read'), async (c) => {
  const config = topicClassifier.getConfig();

  return c.json({
    enabledTopics: config.enabledTopics,
    blockedTopics: config.blockedTopics,
    minConfidenceThreshold: config.minConfidenceThreshold,
    strictMode: config.strictMode,
  });
});

security.put('/v1/security/topics/config', requirePermission('security:admin'), async (c) => {
  const body = await c.req.json<{
    enabledTopics?: SensitiveTopic[];
    blockedTopics?: SensitiveTopic[];
    minConfidenceThreshold?: number;
    strictMode?: boolean;
  }>();

  topicClassifier.updateConfig(body);

  return c.json({ success: true, config: topicClassifier.getConfig() });
});

export default security;
