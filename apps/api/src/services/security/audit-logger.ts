/**
 * Phase 4.1 — Comprehensive Audit Logging
 * Logs all security-relevant events for compliance and forensics.
 */

import { getDb } from '../database';
import { randomBytes } from 'crypto';

export type AuditEventCategory =
  | 'authentication'
  | 'authorization'
  | 'data_access'
  | 'data_modification'
  | 'ai_interaction'
  | 'security'
  | 'configuration'
  | 'integration'
  | 'admin';

export type AuditEventSeverity = 'debug' | 'info' | 'warning' | 'error' | 'critical';

export interface AuditEvent {
  id: string;
  timestamp: string;
  category: AuditEventCategory;
  action: string;
  severity: AuditEventSeverity;
  userId?: string;
  orgId?: string;
  resourceType?: string;
  resourceId?: string;
  details: Record<string, unknown>;
  metadata: {
    ipAddress?: string;
    userAgent?: string;
    sessionId?: string;
    requestId?: string;
    duration?: number;
  };
  outcome: 'success' | 'failure' | 'partial';
  riskScore?: number;
}

export interface AuditLogQuery {
  userId?: string;
  orgId?: string;
  category?: AuditEventCategory;
  action?: string;
  severity?: AuditEventSeverity | AuditEventSeverity[];
  resourceType?: string;
  resourceId?: string;
  outcome?: 'success' | 'failure' | 'partial';
  startDate?: string;
  endDate?: string;
  minRiskScore?: number;
  limit?: number;
  offset?: number;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  category: AuditEventCategory;
  action: string;
  severity: AuditEventSeverity;
  userId?: string;
  orgId?: string;
  resourceType?: string;
  resourceId?: string;
  details: Record<string, unknown>;
  ipAddress?: string;
  userAgent?: string;
  sessionId?: string;
  requestId?: string;
  duration?: number;
  outcome: 'success' | 'failure' | 'partial';
  riskScore?: number;
}

const ACTION_RISK_SCORES: Record<string, number> = {
  'auth.login_failed': 0.3,
  'auth.login_failed_locked': 0.7,
  'auth.password_reset': 0.2,
  'auth.mfa_disabled': 0.5,
  'auth.api_key_created': 0.3,
  'auth.api_key_deleted': 0.2,
  'security.injection_detected': 0.8,
  'security.pii_exposed': 0.6,
  'security.rate_limit_exceeded': 0.4,
  'security.permission_denied': 0.3,
  'security.suspicious_activity': 0.7,
  'data.bulk_export': 0.4,
  'data.bulk_delete': 0.6,
  'data.sensitive_access': 0.5,
  'ai.guardrail_triggered': 0.5,
  'ai.harmful_content_detected': 0.7,
  'admin.settings_changed': 0.4,
  'admin.user_role_changed': 0.5,
  'admin.org_settings_changed': 0.4,
};

class AuditLogger {
  private buffer: AuditEvent[] = [];
  private flushInterval: ReturnType<typeof setInterval> | null = null;
  private batchSize = 50;
  private flushIntervalMs = 5000;

  constructor() {
    this.startBackgroundFlush();
  }

  private startBackgroundFlush(): void {
    if (this.flushInterval) return;

    this.flushInterval = setInterval(() => {
      this.flush().catch((err) => console.error('[audit] Flush error:', err));
    }, this.flushIntervalMs);
  }

  stopBackgroundFlush(): void {
    if (this.flushInterval) {
      clearInterval(this.flushInterval);
      this.flushInterval = null;
    }
  }

  async log(event: Omit<AuditEvent, 'id' | 'timestamp'>): Promise<string> {
    const id = randomBytes(16).toString('hex');
    const timestamp = new Date().toISOString();

    const riskScore = event.riskScore ?? this.calculateRiskScore(event);

    const fullEvent: AuditEvent = {
      ...event,
      id,
      timestamp,
      riskScore,
    };

    this.buffer.push(fullEvent);

    if (this.buffer.length >= this.batchSize) {
      await this.flush();
    }

    if (event.severity === 'critical' || riskScore >= 0.7) {
      await this.flush();
      this.triggerAlert(fullEvent);
    }

    return id;
  }

  private calculateRiskScore(event: Omit<AuditEvent, 'id' | 'timestamp'>): number {
    let score = ACTION_RISK_SCORES[event.action] || 0;

    if (event.outcome === 'failure') {
      score += 0.1;
    }

    switch (event.severity) {
      case 'critical':
        score += 0.3;
        break;
      case 'error':
        score += 0.2;
        break;
      case 'warning':
        score += 0.1;
        break;
    }

    return Math.min(score, 1);
  }

  private triggerAlert(event: AuditEvent): void {
    console.warn('[SECURITY ALERT]', {
      action: event.action,
      severity: event.severity,
      riskScore: event.riskScore,
      userId: event.userId,
      details: event.details,
    });
  }

  async flush(): Promise<void> {
    if (this.buffer.length === 0) return;

    const eventsToFlush = [...this.buffer];
    this.buffer = [];

    const db = getDb();

    const stmt = db.prepare(`
      INSERT INTO security_audit_log (
        id, timestamp, category, action, severity, user_id, org_id,
        resource_type, resource_id, details, ip_address, user_agent,
        session_id, request_id, duration, outcome, risk_score
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const insertMany = db.transaction((events: AuditEvent[]) => {
      for (const event of events) {
        stmt.run(
          event.id,
          event.timestamp,
          event.category,
          event.action,
          event.severity,
          event.userId || null,
          event.orgId || null,
          event.resourceType || null,
          event.resourceId || null,
          JSON.stringify(event.details),
          event.metadata.ipAddress || null,
          event.metadata.userAgent || null,
          event.metadata.sessionId || null,
          event.metadata.requestId || null,
          event.metadata.duration || null,
          event.outcome,
          event.riskScore || null
        );
      }
    });

    try {
      insertMany(eventsToFlush);
    } catch (err) {
      console.error('[audit] Failed to flush events:', err);
      this.buffer = [...eventsToFlush, ...this.buffer];
    }
  }

  async query(params: AuditLogQuery): Promise<{ entries: AuditLogEntry[]; total: number }> {
    const db = getDb();
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (params.userId) {
      conditions.push('user_id = ?');
      values.push(params.userId);
    }

    if (params.orgId) {
      conditions.push('org_id = ?');
      values.push(params.orgId);
    }

    if (params.category) {
      conditions.push('category = ?');
      values.push(params.category);
    }

    if (params.action) {
      conditions.push('action LIKE ?');
      values.push(`%${params.action}%`);
    }

    if (params.severity) {
      if (Array.isArray(params.severity)) {
        conditions.push(`severity IN (${params.severity.map(() => '?').join(', ')})`);
        values.push(...params.severity);
      } else {
        conditions.push('severity = ?');
        values.push(params.severity);
      }
    }

    if (params.resourceType) {
      conditions.push('resource_type = ?');
      values.push(params.resourceType);
    }

    if (params.resourceId) {
      conditions.push('resource_id = ?');
      values.push(params.resourceId);
    }

    if (params.outcome) {
      conditions.push('outcome = ?');
      values.push(params.outcome);
    }

    if (params.startDate) {
      conditions.push('timestamp >= ?');
      values.push(params.startDate);
    }

    if (params.endDate) {
      conditions.push('timestamp <= ?');
      values.push(params.endDate);
    }

    if (params.minRiskScore !== undefined) {
      conditions.push('risk_score >= ?');
      values.push(params.minRiskScore);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = db.prepare(`SELECT COUNT(*) as count FROM security_audit_log ${whereClause}`).get(
      ...values
    ) as { count: number };

    const limit = params.limit || 50;
    const offset = params.offset || 0;

    const rows = db.prepare(`
      SELECT id, timestamp, category, action, severity, user_id, org_id,
             resource_type, resource_id, details, ip_address, user_agent,
             session_id, request_id, duration, outcome, risk_score
      FROM security_audit_log
      ${whereClause}
      ORDER BY timestamp DESC
      LIMIT ? OFFSET ?
    `).all(...values, limit, offset) as Array<{
      id: string;
      timestamp: string;
      category: string;
      action: string;
      severity: string;
      user_id: string | null;
      org_id: string | null;
      resource_type: string | null;
      resource_id: string | null;
      details: string;
      ip_address: string | null;
      user_agent: string | null;
      session_id: string | null;
      request_id: string | null;
      duration: number | null;
      outcome: string;
      risk_score: number | null;
    }>;

    const entries: AuditLogEntry[] = rows.map((row) => ({
      id: row.id,
      timestamp: row.timestamp,
      category: row.category as AuditEventCategory,
      action: row.action,
      severity: row.severity as AuditEventSeverity,
      userId: row.user_id || undefined,
      orgId: row.org_id || undefined,
      resourceType: row.resource_type || undefined,
      resourceId: row.resource_id || undefined,
      details: JSON.parse(row.details || '{}'),
      ipAddress: row.ip_address || undefined,
      userAgent: row.user_agent || undefined,
      sessionId: row.session_id || undefined,
      requestId: row.request_id || undefined,
      duration: row.duration || undefined,
      outcome: row.outcome as 'success' | 'failure' | 'partial',
      riskScore: row.risk_score || undefined,
    }));

    return { entries, total: countRow.count };
  }

  async getSecuritySummary(
    orgId: string,
    range: '24h' | '7d' | '30d' = '7d'
  ): Promise<{
    totalEvents: number;
    byCategory: Record<string, number>;
    bySeverity: Record<string, number>;
    byOutcome: Record<string, number>;
    highRiskEvents: number;
    topActions: Array<{ action: string; count: number }>;
    recentAlerts: AuditLogEntry[];
  }> {
    const db = getDb();

    const rangeMap = {
      '24h': "datetime('now', '-1 day')",
      '7d': "datetime('now', '-7 days')",
      '30d': "datetime('now', '-30 days')",
    };

    const startDate = rangeMap[range];

    const totalRow = db.prepare(`
      SELECT COUNT(*) as count FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate}
    `).get(orgId) as { count: number };

    const categoryRows = db.prepare(`
      SELECT category, COUNT(*) as count FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate}
      GROUP BY category
    `).all(orgId) as Array<{ category: string; count: number }>;

    const severityRows = db.prepare(`
      SELECT severity, COUNT(*) as count FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate}
      GROUP BY severity
    `).all(orgId) as Array<{ severity: string; count: number }>;

    const outcomeRows = db.prepare(`
      SELECT outcome, COUNT(*) as count FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate}
      GROUP BY outcome
    `).all(orgId) as Array<{ outcome: string; count: number }>;

    const highRiskRow = db.prepare(`
      SELECT COUNT(*) as count FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate} AND risk_score >= 0.6
    `).get(orgId) as { count: number };

    const topActionRows = db.prepare(`
      SELECT action, COUNT(*) as count FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate}
      GROUP BY action ORDER BY count DESC LIMIT 10
    `).all(orgId) as Array<{ action: string; count: number }>;

    const alertRows = db.prepare(`
      SELECT * FROM security_audit_log
      WHERE org_id = ? AND timestamp >= ${startDate}
        AND (severity IN ('critical', 'error') OR risk_score >= 0.7)
      ORDER BY timestamp DESC LIMIT 10
    `).all(orgId) as Array<{
      id: string;
      timestamp: string;
      category: string;
      action: string;
      severity: string;
      user_id: string | null;
      org_id: string | null;
      resource_type: string | null;
      resource_id: string | null;
      details: string;
      ip_address: string | null;
      outcome: string;
      risk_score: number | null;
    }>;

    return {
      totalEvents: totalRow.count,
      byCategory: Object.fromEntries(categoryRows.map((r) => [r.category, r.count])),
      bySeverity: Object.fromEntries(severityRows.map((r) => [r.severity, r.count])),
      byOutcome: Object.fromEntries(outcomeRows.map((r) => [r.outcome, r.count])),
      highRiskEvents: highRiskRow.count,
      topActions: topActionRows,
      recentAlerts: alertRows.map((row) => ({
        id: row.id,
        timestamp: row.timestamp,
        category: row.category as AuditEventCategory,
        action: row.action,
        severity: row.severity as AuditEventSeverity,
        userId: row.user_id || undefined,
        orgId: row.org_id || undefined,
        resourceType: row.resource_type || undefined,
        resourceId: row.resource_id || undefined,
        details: JSON.parse(row.details || '{}'),
        ipAddress: row.ip_address || undefined,
        outcome: row.outcome as 'success' | 'failure' | 'partial',
        riskScore: row.risk_score || undefined,
      })),
    };
  }
}

export const auditLogger = new AuditLogger();

export function logAuth(
  action: string,
  userId: string | undefined,
  outcome: 'success' | 'failure',
  details: Record<string, unknown>,
  metadata: AuditEvent['metadata'] = {}
): Promise<string> {
  return auditLogger.log({
    category: 'authentication',
    action: `auth.${action}`,
    severity: outcome === 'failure' ? 'warning' : 'info',
    userId,
    details,
    metadata,
    outcome,
  });
}

export function logDataAccess(
  action: string,
  userId: string,
  orgId: string | undefined,
  resourceType: string,
  resourceId: string | undefined,
  details: Record<string, unknown>,
  metadata: AuditEvent['metadata'] = {}
): Promise<string> {
  return auditLogger.log({
    category: 'data_access',
    action: `data.${action}`,
    severity: 'info',
    userId,
    orgId,
    resourceType,
    resourceId,
    details,
    metadata,
    outcome: 'success',
  });
}

export function logSecurityEvent(
  action: string,
  severity: AuditEventSeverity,
  userId: string | undefined,
  orgId: string | undefined,
  details: Record<string, unknown>,
  metadata: AuditEvent['metadata'] = {}
): Promise<string> {
  return auditLogger.log({
    category: 'security',
    action: `security.${action}`,
    severity,
    userId,
    orgId,
    details,
    metadata,
    outcome: severity === 'critical' || severity === 'error' ? 'failure' : 'success',
  });
}

export function logAIInteraction(
  action: string,
  userId: string,
  orgId: string | undefined,
  details: Record<string, unknown>,
  outcome: 'success' | 'failure' | 'partial',
  metadata: AuditEvent['metadata'] = {}
): Promise<string> {
  return auditLogger.log({
    category: 'ai_interaction',
    action: `ai.${action}`,
    severity: outcome === 'failure' ? 'warning' : 'info',
    userId,
    orgId,
    details,
    metadata,
    outcome,
  });
}
