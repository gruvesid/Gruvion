/**
 * Gruveon Pulse — project signal intelligence API.
 */
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import {
  listProjects,
  getProject,
  createProject,
  updateProject,
  deleteProject,
} from '../services/pulse/projects';
import { runPulseIngest } from '../services/pulse/ingest';
import { runSignalExtraction } from '../services/pulse/signal-worker';
import { addPulseIngestJob, addPulseSignalJobs, addPulseHealthJob } from '../services/pulse/queue';
import { computeHealthScore, persistHealthScore } from '../services/pulse/health-engine';
import { gatherSummaryContext, generateAndStoreSummary } from '../services/pulse/summary';
import { purgeProjectRetention } from '../services/pulse/retention';
import { listConnectorInstances } from '../services/connectors/index';
import { query } from '../services/database';
import { writeAudit } from '../services/audit';
import { emit, EventTypes } from '../services/events';
import { cacheGet, cacheSet, cacheDelete, CacheNamespace } from '../services/cache';
import { buildPdfBuffer } from '../services/pulse/export-pdf';
import { getDefaultLLMConfig } from '../services/llm';

const pulse = new Hono();

pulse.use('*', authMiddleware);
pulse.use('*', async (c, next) => {
  const perm = c.req.method === 'GET' ? 'pulse:read' : 'pulse:write';
  return requirePermission(perm)(c, next);
});

const PULSE_HEALTH_TTL = 60;

// Per-user chat rate-limit: max 20 requests per minute
const CHAT_RATE_LIMIT = 20;
const CHAT_RATE_WINDOW_MS = 60_000;
const chatRateMap = new Map<string, { count: number; windowStart: number }>();
function checkChatRateLimit(userId: string): boolean {
  const now = Date.now();
  const entry = chatRateMap.get(userId);
  if (!entry || now - entry.windowStart >= CHAT_RATE_WINDOW_MS) {
    chatRateMap.set(userId, { count: 1, windowStart: now });
    return true;
  }
  if (entry.count >= CHAT_RATE_LIMIT) return false;
  entry.count++;
  return true;
}

// List projects (with latest health when available, cached 60s)
pulse.get('/v1/pulse/projects', async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  const projects = await listProjects(user.id, orgId || undefined);
  if (projects.length === 0) return c.json({ projects });
  const ids = projects.map((p) => p.id);
  const healthByProject: Record<string, { score: string; scoreNumeric: number }> = {};
  const uncachedIds: string[] = [];
  for (const id of ids) {
    const cached = await cacheGet<{ score: string; scoreNumeric: number }>(CacheNamespace.PULSE, `health:${id}`);
    if (cached) healthByProject[id] = cached;
    else uncachedIds.push(id);
  }
  if (uncachedIds.length > 0) {
    const placeholders = uncachedIds.map(() => '?').join(',');
    const healthRows = await query(
      `SELECT project_id, score, score_numeric FROM pulse_health_scores
       WHERE project_id IN (${placeholders}) ORDER BY computed_at DESC`,
      uncachedIds
    );
    for (const r of healthRows.rows as { project_id: string; score: string; score_numeric: number }[]) {
      if (!healthByProject[r.project_id]) {
        const h = { score: r.score, scoreNumeric: r.score_numeric };
        healthByProject[r.project_id] = h;
        cacheSet(CacheNamespace.PULSE, `health:${r.project_id}`, h, { ttl: PULSE_HEALTH_TTL }).catch(() => {});
      }
    }
  }
  const enriched = projects.map((p) => ({
    ...p,
    health: healthByProject[p.id] ?? null,
  }));
  return c.json({ projects: enriched });
});

// Get project (with signal/sentiment summary, health cached 60s)
pulse.get('/v1/pulse/projects/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const [emailCount, signalEmailCounts, sentAvg, cachedHealth] = await Promise.all([
    query('SELECT COUNT(*) as n FROM pulse_emails WHERE project_id = ?', [id]),
    // Count distinct EMAILS per signal type (not rows) so 1 email with 4 escalation
    // keyword matches = 1 escalation, not 4.
    query(
      `SELECT
         SUM(has_escalation) as escalation,
         SUM(CASE WHEN has_escalation = 0 AND has_risk = 1 THEN 1 ELSE 0 END) as risk,
         SUM(CASE WHEN has_escalation = 0 AND has_appreciation = 1 THEN 1 ELSE 0 END) as appreciation
       FROM (
         SELECT
           email_id,
           MAX(CASE WHEN signal_type = 'escalation' AND closing_only = 0 THEN 1 ELSE 0 END) as has_escalation,
           MAX(CASE WHEN signal_type = 'risk'        AND closing_only = 0 THEN 1 ELSE 0 END) as has_risk,
           MAX(CASE WHEN signal_type = 'appreciation' AND closing_only = 0 THEN 1 ELSE 0 END) as has_appreciation
         FROM pulse_signals WHERE project_id = ?
         GROUP BY email_id
       )`,
      [id]
    ),
    query(
      'SELECT AVG(score) as avg FROM pulse_sentiments WHERE project_id = ?',
      [id]
    ),
    cacheGet<{ score: string; scoreNumeric: number; factors: Record<string, number>; computedAt: string }>(CacheNamespace.PULSE, `health-full:${id}`),
  ]);
  const ec = (emailCount.rows[0] as { n: number })?.n ?? 0;
  const sigEmailRow = signalEmailCounts.rows[0] as { escalation: number | null; risk: number | null; appreciation: number | null } | undefined;
  const sigs = {
    escalation: Number(sigEmailRow?.escalation ?? 0),
    risk: Number(sigEmailRow?.risk ?? 0),
    appreciation: Number(sigEmailRow?.appreciation ?? 0),
  };
  const avgScore = (sentAvg.rows[0] as { avg: number | null })?.avg ?? null;
  let healthObj: { score: string; scoreNumeric: number; factors: Record<string, number>; computedAt: string } | null = cachedHealth;
  if (!healthObj) {
    const latestHealth = await query(
      `SELECT score, score_numeric, factors, computed_at
       FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`,
      [id]
    );
    const healthRow = latestHealth.rows[0] as { score?: string; score_numeric?: number; factors?: string; computed_at?: string } | undefined;
    if (healthRow) {
      healthObj = {
        score: healthRow.score!,
        scoreNumeric: healthRow.score_numeric!,
        factors: healthRow.factors ? JSON.parse(healthRow.factors) : {},
        computedAt: healthRow.computed_at!,
      };
      cacheSet(CacheNamespace.PULSE, `health-full:${id}`, healthObj, { ttl: PULSE_HEALTH_TTL }).catch(() => {});
    }
  }
  return c.json({
    ...project,
    stats: {
      emailCount: ec,
      escalationCount: sigs['escalation'] ?? 0,
      riskCount: sigs['risk'] ?? 0,
      appreciationCount: sigs['appreciation'] ?? 0,
      signals: sigs,
      avgSentiment: avgScore != null ? parseFloat(avgScore.toFixed(3)) : null,
    },
    health: healthObj,
  });
});

// Create project
pulse.post('/v1/pulse/projects', async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const {
    name,
    connectorId,
    connectorInstanceId,
    monitoringEmail,
    config,
  } = body as Record<string, unknown>;
  if (!name || !connectorId || !connectorInstanceId) {
    return c.json({ error: 'name, connectorId, connectorInstanceId required' }, 400);
  }
  const orgId = (body.orgId ?? c.req.header('X-Org-Id')) as string | undefined;
  const project = await createProject(user.id, {
    name: String(name),
    connectorId: String(connectorId),
    connectorInstanceId: String(connectorInstanceId),
    monitoringEmail: monitoringEmail ? String(monitoringEmail) : undefined,
    config: config as Record<string, unknown> | undefined,
    orgId: orgId?.trim() || undefined,
  });
  writeAudit({ userId: user.id, action: 'pulse.project.created', resourceType: 'pulse_project', resourceId: project.id, sourceApp: 'pulse', metadata: { name: project.name } }).catch(() => {});
  return c.json(project, 201);
});

// Update project
pulse.patch('/v1/pulse/projects/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;

  // Validate webhook URLs if provided in config
  const cfg = body.config as Record<string, unknown> | undefined;
  if (cfg) {
    const urlPattern = /^https?:\/\/.+/i;
    const slackUrl = cfg.slack_webhook_url as string | undefined;
    const teamsUrl = cfg.teams_webhook_url as string | undefined;
    if (slackUrl && !urlPattern.test(slackUrl)) {
      return c.json({ error: 'slack_webhook_url must be a valid https:// URL' }, 400);
    }
    if (teamsUrl && !urlPattern.test(teamsUrl)) {
      return c.json({ error: 'teams_webhook_url must be a valid https:// URL' }, 400);
    }
  }

  const project = await updateProject(id, user.id, {
    name: body.name as string | undefined,
    connectorInstanceId: body.connectorInstanceId as string | undefined,
    monitoringEmail: body.monitoringEmail as string | undefined,
    config: cfg,
    status: body.status as string | undefined,
  });
  if (!project) return c.json({ error: 'Project not found' }, 404);
  writeAudit({ userId: user.id, action: 'pulse.project.updated', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse' }).catch(() => {});
  return c.json(project);
});

// Delete project
pulse.delete('/v1/pulse/projects/:id', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const ok = await deleteProject(id, user.id);
  if (!ok) return c.json({ error: 'Project not found' }, 404);
  writeAudit({ userId: user.id, action: 'pulse.project.deleted', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', severity: 'warning' }).catch(() => {});
  return c.json({ success: true });
});

// List signals for project (aggregated counts + recent)
pulse.get('/v1/pulse/projects/:id/signals', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const byTypeFilter = c.req.query('byType'); // e.g. escalation | risk | appreciation
  const recentLimit = Math.min(parseInt(c.req.query('recent') ?? '20') || 20, 200);

  // Subtype breakdown — used for "Top risk keywords" section (signal row counts are fine here)
  const byTypeRows = byTypeFilter
    ? await query(
        `SELECT signal_type, subtype, COUNT(*) as count
         FROM pulse_signals WHERE project_id = ? AND signal_type = ?
         GROUP BY signal_type, subtype`,
        [id, byTypeFilter]
      )
    : await query(
        `SELECT signal_type, subtype, COUNT(*) as count
         FROM pulse_signals WHERE project_id = ? GROUP BY signal_type, subtype`,
        [id]
      );

  // Email-level counts — 1 email = 1 unit regardless of how many signal rows it generated.
  // These drive the top summary cards (Escalations / Risks / Appreciation).
  // Priority: escalation > risk > appreciation.
  const emailCountsRes = await query(
    `SELECT
       SUM(has_escalation) as escalation_emails,
       SUM(CASE WHEN has_escalation = 0 AND has_risk = 1 THEN 1 ELSE 0 END) as risk_emails,
       SUM(CASE WHEN has_escalation = 0 AND has_appreciation = 1 THEN 1 ELSE 0 END) as appreciation_emails
     FROM (
       SELECT
         s.email_id,
         MAX(CASE WHEN s.signal_type = 'escalation' AND s.closing_only = 0 THEN 1 ELSE 0 END) as has_escalation,
         MAX(CASE WHEN s.signal_type = 'risk'        AND s.closing_only = 0 THEN 1 ELSE 0 END) as has_risk,
         MAX(CASE WHEN s.signal_type = 'appreciation' AND s.closing_only = 0 THEN 1 ELSE 0 END) as has_appreciation
       FROM pulse_signals s
       WHERE s.project_id = ?
       GROUP BY s.email_id
     )`,
    [id]
  );
  const ecRow = emailCountsRes.rows[0] as { escalation_emails: number | null; risk_emails: number | null; appreciation_emails: number | null } | undefined;

  // Recent signals — include confidence, raw_span, velocity_delta and feedback
  const recentWhere = byTypeFilter
    ? `WHERE s.project_id = ? AND s.signal_type = ?`
    : `WHERE s.project_id = ?`;
  const recentParams = byTypeFilter ? [id, byTypeFilter] : [id];

  const recent = await query(
    `SELECT s.id, s.signal_type, s.subtype, s.confidence, s.snippet, s.raw_span,
            s.closing_only, s.feedback, s.created_at, s.email_id,
            e.subject, e.sender_name, e.sender_email, e.body_plain, e.received_at,
            e.llm_intent, e.llm_reason, e.llm_confidence,
            ps.velocity_delta, ps.score AS sentiment_score, ps.label AS sentiment_label
     FROM pulse_signals s
     JOIN pulse_emails e ON s.email_id = e.id
     LEFT JOIN pulse_sentiments ps ON ps.email_id = e.id
     ${recentWhere}
     ORDER BY s.created_at DESC LIMIT ?`,
    [...recentParams, recentLimit]
  );

  return c.json({
    byType: byTypeRows.rows,
    recent: recent.rows,
    emailCounts: {
      escalation: Number(ecRow?.escalation_emails ?? 0),
      risk: Number(ecRow?.risk_emails ?? 0),
      appreciation: Number(ecRow?.appreciation_emails ?? 0),
    },
  });
});

// GET single signal detail
// Guard: skip reserved sub-path segments so they fall through to their own handlers
const SIGNAL_RESERVED = new Set(['feedback-stats', 'bulk-feedback', 'reextract']);
pulse.get('/v1/pulse/projects/:id/signals/:signalId', async (c, next) => {
  const signalId = c.req.param('signalId');
  // Let reserved paths fall through to their dedicated route handlers below
  if (SIGNAL_RESERVED.has(signalId)) return next();
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const res = await query(
    `SELECT s.id, s.signal_type, s.subtype, s.confidence, s.snippet, s.raw_span,
            s.feedback, s.feedback_at, s.created_at,
            e.id as email_id, e.subject, e.sender_name, e.sender_email, e.received_at,
            ps.score as sentiment_score, ps.label as sentiment_label, ps.velocity_delta
     FROM pulse_signals s
     JOIN pulse_emails e ON s.email_id = e.id
     LEFT JOIN pulse_sentiments ps ON ps.email_id = e.id
     WHERE s.id = ? AND s.project_id = ?`,
    [signalId, id]
  );
  if (!res.rows.length) return c.json({ error: 'Signal not found' }, 404);
  const row = res.rows[0] as Record<string, unknown>;
  return c.json({
    id: row.id,
    signal_type: row.signal_type,
    subtype: row.subtype,
    confidence: row.confidence,
    snippet: row.snippet,
    raw_span: row.raw_span,
    feedback: row.feedback,
    feedback_at: row.feedback_at,
    created_at: row.created_at,
    email: {
      id: row.email_id,
      subject: row.subject,
      sender_name: row.sender_name,
      sender_email: row.sender_email,
      received_at: row.received_at,
    },
    sentiment: {
      score: row.sentiment_score,
      label: row.sentiment_label,
      velocity_delta: row.velocity_delta,
    },
  });
});

/**
 * POST /v1/pulse/projects/:id/signals/reextract
 * Re-run signal + sentiment extraction for all emails that have not yet been processed.
 * Useful when emails were ingested before signal workers ran, or after adding custom rules.
 */
pulse.post('/v1/pulse/projects/:id/signals/reextract', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const force = c.req.query('force') === 'true';

  if (force) {
    // Clear existing signals + sentiments so LLM runs fresh on all emails
    await query(`DELETE FROM pulse_signals WHERE project_id = ?`, [id]);
    await query(`DELETE FROM pulse_sentiments WHERE project_id = ?`, [id]);
    await query(`UPDATE pulse_emails SET llm_intent = NULL, llm_reason = NULL, llm_confidence = NULL WHERE project_id = ?`, [id]);
  }

  // Find emails that have no sentiment record yet (unprocessed)
  const unprocessedRes = await query(
    `SELECT e.id FROM pulse_emails e
     LEFT JOIN pulse_sentiments ps ON ps.email_id = e.id
     WHERE e.project_id = ? AND ps.id IS NULL
     ORDER BY e.received_at DESC`,
    [id]
  );
  const unprocessedIds = (unprocessedRes.rows as { id: string }[]).map((r) => r.id);

  if (unprocessedIds.length === 0) {
    return c.json({ processed: 0, message: 'All emails already have signals extracted.' });
  }

  let processed = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const emailId of unprocessedIds) {
    try {
      await runSignalExtraction({ emailId, userId: user.id, projectId: id });
      processed++;
    } catch (err) {
      failed++;
      errors.push(`${emailId}: ${(err as Error).message}`);
    }
    // Small delay to avoid hitting LLM API rate limits when processing many emails
    if (unprocessedIds.length > 10) {
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  // Re-run health computation after signals updated
  try {
    await addPulseHealthJob(id, user.id);
  } catch { /* non-blocking */ }

  return c.json({
    processed,
    failed,
    total: unprocessedIds.length,
    errors: errors.slice(0, 5),
    message: `Extracted signals for ${processed} of ${unprocessedIds.length} emails.`,
  });
});

/** Mask email: j***@company.com; name: J*** D*** */
function maskEmail(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return '***';
  const [local, domain] = email.split('@');
  const visible = local.length <= 2 ? local[0] ?? '*' : local[0] + '***';
  return `${visible}@${domain}`;
}
function maskName(name: string | null | undefined): string {
  if (!name || name.trim().length === 0) return '***';
  const parts = name.trim().split(/\s+/);
  return parts.map((p) => (p.length <= 2 ? p[0] + '***' : (p[0] ?? '*') + '***')).join(' ');
}

// List emails for project
pulse.get('/v1/pulse/projects/:id/emails', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const limit = Math.min(100, Math.max(1, parseInt(c.req.query('limit') || '50') || 50));
  const offset = Math.max(0, parseInt(c.req.query('offset') || '0') || 0);
  const q = (c.req.query('q') || '').trim();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const params: unknown[] = [id];
  let whereExtra = '';
  if (q) {
    whereExtra = ` AND (subject LIKE ? OR sender_email LIKE ? OR sender_name LIKE ? OR body_plain LIKE ?)`;
    const like = `%${q}%`;
    params.push(like, like, like, like);
  }

  const countResult = await query(
    `SELECT COUNT(*) as total FROM pulse_emails WHERE project_id = ?${whereExtra}`,
    params
  );
  const total = (countResult.rows[0] as { total: number }).total;

  const listParams = [...params, limit, offset];
  const result = await query(
    `SELECT id, external_id, thread_id, subject, sender_email, sender_name, received_at, ingested_at
     FROM pulse_emails WHERE project_id = ?${whereExtra} ORDER BY received_at DESC LIMIT ? OFFSET ?`,
    listParams
  );
  const mask = project.config?.mask_emails === true;
  const emails = (result.rows as Record<string, unknown>[]).map((r) => {
    if (!mask) return r;
    return {
      ...r,
      sender_email: maskEmail(r.sender_email as string),
      sender_name: maskName(r.sender_name as string),
    };
  });
  return c.json({ emails, total, limit, offset });
});

// Trigger ingestion (async via queue, or sync)
pulse.post('/v1/pulse/projects/:id/ingest', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({})) as { sync?: boolean };
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  if (body.sync) {
    try {
      writeAudit({ userId: user.id, action: 'pulse.ingest.started', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse' }).catch(() => {});
      const result = await runPulseIngest({ projectId: id, userId: user.id });
      if (result.newEmailIds?.length) {
        await addPulseSignalJobs(result.newEmailIds, user.id, id);
      }
      await addPulseHealthJob(id, user.id);
      writeAudit({ userId: user.id, action: 'pulse.ingest.completed', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', metadata: { newCount: result.newEmailIds?.length ?? 0 } }).catch(() => {});
      return c.json({ success: true, result });
    } catch (err) {
      return c.json({ error: (err as Error).message }, 500);
    }
  }

  const queued = await addPulseIngestJob({ projectId: id, userId: user.id });
  if (queued) {
    writeAudit({ userId: user.id, action: 'pulse.ingest.started', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', metadata: { queued: true } }).catch(() => {});
    return c.json({ success: true, message: 'Ingestion queued' });
  }
  // Fallback to sync if queue unavailable
  try {
    writeAudit({ userId: user.id, action: 'pulse.ingest.started', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse' }).catch(() => {});
    const result = await runPulseIngest({ projectId: id, userId: user.id });
    return c.json({ success: true, result });
  } catch (err) {
    return c.json({ error: (err as Error).message }, 500);
  }
});

// Get health (latest + history)
pulse.get('/v1/pulse/projects/:id/health', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const latest = await query(
    `SELECT score, score_numeric, factors, computed_at
     FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`,
    [id]
  );
  const history = await query(
    `SELECT score, score_numeric, computed_at
     FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 30`,
    [id]
  );
  const row = latest.rows[0] as { score?: string; score_numeric?: number; factors?: string; computed_at?: string } | undefined;
  return c.json({
    latest: row
      ? {
          score: row.score,
          scoreNumeric: row.score_numeric,
          factors: row.factors ? JSON.parse(row.factors) : {},
          computedAt: row.computed_at,
        }
      : null,
    history: history.rows,
  });
});

// Recompute health
pulse.post('/v1/pulse/projects/:id/health/recompute', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  try {
    const result = await computeHealthScore(id, user.id, project.config as any);
    await persistHealthScore(id, user.id, result);
    cacheDelete(CacheNamespace.PULSE, `health:${id}`).catch(() => {});
    cacheDelete(CacheNamespace.PULSE, `health-full:${id}`).catch(() => {});
    emit({
      type: EventTypes.PULSE_HEALTH_CHANGED,
      source_app: 'pulse',
      org_id: project.orgId ?? '',
      user_id: user.id,
      payload: { projectId: id, projectName: project.name, score: result.score, scoreNumeric: result.scoreNumeric, factors: result.factors },
    }).catch(() => {});
    return c.json({ success: true, health: result });
  } catch (err) {
    return c.json({ error: (err as Error).message }, 500);
  }
});

// Top risk keywords (aggregated from escalation + risk signals by subtype)
pulse.get('/v1/pulse/projects/:id/risk-keywords', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const limit = Math.min(20, Math.max(5, parseInt(c.req.query('limit') || '10')));
  const result = await query(
    `SELECT signal_type, subtype, COUNT(*) as count
     FROM pulse_signals
     WHERE project_id = ? AND signal_type IN ('escalation', 'risk')
     GROUP BY signal_type, subtype
     ORDER BY count DESC
     LIMIT ?`,
    [id, limit]
  );
  const keywords = (result.rows as { signal_type: string; subtype: string; count: number }[]).map((r) => ({
    type: r.signal_type,
    keyword: r.subtype.replace(/_/g, ' '),
    count: r.count,
  }));
  return c.json({ keywords });
});

// Sentiment trend (avg by date, last 30 days)
pulse.get('/v1/pulse/projects/:id/sentiment-trend', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const days = Math.min(90, Math.max(7, parseInt(c.req.query('days') || '30')));
  const result = await query(
    `SELECT date(e.received_at) as date, AVG(s.score) as avg, COUNT(*) as count
     FROM pulse_sentiments s
     JOIN pulse_emails e ON s.email_id = e.id
     WHERE s.project_id = ? AND e.received_at >= date('now', ? || ' days')
     GROUP BY date(e.received_at) ORDER BY date`,
    [id, `-${days}`]
  );
  const data = (result.rows as { date: string; avg: number; count: number }[]).map((r) => ({
    date: r.date,
    avg: Number(r.avg?.toFixed(3) ?? 0),
    count: r.count,
  }));
  return c.json({ data });
});

// List executive summaries for project
pulse.get('/v1/pulse/projects/:id/summaries', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const limit = Math.min(20, Math.max(1, parseInt(c.req.query('limit') || '10')));
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const result = await query(
    `SELECT id, period_start, period_end, summary_text, risk_themes, suggested_actions, created_at
     FROM pulse_executive_summaries WHERE project_id = ? ORDER BY period_end DESC LIMIT ?`,
    [id, limit]
  );
  const summaries = (result.rows as Record<string, unknown>[]).map((r) => ({
    ...r,
    riskThemes: typeof r.risk_themes === 'string' ? JSON.parse(r.risk_themes || '[]') : r.risk_themes,
    suggestedActions: typeof r.suggested_actions === 'string' ? JSON.parse(r.suggested_actions || '[]') : r.suggested_actions,
  }));
  return c.json({ summaries });
});

// Generate executive summary
pulse.post('/v1/pulse/projects/:id/summaries/generate', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as { periodDays?: number };
  const days = Math.min(30, Math.max(1, body.periodDays || 7));
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - days);
  const periodStart = start.toISOString().slice(0, 10);
  const periodEnd = end.toISOString().slice(0, 10);
  try {
    const context = await gatherSummaryContext(id, project.name, periodStart, periodEnd);
    const summary = await generateAndStoreSummary(id, user.id, context);
    writeAudit({ userId: user.id, action: 'pulse.summary.generated', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', metadata: { periodStart, periodEnd } }).catch(() => {});
    return c.json({ success: true, summary }, 201);
  } catch (err) {
    return c.json({ error: (err as Error).message }, 500);
  }
});

// Export project data (CSV)
pulse.get('/v1/pulse/projects/:id/export', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const format = (c.req.query('format') || 'csv').toLowerCase();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const [emails, signals] = await Promise.all([
    query(
      'SELECT external_id, subject, sender_name, sender_email, received_at FROM pulse_emails WHERE project_id = ? ORDER BY received_at DESC',
      [id]
    ),
    query(
      `SELECT s.signal_type, s.subtype, s.snippet, s.created_at, e.subject
       FROM pulse_signals s JOIN pulse_emails e ON s.email_id = e.id WHERE s.project_id = ? ORDER BY s.created_at DESC`,
      [id]
    ),
  ]);
  if (format === 'csv') {
    const rows: string[] = ['type,external_id,subject,sender,received_at,signal_type,subtype,snippet'];
    const emailMap = new Map((emails.rows as { external_id: string; subject?: string; sender_name?: string; sender_email?: string; received_at: string }[])
      .map((e) => [e.external_id, { subject: e.subject, sender: e.sender_name || e.sender_email, received: e.received_at }]));
    for (const s of signals.rows as { signal_type: string; subtype?: string; snippet?: string; created_at?: string; subject?: string }[]) {
      const subj = (s.snippet || '').replace(/"/g, '""');
      rows.push(`signal,,"${(s.subject || '').replace(/"/g, '""')}",,"${s.signal_type}","${s.subtype || ''}","${subj}"`);
    }
    for (const e of emails.rows as { external_id: string; subject?: string; sender_name?: string; sender_email?: string; received_at: string }[]) {
      rows.push(`email,"${e.external_id}","${(e.subject || '').replace(/"/g, '""')}","${(e.sender_name || e.sender_email || '').replace(/"/g, '""')}","${e.received_at}",,""`);
    }
    writeAudit({ userId: user.id, action: 'pulse.export.requested', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', metadata: { format: 'csv' } }).catch(() => {});
    return new Response(rows.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="pulse-${project.name.replace(/[^a-zA-Z0-9]/g, '-')}.csv"` },
    });
  }
  if (format === 'json') {
    const [emailsFull, healthHistory, summariesRows] = await Promise.all([
      query(
        'SELECT id, external_id, thread_id, subject, body_plain, body_html, sender_email, sender_name, to_recipients, received_at, ingested_at, metadata FROM pulse_emails WHERE project_id = ? ORDER BY received_at DESC',
        [id]
      ),
      query('SELECT score, score_numeric, factors, computed_at FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 100', [id]),
      query(
        'SELECT id, period_start, period_end, summary_text, risk_themes, suggested_actions, created_at FROM pulse_executive_summaries WHERE project_id = ? ORDER BY period_end DESC LIMIT 50',
        [id]
      ),
    ]);
    const payload = {
      project: { id: project.id, name: project.name, exportedAt: new Date().toISOString() },
      emails: emailsFull.rows,
      signals: signals.rows,
      sentiments: (await query('SELECT * FROM pulse_sentiments WHERE project_id = ?', [id])).rows,
      healthHistory: healthHistory.rows,
      summaries: summariesRows.rows,
    };
    writeAudit({ userId: user.id, action: 'pulse.export.requested', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', metadata: { format: 'json' } }).catch(() => {});
    return c.json(payload, 200, {
      'Content-Disposition': `attachment; filename="pulse-${project.name.replace(/[^a-zA-Z0-9]/g, '-')}-export.json"`,
    });
  }
  if (format === 'pdf') {
    const [healthRow, summaryRow, sigCountRows, emailCountRow] = await Promise.all([
      query(
        'SELECT score, score_numeric, factors, computed_at FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1',
        [id]
      ),
      query(
        'SELECT period_start, period_end, summary_text, risk_themes, suggested_actions, created_at FROM pulse_executive_summaries WHERE project_id = ? ORDER BY period_end DESC LIMIT 1',
        [id]
      ),
      query(
        'SELECT signal_type, COUNT(*) as cnt FROM pulse_signals WHERE project_id = ? GROUP BY signal_type',
        [id]
      ),
      query('SELECT COUNT(*) as n FROM pulse_emails WHERE project_id = ?', [id]),
    ]);
    const health = healthRow.rows[0] as { score?: string; score_numeric?: number; factors?: string; computed_at?: string } | undefined;
    const summary = summaryRow.rows[0] as { period_start?: string; period_end?: string; summary_text?: string; risk_themes?: string; suggested_actions?: string; created_at?: string } | undefined;
    const signalCounts = (sigCountRows.rows as { signal_type: string; cnt: number }[]).reduce(
      (a, r) => ({ ...a, [r.signal_type]: r.cnt }),
      {} as Record<string, number>
    );
    const emailCount = (emailCountRow.rows[0] as { n: number })?.n ?? 0;
    const pdfData = {
      projectName: project.name,
      exportedAt: new Date().toISOString(),
      health: health
        ? {
            score: health.score ?? 'unknown',
            scoreNumeric: health.score_numeric ?? 0,
            factors: health.factors ? (JSON.parse(health.factors) as Record<string, number>) : undefined,
            computedAt: health.computed_at,
          }
        : null,
      summary: summary
        ? {
            periodStart: summary.period_start ?? '',
            periodEnd: summary.period_end ?? '',
            summaryText: summary.summary_text ?? '',
            riskThemes: (typeof summary.risk_themes === 'string' ? JSON.parse(summary.risk_themes || '[]') : summary.risk_themes) ?? [],
            suggestedActions: (typeof summary.suggested_actions === 'string' ? JSON.parse(summary.suggested_actions || '[]') : summary.suggested_actions) ?? [],
            createdAt: summary.created_at,
          }
        : null,
      signalCounts,
      emailCount,
    };
    const buf = await buildPdfBuffer(pdfData);
    writeAudit({ userId: user.id, action: 'pulse.export.requested', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', metadata: { format: 'pdf' } }).catch(() => {});
    return new Response(buf, {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="pulse-${project.name.replace(/[^a-zA-Z0-9]/g, '-')}.pdf"`,
      },
    });
  }
  return c.json({ emails: emails.rows, signals: signals.rows });
});

// GDPR: Right to erasure — delete all project data (emails, signals, sentiments); keep project record
/** Reset only email data (keeps custom rules, dashboards, SLA rules) — used for "Re-ingest with new filters" */
pulse.post('/v1/pulse/projects/:id/reset-emails', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query('DELETE FROM pulse_sentiments WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_signals WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_emails WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_health_scores WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_executive_summaries WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_email_ingest_log WHERE project_id = ?', [id]).catch(() => {});
  await query(
    `UPDATE pulse_projects SET last_ingested_at = NULL, updated_at = ? WHERE id = ?`,
    [new Date().toISOString(), id]
  ).catch(() => {});
  cacheDelete(CacheNamespace.PULSE, `health:${id}`).catch(() => {});
  cacheDelete(CacheNamespace.PULSE, `health-full:${id}`).catch(() => {});
  writeAudit({ userId: user.id, action: 'pulse.emails.reset', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', severity: 'warning' }).catch(() => {});
  return c.json({ success: true, message: 'Email data cleared. You can now re-ingest with new filters.' });
});

pulse.delete('/v1/pulse/projects/:id/data', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query('DELETE FROM pulse_sentiments WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_signals WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_emails WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_health_scores WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_executive_summaries WHERE project_id = ?', [id]);
  await query('DELETE FROM pulse_action_items WHERE project_id = ?', [id]).catch(() => {});
  await query('DELETE FROM pulse_custom_rules WHERE project_id = ?', [id]).catch(() => {});
  await query('DELETE FROM pulse_sla_rules WHERE project_id = ?', [id]).catch(() => {});
  await query('DELETE FROM pulse_email_ingest_log WHERE project_id = ?', [id]).catch(() => {});
  await query(
    `DELETE FROM pulse_dashboard_components WHERE dashboard_id IN (SELECT id FROM pulse_dashboards WHERE project_id = ?)`,
    [id]
  ).catch(() => {});
  await query('DELETE FROM pulse_dashboards WHERE project_id = ?', [id]).catch(() => {});
  // Reset ingest pointer so re-ingestion is possible after erasure
  await query(
    `UPDATE pulse_projects SET last_ingested_at = NULL, updated_at = ? WHERE id = ?`,
    [new Date().toISOString(), id]
  ).catch(() => {});
  cacheDelete(CacheNamespace.PULSE, `health:${id}`).catch(() => {});
  cacheDelete(CacheNamespace.PULSE, `health-full:${id}`).catch(() => {});
  writeAudit({ userId: user.id, action: 'pulse.data.erased', resourceType: 'pulse_project', resourceId: id, sourceApp: 'pulse', severity: 'warning' }).catch(() => {});
  return c.json({ success: true, message: 'Project data erased' });
});

// Retention: purge emails older than retention_days
pulse.post('/v1/pulse/projects/:id/retention/purge', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = (await c.req.json().catch(() => ({}))) as { retentionDays?: number };
  const result = await purgeProjectRetention(id, body.retentionDays);
  if (!result) return c.json({ error: 'Project not found' }, 404);
  return c.json({ success: true, result });
});

// Ingest log — last N ingest runs for a project
pulse.get('/v1/pulse/projects/:id/ingest-log', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query('limit') || '20')));
  const result = await query(
    `SELECT id, status, new_count, skipped_count, error_message, started_at, completed_at
     FROM pulse_email_ingest_log
     WHERE project_id = ?
     ORDER BY started_at DESC
     LIMIT ?`,
    [id, limit]
  );
  return c.json({ log: result.rows });
});

// ─── Pulse Dashboard Builder ──────────────────────────────────────────────────

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';

// List dashboards for a project
pulse.get('/v1/pulse/projects/:id/dashboards', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const result = await query(
    `SELECT id, name, status, created_at, updated_at FROM pulse_dashboards WHERE project_id = ? AND user_id = ? ORDER BY updated_at DESC`,
    [id, user.id]
  );
  return c.json({ dashboards: result.rows });
});

// Create dashboard
pulse.post('/v1/pulse/projects/:id/dashboards', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as { name?: string };
  const name = String(body.name || 'Untitled Dashboard').trim();
  const result = await query(
    `INSERT INTO pulse_dashboards (project_id, user_id, name) VALUES (?, ?, ?) RETURNING *`,
    [id, user.id, name]
  );
  return c.json({ dashboard: result.rows[0] }, 201);
});

// Get dashboard with components
pulse.get('/v1/pulse/projects/:id/dashboards/:dashId', async (c) => {
  const user = c.get('user');
  const { id, dashId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const dashResult = await query(
    `SELECT * FROM pulse_dashboards WHERE id = ? AND project_id = ? AND user_id = ?`,
    [dashId, id, user.id]
  );
  if (!dashResult.rows.length) return c.json({ error: 'Dashboard not found' }, 404);
  const compResult = await query(
    `SELECT * FROM pulse_dashboard_components WHERE dashboard_id = ? ORDER BY y, x`,
    [dashId]
  );
  const components = (compResult.rows as Record<string, unknown>[]).map((r) => ({
    ...r,
    config: typeof r.config === 'string' ? JSON.parse(r.config || '{}') : r.config,
    lastResult: r.last_result ? JSON.parse(r.last_result as string) : null,
  }));
  return c.json({ dashboard: dashResult.rows[0], components });
});

// Update dashboard name/status
pulse.patch('/v1/pulse/projects/:id/dashboards/:dashId', async (c) => {
  const user = c.get('user');
  const { id, dashId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as { name?: string; status?: string };
  const updates: string[] = ["updated_at = datetime('now')"];
  const params: unknown[] = [];
  if (body.name) { updates.unshift('name = ?'); params.push(body.name.trim()); }
  if (body.status) { updates.unshift('status = ?'); params.push(body.status); }
  params.push(dashId, id, user.id);
  await query(`UPDATE pulse_dashboards SET ${updates.join(', ')} WHERE id = ? AND project_id = ? AND user_id = ?`, params);
  return c.json({ success: true });
});

// Delete dashboard
pulse.delete('/v1/pulse/projects/:id/dashboards/:dashId', async (c) => {
  const user = c.get('user');
  const { id, dashId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query(`DELETE FROM pulse_dashboard_components WHERE dashboard_id = ?`, [dashId]);
  await query(`DELETE FROM pulse_dashboards WHERE id = ? AND project_id = ? AND user_id = ?`, [dashId, id, user.id]);
  return c.json({ success: true });
});

// Add component to dashboard
pulse.post('/v1/pulse/projects/:id/dashboards/:dashId/components', async (c) => {
  const user = c.get('user');
  const { id, dashId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as {
    type?: string; x?: number; y?: number; w?: number; h?: number;
    title?: string; prompt?: string; config?: Record<string, unknown>;
  };
  const result = await query(
    `INSERT INTO pulse_dashboard_components (dashboard_id, project_id, type, x, y, w, h, title, prompt, config)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    [dashId, id, body.type || 'kpi', body.x ?? 0, body.y ?? 0, body.w ?? 4, body.h ?? 3,
     body.title || null, body.prompt || null, JSON.stringify(body.config || {})]
  );
  await query(`UPDATE pulse_dashboards SET updated_at = datetime('now') WHERE id = ?`, [dashId]);
  return c.json({ component: result.rows[0] }, 201);
});

// Update component (prompt, position, title, config)
pulse.patch('/v1/pulse/projects/:id/dashboards/:dashId/components/:compId', async (c) => {
  const user = c.get('user');
  const { id, dashId, compId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const allowed: Record<string, unknown> = {};
  if (body.title !== undefined) allowed.title = body.title;
  if (body.prompt !== undefined) allowed.prompt = body.prompt;
  if (body.x !== undefined) allowed.x = body.x;
  if (body.y !== undefined) allowed.y = body.y;
  if (body.w !== undefined) allowed.w = body.w;
  if (body.h !== undefined) allowed.h = body.h;
  if (body.config !== undefined) allowed.config = JSON.stringify(body.config);
  if (!Object.keys(allowed).length) return c.json({ error: 'Nothing to update' }, 400);
  const setClauses = Object.keys(allowed).map((k) => `${k} = ?`).join(', ');
  await query(
    `UPDATE pulse_dashboard_components SET ${setClauses} WHERE id = ? AND dashboard_id = ?`,
    [...Object.values(allowed), compId, dashId]
  );
  await query(`UPDATE pulse_dashboards SET updated_at = datetime('now') WHERE id = ?`, [dashId]);
  return c.json({ success: true });
});

// Delete component
pulse.delete('/v1/pulse/projects/:id/dashboards/:dashId/components/:compId', async (c) => {
  const user = c.get('user');
  const { id, dashId, compId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query(`DELETE FROM pulse_dashboard_components WHERE id = ? AND dashboard_id = ?`, [compId, dashId]);
  return c.json({ success: true });
});

/** Gather project context for AI component rendering */
async function gatherComponentContext(projectId: string) {
  const [signalCounts, health, sentimentRow, emailCount, snippets] = await Promise.all([
    query(`SELECT signal_type, COUNT(*) as count FROM pulse_signals WHERE project_id = ? GROUP BY signal_type`, [projectId]),
    query(`SELECT score, score_numeric, factors FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`, [projectId]),
    query(`SELECT AVG(score) as avg FROM pulse_sentiments WHERE project_id = ?`, [projectId]),
    query(`SELECT COUNT(*) as n FROM pulse_emails WHERE project_id = ?`, [projectId]),
    query(`SELECT snippet FROM pulse_signals WHERE project_id = ? AND signal_type = 'escalation' ORDER BY created_at DESC LIMIT 5`, [projectId]),
  ]);
  const signals = (signalCounts.rows as { signal_type: string; count: number }[]).reduce(
    (a, r) => ({ ...a, [r.signal_type]: r.count }), {} as Record<string, number>
  );
  const healthRow = health.rows[0] as { score?: string; score_numeric?: number; factors?: string } | undefined;
  const healthFactors = healthRow?.factors ? JSON.parse(healthRow.factors) : undefined;
  return {
    signal_counts: signals,
    health_score: healthRow?.score ?? null,
    health_score_numeric: healthRow?.score_numeric ?? null,
    health_factors: healthFactors ?? null,
    avg_sentiment: (sentimentRow.rows[0] as { avg: number | null })?.avg ?? null,
    email_count: (emailCount.rows[0] as { n: number })?.n ?? 0,
    escalation_snippets: (snippets.rows as { snippet: string }[]).map((r) => r.snippet).filter(Boolean),
  };
}

// Component schema instructions (type → LLM format instruction + max tokens)
const COMPONENT_SCHEMAS: Record<string, { instruction: string; maxTokens: number }> = {
  kpi:   { instruction: 'Return JSON only: {"value": <number or short string>, "label": <short label>, "unit": <optional unit string or null>, "trend": <"up"|"down"|"neutral">}', maxTokens: 300 },
  text:  { instruction: 'Return JSON only: {"content": <2-4 paragraphs of analysis text as a single string>}', maxTokens: 1000 },
  table: { instruction: 'Return JSON only: {"columns": [<column header strings>], "rows": [[<cell values>], ...]}. Max 20 rows.', maxTokens: 1200 },
  chart: { instruction: 'Return JSON only: {"chart_type": <"bar"|"horizontal_bar"|"line"|"area"|"pie"|"donut"|"radar">, "labels": [<x-axis/category strings>], "datasets": [{"label": <series name>, "data": [<numbers matching labels length>]}]}. For pie/donut use a single dataset. Match chart_type to what was requested.', maxTokens: 800 },
};

function buildComponentContextText(ctx: Record<string, unknown>, projectName: string): string {
  const parts: string[] = [`Project: ${projectName}`];
  parts.push(`Total emails ingested: ${ctx.email_count ?? 0}`);
  if (ctx.signal_counts) parts.push(`Signal counts: ${JSON.stringify(ctx.signal_counts)}`);
  if (ctx.health_score) {
    const numeric = ctx.health_score_numeric != null ? ` (score: ${(ctx.health_score_numeric as number).toFixed(0)}/100)` : '';
    parts.push(`Current health: ${ctx.health_score}${numeric}`);
  }
  if (ctx.health_factors) parts.push(`Health factors: ${JSON.stringify(ctx.health_factors)}`);
  if (ctx.avg_sentiment != null) {
    const s = ctx.avg_sentiment as number;
    const label = s > 0.1 ? 'positive' : s < -0.1 ? 'negative' : 'neutral';
    parts.push(`Average sentiment: ${s.toFixed(2)} (${label})`);
  }
  if (Array.isArray(ctx.escalation_snippets) && (ctx.escalation_snippets as string[]).length) {
    parts.push('Recent escalation signals:\n' + (ctx.escalation_snippets as string[]).slice(0, 5).map((s) => `- ${s.slice(0, 150)}`).join('\n'));
  }
  return parts.join('\n');
}

async function runComponentWithLLM(
  userId: string,
  projectName: string,
  compType: string,
  prompt: string,
  ctx: Record<string, unknown>
): Promise<{ type: string; data: Record<string, unknown> }> {
  const llmConfig = await getDefaultLLMConfig(userId).catch(() => null);
  if (!llmConfig) throw new Error('No LLM configured. Go to LLM Connector and add an API key.');

  const schema = COMPONENT_SCHEMAS[compType] ?? COMPONENT_SCHEMAS.text;
  const contextText = buildComponentContextText(ctx, projectName);
  const systemPrompt = `You are an AI analyst for Gruveon Pulse email intelligence. You have access to project signal data. Answer the user's prompt using this data. ${schema.instruction}. Do not include markdown fences. Output ONLY valid JSON.`;
  const userPrompt = `Project data:\n${contextText}\n\nUser request: ${prompt}`;

  const isReasoning = /^(o1|o3)(-|$)/.test(llmConfig.model ?? '');
  const bodyPayload: Record<string, unknown> = {
    model: llmConfig.model,
    ...(isReasoning ? { max_completion_tokens: schema.maxTokens } : { max_tokens: schema.maxTokens, temperature: 0.2 }),
  };
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let apiUrl: string;

  if (llmConfig.provider === 'anthropic') {
    apiUrl = 'https://api.anthropic.com/v1/messages';
    headers['x-api-key'] = llmConfig.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    bodyPayload['system'] = systemPrompt;
    bodyPayload['messages'] = [{ role: 'user', content: userPrompt }];
    bodyPayload['max_tokens'] = schema.maxTokens;
    delete bodyPayload['max_completion_tokens'];
  } else {
    apiUrl = 'https://api.openai.com/v1/chat/completions';
    headers['Authorization'] = `Bearer ${llmConfig.apiKey}`;
    bodyPayload['messages'] = [{ role: 'system', content: systemPrompt }, { role: 'user', content: userPrompt }];
  }

  // Retry on 429
  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(apiUrl, { method: 'POST', headers, body: JSON.stringify(bodyPayload) });
    if (res.status !== 429) break;
    await new Promise((r) => setTimeout(r, 1000 * Math.pow(2, attempt)));
  }
  if (!res || !res.ok) {
    const errText = await res?.text().catch(() => '');
    throw new Error(`LLM error ${res?.status}: ${errText.slice(0, 200)}`);
  }

  const llmData = await res.json() as Record<string, unknown>;
  let content = '';
  if (llmConfig.provider === 'anthropic') {
    content = ((llmData.content as { type: string; text: string }[])?.[0]?.text) ?? '';
  } else {
    content = ((llmData.choices as { message: { content: string } }[])?.[0]?.message?.content) ?? '';
  }

  // Strip markdown fences
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  const jsonStr = jsonMatch ? jsonMatch[0] : content.trim();
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonStr);
  } catch {
    parsed = { content: content.slice(0, 2000) };
  }

  return { type: compType, data: parsed };
}

// Run a single component (AI query → store result)
pulse.post('/v1/pulse/projects/:id/dashboards/:dashId/components/:compId/run', async (c) => {
  const user = c.get('user');
  const { id, dashId, compId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const compResult = await query(
    `SELECT * FROM pulse_dashboard_components WHERE id = ? AND dashboard_id = ?`,
    [compId, dashId]
  );
  if (!compResult.rows.length) return c.json({ error: 'Component not found' }, 404);
  const comp = compResult.rows[0] as { type: string; prompt: string | null; config: string };
  if (!comp.prompt?.trim()) return c.json({ error: 'Component has no prompt' }, 400);

  const ctx = await gatherComponentContext(id);
  try {
    const result = await runComponentWithLLM(user.id, project.name, comp.type, comp.prompt, ctx);
    await query(
      `UPDATE pulse_dashboard_components SET last_result = ?, last_run_at = datetime('now') WHERE id = ?`,
      [JSON.stringify(result), compId]
    );
    return c.json({ result });
  } catch (e) {
    return c.json({ error: (e as Error).message }, 500);
  }
});

// Run all components in a dashboard
pulse.post('/v1/pulse/projects/:id/dashboards/:dashId/run-all', async (c) => {
  const user = c.get('user');
  const { id, dashId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const comps = await query(
    `SELECT * FROM pulse_dashboard_components WHERE dashboard_id = ? AND prompt IS NOT NULL AND prompt != ''`,
    [dashId]
  );
  if (!comps.rows.length) return c.json({ results: [] });
  const ctx = await gatherComponentContext(id);
  const results = await Promise.allSettled(
    (comps.rows as { id: string; type: string; prompt: string }[]).map(async (comp) => {
      const result = await runComponentWithLLM(user.id, project.name, comp.type, comp.prompt, ctx);
      await query(
        `UPDATE pulse_dashboard_components SET last_result = ?, last_run_at = datetime('now') WHERE id = ?`,
        [JSON.stringify(result), comp.id]
      );
      return { id: comp.id, result };
    })
  );
  const succeeded = results.filter((r) => r.status === 'fulfilled').length;
  return c.json({ ran: succeeded, total: comps.rows.length });
});

// ─── Email Thread Drill-Down ──────────────────────────────────────────────────

// Get a single email with full body + associated signals/sentiment
pulse.get('/v1/pulse/projects/:id/emails/:emailId', async (c) => {
  const user = c.get('user');
  const { id, emailId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const emailRes = await query(
    `SELECT id, external_id, thread_id, subject, body_plain, body_html, sender_email, sender_name,
            to_recipients, received_at, ingested_at, metadata
     FROM pulse_emails WHERE id = ? AND project_id = ?`,
    [emailId, id]
  );
  let email = emailRes.rows[0] as Record<string, unknown> | undefined;
  if (!email) return c.json({ error: 'Email not found' }, 404);

  // Mask body when project has mask_emails enabled
  if (project.config?.mask_emails === true) {
    email = {
      ...email,
      body_plain: email.body_plain ? '[body masked]' : null,
      body_html: null,
      sender_email: email.sender_email ? (email.sender_email as string).replace(/^(.{2})[^@]+(@.+)$/, '$1***$2') : email.sender_email,
    };
  }

  const [signalsRes, sentimentRes, threadRes] = await Promise.all([
    query(
      `SELECT id, signal_type, subtype, confidence, snippet, raw_span, created_at
       FROM pulse_signals WHERE email_id = ? ORDER BY signal_type`,
      [emailId]
    ),
    query(
      `SELECT score, label, velocity_delta FROM pulse_sentiments WHERE email_id = ? LIMIT 1`,
      [emailId]
    ),
    email.thread_id
      ? query(
          `SELECT id, subject, sender_email, sender_name, received_at FROM pulse_emails
           WHERE thread_id = ? AND project_id = ? ORDER BY received_at ASC`,
          [email.thread_id, id]
        )
      : Promise.resolve({ rows: [] }),
  ]);

  return c.json({
    email,
    signals: signalsRes.rows,
    sentiment: sentimentRes.rows[0] ?? null,
    thread: threadRes.rows,
  });
});

// ─── Custom Signal Rules ──────────────────────────────────────────────────────

// List custom rules for a project
pulse.get('/v1/pulse/projects/:id/rules', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const result = await query(
    `SELECT id, name, signal_type, keywords, regex, confidence, active, created_at, updated_at
     FROM pulse_custom_rules WHERE project_id = ? ORDER BY created_at DESC`,
    [id]
  );
  const rules = (result.rows as Record<string, unknown>[]).map((r) => ({
    ...r,
    keywords: (() => { try { return JSON.parse(r.keywords as string || '[]'); } catch { return []; } })(),
    active: Boolean(r.active),
  }));
  return c.json({ rules });
});

// Create custom rule
pulse.post('/v1/pulse/projects/:id/rules', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as {
    name?: string; signal_type?: string; keywords?: string[]; regex?: string; confidence?: number;
  };
  if (!body.name?.trim()) return c.json({ error: 'Rule name is required' }, 400);
  if (body.regex) {
    if (body.regex.length > 300) return c.json({ error: 'Regex pattern too long (max 300 chars)' }, 400);
    // Block catastrophic backtracking patterns (nested quantifiers, e.g. (a+)+, (.*)*)
    if (/(\(.*[+*{].*\)|[+*}])\s*[+*{]/.test(body.regex)) return c.json({ error: 'Regex pattern too complex (potential ReDoS)' }, 400);
    try { new RegExp(body.regex); } catch {
      return c.json({ error: 'Invalid regex pattern' }, 400);
    }
  }
  const keywords = Array.isArray(body.keywords) ? body.keywords.filter(Boolean) : [];
  const result = await query(
    `INSERT INTO pulse_custom_rules (project_id, user_id, name, signal_type, keywords, regex, confidence)
     VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
    [id, user.id, body.name.trim(), body.signal_type || 'escalation', JSON.stringify(keywords), body.regex || null, body.confidence ?? 0.8]
  );
  const row = result.rows[0] as Record<string, unknown>;
  return c.json({ rule: { ...row, keywords, active: true } }, 201);
});

// Update custom rule (name, keywords, regex, confidence, active)
pulse.patch('/v1/pulse/projects/:id/rules/:ruleId', async (c) => {
  const user = c.get('user');
  const { id, ruleId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const parts: string[] = ["updated_at = datetime('now')"];
  const params: unknown[] = [];
  if (body.name !== undefined) { parts.push('name = ?'); params.push(String(body.name).trim()); }
  if (body.signal_type !== undefined) { parts.push('signal_type = ?'); params.push(body.signal_type); }
  if (Array.isArray(body.keywords)) { parts.push('keywords = ?'); params.push(JSON.stringify(body.keywords.filter(Boolean))); }
  if (body.regex !== undefined) {
    if (body.regex) {
      if ((body.regex as string).length > 300) return c.json({ error: 'Regex pattern too long (max 300 chars)' }, 400);
      if (/(\(.*[+*{].*\)|[+*}])\s*[+*{]/.test(body.regex as string)) return c.json({ error: 'Regex pattern too complex (potential ReDoS)' }, 400);
      try { new RegExp(body.regex as string); } catch { return c.json({ error: 'Invalid regex pattern' }, 400); }
    }
    parts.push('regex = ?'); params.push(body.regex || null);
  }
  if (body.confidence !== undefined) { parts.push('confidence = ?'); params.push(Number(body.confidence)); }
  if (body.active !== undefined) { parts.push('active = ?'); params.push(body.active ? 1 : 0); }
  params.push(ruleId, id);
  await query(`UPDATE pulse_custom_rules SET ${parts.join(', ')} WHERE id = ? AND project_id = ?`, params);
  const updated = await query(
    `SELECT id, name, signal_type, keywords, regex, confidence, active, created_at, updated_at FROM pulse_custom_rules WHERE id = ?`,
    [ruleId]
  );
  const row = updated.rows[0] as Record<string, unknown> | undefined;
  if (!row) return c.json({ error: 'Rule not found' }, 404);
  return c.json({ rule: { ...row, keywords: (() => { try { return JSON.parse(row.keywords as string || '[]'); } catch { return []; } })(), active: Boolean(row.active) } });
});

// Delete custom rule
pulse.delete('/v1/pulse/projects/:id/rules/:ruleId', async (c) => {
  const user = c.get('user');
  const { id, ruleId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query(`DELETE FROM pulse_custom_rules WHERE id = ? AND project_id = ?`, [ruleId, id]);
  return c.json({ success: true });
});

// ── Multi-account command center ──────────────────────────────────────────────
pulse.get('/v1/pulse/command-center', async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  const projects = await listProjects(user.id, orgId || undefined);
  if (projects.length === 0) {
    return c.json({ summary: { red: 0, amber: 0, green: 0, total: 0 }, accounts: [] });
  }
  const ids = projects.map((p) => p.id);
  const placeholders = ids.map(() => '?').join(',');

  const [healthRows, signalRows, openActionRows, healthHistoryRows] = await Promise.all([
    query(
      `SELECT project_id, score, score_numeric, computed_at
       FROM pulse_health_scores
       WHERE project_id IN (${placeholders})
       ORDER BY computed_at DESC`,
      ids
    ),
    query(
      `SELECT project_id, signal_type, COUNT(*) as count
       FROM pulse_signals
       WHERE project_id IN (${placeholders})
       GROUP BY project_id, signal_type`,
      ids
    ),
    // open action items — only if table exists
    query(
      `SELECT project_id, COUNT(*) as count
       FROM pulse_action_items
       WHERE project_id IN (${placeholders}) AND status IN ('open','in_progress')
       GROUP BY project_id`,
      ids
    ).catch(() => ({ rows: [] })),
    // last 2 health scores per project for trend
    query(
      `SELECT project_id, score_numeric, computed_at
       FROM pulse_health_scores
       WHERE project_id IN (${placeholders})
       ORDER BY computed_at DESC`,
      ids
    ),
  ]);

  // Build health map (latest per project)
  const healthMap: Record<string, { score: string; scoreNumeric: number; computedAt: string }> = {};
  for (const r of healthRows.rows as { project_id: string; score: string; score_numeric: number; computed_at: string }[]) {
    if (!healthMap[r.project_id]) {
      healthMap[r.project_id] = { score: r.score, scoreNumeric: r.score_numeric, computedAt: r.computed_at };
    }
  }

  // Build signal counts map
  const sigMap: Record<string, Record<string, number>> = {};
  for (const r of signalRows.rows as { project_id: string; signal_type: string; count: number }[]) {
    if (!sigMap[r.project_id]) sigMap[r.project_id] = {};
    sigMap[r.project_id][r.signal_type] = r.count;
  }

  // Build open action items map
  const actionMap: Record<string, number> = {};
  for (const r of openActionRows.rows as { project_id: string; count: number }[]) {
    actionMap[r.project_id] = r.count;
  }

  // Build trend map (compare last 2 scores)
  const trendScores: Record<string, number[]> = {};
  for (const r of healthHistoryRows.rows as { project_id: string; score_numeric: number }[]) {
    if (!trendScores[r.project_id]) trendScores[r.project_id] = [];
    if (trendScores[r.project_id].length < 2) trendScores[r.project_id].push(r.score_numeric);
  }
  const trendMap: Record<string, 'improving' | 'worsening' | 'stable'> = {};
  for (const [pid, scores] of Object.entries(trendScores)) {
    if (scores.length < 2) { trendMap[pid] = 'stable'; continue; }
    const delta = scores[0] - scores[1]; // latest - previous
    trendMap[pid] = delta > 0.05 ? 'improving' : delta < -0.05 ? 'worsening' : 'stable';
  }

  const HEALTH_ORDER: Record<string, number> = { red: 0, amber: 1, green: 2 };
  const PRIORITY_ORDER: Record<string, number> = { tier1: 0, tier2: 1, tier3: 2 };

  const accounts = projects
    .map((p) => {
      const h = healthMap[p.id];
      const sigs = sigMap[p.id] ?? {};
      const cfg = p.config ?? {};
      return {
        id: p.id,
        name: p.name,
        clientName: cfg.client_name ?? null,
        priority: cfg.priority ?? 'tier2',
        connectorId: p.connectorId,
        status: p.status,
        lastIngestedAt: p.lastIngestedAt ?? null,
        health: h ? { score: h.score, scoreNumeric: h.scoreNumeric, computedAt: h.computedAt } : null,
        signals: {
          escalation: sigs.escalation ?? 0,
          risk: sigs.risk ?? 0,
          appreciation: sigs.appreciation ?? 0,
        },
        openActions: actionMap[p.id] ?? 0,
        trend: trendMap[p.id] ?? 'stable',
      };
    })
    .sort((a, b) => {
      const ha = HEALTH_ORDER[a.health?.score ?? 'green'] ?? 2;
      const hb = HEALTH_ORDER[b.health?.score ?? 'green'] ?? 2;
      if (ha !== hb) return ha - hb;
      const pa = PRIORITY_ORDER[a.priority] ?? 1;
      const pb = PRIORITY_ORDER[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
      return (b.signals.escalation) - (a.signals.escalation);
    });

  const summary = {
    red: accounts.filter((a) => a.health?.score === 'red').length,
    amber: accounts.filter((a) => a.health?.score === 'amber').length,
    green: accounts.filter((a) => a.health?.score === 'green').length,
    noData: accounts.filter((a) => !a.health).length,
    total: accounts.length,
  };

  return c.json({ summary, accounts });
});

// ── Signal trend by type (escalation / risk / appreciation over time) ─────────
pulse.get('/v1/pulse/projects/:id/signal-trend', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const days = Math.min(90, Math.max(7, parseInt(c.req.query('days') || '30')));
  const since = new Date(Date.now() - days * 86400000).toISOString();

  // Count distinct EMAILS per signal type per day — not signal rows.
  // An email with 4 escalation keywords = 1 escalation email on that day.
  // Priority: escalation > risk > appreciation (mixed email counted only as its worst type).
  const rows = await query(
    `SELECT date, signal_type, COUNT(*) as count FROM (
       SELECT
         DATE(e.received_at) as date,
         CASE
           WHEN MAX(CASE WHEN s.signal_type = 'escalation' AND s.closing_only = 0 THEN 1 ELSE 0 END) = 1 THEN 'escalation'
           WHEN MAX(CASE WHEN s.signal_type = 'risk'        AND s.closing_only = 0 THEN 1 ELSE 0 END) = 1 THEN 'risk'
           WHEN MAX(CASE WHEN s.signal_type = 'appreciation' AND s.closing_only = 0 THEN 1 ELSE 0 END) = 1 THEN 'appreciation'
           ELSE NULL
         END as signal_type
       FROM pulse_signals s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND e.received_at >= ?
       GROUP BY s.email_id
     )
     WHERE signal_type IS NOT NULL
     GROUP BY date, signal_type
     ORDER BY date ASC`,
    [id, since]
  );

  // Build date-keyed map
  const dateMap: Record<string, Record<string, number>> = {};
  for (const r of rows.rows as { date: string; signal_type: string; count: number }[]) {
    if (!dateMap[r.date]) dateMap[r.date] = {};
    dateMap[r.date][r.signal_type] = r.count;
  }

  const data = Object.entries(dateMap).map(([date, types]) => ({
    date,
    escalation: types.escalation ?? 0,
    risk: types.risk ?? 0,
    appreciation: types.appreciation ?? 0,
  }));

  const totals = data.reduce(
    (acc, d) => ({
      escalation: acc.escalation + d.escalation,
      risk: acc.risk + d.risk,
      appreciation: acc.appreciation + d.appreciation,
    }),
    { escalation: 0, risk: 0, appreciation: 0 }
  );

  return c.json({ data, totals, days });
});

// ── Contact-level view (group emails by sender, aggregate signals) ────────────
pulse.get('/v1/pulse/projects/:id/contacts', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const limit = Math.min(200, Math.max(1, parseInt(c.req.query('limit') || '100') || 100));
  const offset = Math.max(0, parseInt(c.req.query('offset') || '0') || 0);
  const q = (c.req.query('q') || '').trim();

  const baseWhere = q
    ? `WHERE e.project_id = ? AND e.sender_email IS NOT NULL AND (e.sender_email LIKE ? OR e.sender_name LIKE ?)`
    : `WHERE e.project_id = ? AND e.sender_email IS NOT NULL`;
  const baseParams: unknown[] = q ? [id, `%${q}%`, `%${q}%`] : [id];

  const [countRes, rows] = await Promise.all([
    query(
      `SELECT COUNT(DISTINCT e.sender_email) as total FROM pulse_emails e ${baseWhere}`,
      baseParams
    ),
    query(
      `SELECT
         e.sender_email,
         e.sender_name,
         COUNT(DISTINCT e.id) as email_count,
         MAX(e.received_at) as last_email_at,
         SUM(CASE WHEN ps.signal_type = 'escalation' THEN 1 ELSE 0 END) as escalations,
         SUM(CASE WHEN ps.signal_type = 'risk' THEN 1 ELSE 0 END) as risks,
         SUM(CASE WHEN ps.signal_type = 'appreciation' THEN 1 ELSE 0 END) as appreciation,
         AVG(sent.score) as avg_sentiment
       FROM pulse_emails e
       LEFT JOIN pulse_signals ps ON ps.email_id = e.id
       LEFT JOIN pulse_sentiments sent ON sent.email_id = e.id
       ${baseWhere}
       GROUP BY e.sender_email, e.sender_name
       ORDER BY escalations DESC, email_count DESC
       LIMIT ? OFFSET ?`,
      [...baseParams, limit, offset]
    ),
  ]);

  const total = (countRes.rows[0] as { total: number })?.total ?? 0;
  const totalEscalations = (rows.rows as { escalations: number }[]).reduce((s, r) => s + r.escalations, 0);

  const contacts = (rows.rows as {
    sender_email: string; sender_name: string | null;
    email_count: number; last_email_at: string;
    escalations: number; risks: number; appreciation: number;
    avg_sentiment: number | null;
  }[]).map((r) => {
    let riskLevel: 'high' | 'medium' | 'low' = 'low';
    if (r.escalations >= 5 || (r.avg_sentiment ?? 0) < -0.4) riskLevel = 'high';
    else if (r.escalations >= 2 || (r.avg_sentiment ?? 0) < -0.1) riskLevel = 'medium';
    const isTopEscalator = totalEscalations > 0 && r.escalations / totalEscalations > 0.5 && r.escalations >= 3;
    return {
      senderEmail: r.sender_email,
      senderName: r.sender_name || r.sender_email,
      emailCount: r.email_count,
      lastEmailAt: r.last_email_at,
      escalations: r.escalations,
      risks: r.risks,
      appreciation: r.appreciation,
      avgSentiment: r.avg_sentiment != null ? parseFloat(r.avg_sentiment.toFixed(2)) : null,
      riskLevel,
      isTopEscalator,
    };
  });

  return c.json({ contacts, total, limit, offset });
});

// ── Email Reply ───────────────────────────────────────────────────────────────
pulse.post('/v1/pulse/projects/:id/emails/:emailId/reply', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const emailId = c.req.param('emailId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const body = await c.req.json() as { body: string; subject?: string };
  if (!body.body?.trim()) return c.json({ error: 'Reply body required' }, 400);

  const emailRow = await query(
    'SELECT sender_email, subject, thread_id FROM pulse_emails WHERE id = ? AND project_id = ?',
    [emailId, id]
  );
  const email = emailRow.rows[0] as { sender_email?: string; subject?: string; thread_id?: string } | undefined;
  if (!email) return c.json({ error: 'Email not found' }, 404);
  if (!email.sender_email) return c.json({ error: 'No reply address on email' }, 400);

  const { executeConnectorAction } = await import('../services/connectors/index');
  const replySubject = body.subject?.trim() || (email.subject ? `Re: ${email.subject}` : 'Re: (no subject)');

  const result = await executeConnectorAction(
    project.connectorInstanceId,
    'send',
    {
      to: email.sender_email,
      subject: replySubject,
      body: body.body.trim(),
      threadId: email.thread_id || undefined,
    },
    user.id
  );

  if (!result.success) {
    return c.json({ error: result.error || 'Failed to send reply' }, 500);
  }

  // Track reply; clear sla_alerted_at so re-breach will re-alert if not answered again
  const replyMessageId = (result.data as Record<string, unknown> | undefined)?.id as string | undefined;
  await query(
    `UPDATE pulse_emails SET replied_at = datetime('now'), reply_message_id = ?, sla_alerted_at = NULL WHERE id = ? AND project_id = ?`,
    [replyMessageId || null, emailId, id]
  );

  return c.json({ sent: true, to: email.sender_email, subject: replySubject });
});

// ── Action Items ──────────────────────────────────────────────────────────────
pulse.get('/v1/pulse/projects/:id/actions', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const status = c.req.query('status') || 'all';
  let sql = `SELECT * FROM pulse_action_items WHERE project_id = ?`;
  const params: unknown[] = [id];
  if (status !== 'all') { sql += ` AND status = ?`; params.push(status); }
  sql += ` ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, created_at ASC`;
  const rows = await query(sql, params);
  return c.json({ actions: rows.rows });
});

pulse.post('/v1/pulse/projects/:id/actions', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json() as Record<string, unknown>;
  if (!body.title) return c.json({ error: 'title required' }, 400);
  const { randomUUID } = await import('crypto');
  const actionId = randomUUID();
  await query(
    `INSERT INTO pulse_action_items (id, project_id, user_id, summary_id, title, notes, status, priority, due_date)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [actionId, id, user.id, body.summary_id ?? null, String(body.title), body.notes ?? null,
     body.status ?? 'open', body.priority ?? 'medium', body.due_date ?? null]
  );
  const row = await query('SELECT * FROM pulse_action_items WHERE id = ?', [actionId]);
  return c.json(row.rows[0], 201);
});

pulse.patch('/v1/pulse/projects/:id/actions/:actionId', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const actionId = c.req.param('actionId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json() as Record<string, unknown>;
  const fields: string[] = [];
  const params: unknown[] = [];
  if (body.title !== undefined) { fields.push('title = ?'); params.push(body.title); }
  if (body.notes !== undefined) { fields.push('notes = ?'); params.push(body.notes); }
  if (body.status !== undefined) { fields.push('status = ?'); params.push(body.status); }
  if (body.priority !== undefined) { fields.push('priority = ?'); params.push(body.priority); }
  if (body.due_date !== undefined) { fields.push('due_date = ?'); params.push(body.due_date); }
  if (fields.length === 0) return c.json({ error: 'No fields to update' }, 400);
  fields.push(`updated_at = datetime('now')`);
  params.push(actionId, id);
  await query(`UPDATE pulse_action_items SET ${fields.join(', ')} WHERE id = ? AND project_id = ?`, params);
  const row = await query('SELECT * FROM pulse_action_items WHERE id = ?', [actionId]);
  return c.json(row.rows[0] ?? { error: 'Not found' });
});

pulse.delete('/v1/pulse/projects/:id/actions/:actionId', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const actionId = c.req.param('actionId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query('DELETE FROM pulse_action_items WHERE id = ? AND project_id = ?', [actionId, id]);
  return c.json({ success: true });
});

// Auto-create action items from a summary's suggestedActions array
pulse.post('/v1/pulse/projects/:id/actions/from-summary/:summaryId', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const summaryId = c.req.param('summaryId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const sumRow = await query(
    'SELECT suggested_actions FROM pulse_executive_summaries WHERE id = ? AND project_id = ?',
    [summaryId, id]
  );
  if (!sumRow.rows[0]) return c.json({ error: 'Summary not found' }, 404);
  const row = sumRow.rows[0] as { suggested_actions?: string };
  const actions: string[] = row.suggested_actions ? JSON.parse(row.suggested_actions) : [];
  if (actions.length === 0) return c.json({ created: 0, message: 'No suggested actions in summary.' });
  const { randomUUID } = await import('crypto');
  let created = 0;
  for (const title of actions) {
    const actionId = randomUUID();
    await query(
      `INSERT OR IGNORE INTO pulse_action_items (id, project_id, user_id, summary_id, title, status, priority)
       VALUES (?, ?, ?, ?, ?, 'open', 'medium')`,
      [actionId, id, user.id, summaryId, String(title).trim()]
    );
    created++;
  }
  return c.json({ created, message: `Created ${created} action items from summary.` });
});

// ── Notes ─────────────────────────────────────────────────────────────────────
pulse.get('/v1/pulse/projects/:id/notes', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const entityType = c.req.query('entity_type');
  const entityId = c.req.query('entity_id');
  let sql = `SELECT * FROM pulse_notes WHERE project_id = ?`;
  const params: unknown[] = [id];
  if (entityType) { sql += ` AND entity_type = ?`; params.push(entityType); }
  if (entityId) { sql += ` AND entity_id = ?`; params.push(entityId); }
  sql += ` ORDER BY created_at DESC`;
  const rows = await query(sql, params);
  return c.json({ notes: rows.rows });
});

pulse.post('/v1/pulse/projects/:id/notes', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json() as Record<string, unknown>;
  if (!body.body || !body.entity_type || !body.entity_id) {
    return c.json({ error: 'body, entity_type, entity_id required' }, 400);
  }
  const { randomUUID } = await import('crypto');
  const noteId = randomUUID();
  await query(
    `INSERT INTO pulse_notes (id, project_id, user_id, entity_type, entity_id, body)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [noteId, id, user.id, String(body.entity_type), String(body.entity_id), String(body.body)]
  );
  const row = await query('SELECT * FROM pulse_notes WHERE id = ?', [noteId]);
  return c.json(row.rows[0], 201);
});

pulse.patch('/v1/pulse/projects/:id/notes/:noteId', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const noteId = c.req.param('noteId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json() as { body?: string };
  if (!body.body) return c.json({ error: 'body required' }, 400);
  await query(
    `UPDATE pulse_notes SET body = ?, updated_at = datetime('now') WHERE id = ? AND project_id = ?`,
    [body.body, noteId, id]
  );
  return c.json({ success: true });
});

pulse.delete('/v1/pulse/projects/:id/notes/:noteId', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const noteId = c.req.param('noteId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query('DELETE FROM pulse_notes WHERE id = ? AND project_id = ?', [noteId, id]);
  return c.json({ success: true });
});

// ── Signal Feedback ───────────────────────────────────────────────────────────
pulse.patch('/v1/pulse/projects/:id/signals/:signalId/feedback', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const signalId = c.req.param('signalId');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json() as { feedback: string };
  const allowed = ['correct', 'false_positive', 'missed'];
  if (!allowed.includes(body.feedback)) return c.json({ error: `feedback must be one of: ${allowed.join(', ')}` }, 400);
  await query(
    `UPDATE pulse_signals SET feedback = ?, feedback_at = datetime('now'), feedback_by = ? WHERE id = ? AND project_id = ?`,
    [body.feedback, user.id, signalId, id]
  );
  return c.json({ success: true });
});

// Bulk signal feedback
pulse.patch('/v1/pulse/projects/:id/signals/bulk-feedback', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json() as { signal_ids?: string[]; feedback: string };
  const allowed = ['correct', 'false_positive', 'missed'];
  if (!allowed.includes(body.feedback)) return c.json({ error: `feedback must be one of: ${allowed.join(', ')}` }, 400);
  if (!Array.isArray(body.signal_ids) || body.signal_ids.length === 0) {
    return c.json({ error: 'signal_ids required' }, 400);
  }
  const ids = body.signal_ids.slice(0, 200); // safety cap
  const placeholders = ids.map(() => '?').join(',');
  await query(
    `UPDATE pulse_signals SET feedback = ?, feedback_at = datetime('now'), feedback_by = ?
     WHERE project_id = ? AND id IN (${placeholders})`,
    [body.feedback, user.id, id, ...ids]
  );
  return c.json({ updated: ids.length });
});

pulse.get('/v1/pulse/projects/:id/signals/feedback-stats', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const rows = await query(
    `SELECT feedback, COUNT(*) as count FROM pulse_signals
     WHERE project_id = ? AND feedback IS NOT NULL GROUP BY feedback`,
    [id]
  );
  const stats: Record<string, number> = {};
  let total = 0;
  for (const r of rows.rows as { feedback: string; count: number }[]) {
    stats[r.feedback] = r.count;
    total += r.count;
  }
  const correct = stats.correct ?? 0;
  const accuracy_pct = total > 0 ? Math.round((correct / total) * 100) : null;
  return c.json({
    total,
    correct,
    false_positive: stats.false_positive ?? 0,
    missed: stats.missed ?? 0,
    accuracy_pct,
    stats, // backwards compat
  });
});

// ── SLA Rules ────────────────────────────────────────────────────────────────

// List SLA rules for a project
pulse.get('/v1/pulse/projects/:id/sla-rules', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const result = await query(
    `SELECT id, name, window_hours, applies_to, alert_email, active, created_at, updated_at
     FROM pulse_sla_rules WHERE project_id = ? ORDER BY created_at DESC`,
    [id]
  );
  const rules = (result.rows as Record<string, unknown>[]).map((r) => ({
    ...r,
    active: Boolean(r.active),
  }));
  return c.json({ rules });
});

// Create SLA rule
pulse.post('/v1/pulse/projects/:id/sla-rules', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as {
    name?: string; window_hours?: number; applies_to?: string; alert_email?: string;
  };
  if (!body.name?.trim()) return c.json({ error: 'Rule name is required' }, 400);
  const windowHours = Math.max(1, Math.min(720, Number(body.window_hours) || 24));
  const { randomUUID } = await import('crypto');
  const ruleId = randomUUID();
  await query(
    `INSERT INTO pulse_sla_rules (id, project_id, user_id, name, window_hours, applies_to, alert_email)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [ruleId, id, user.id, body.name.trim(), windowHours,
     body.applies_to || 'all', body.alert_email?.trim() || null]
  );
  const row = await query('SELECT * FROM pulse_sla_rules WHERE id = ?', [ruleId]);
  const r = row.rows[0] as Record<string, unknown>;
  return c.json({ rule: { ...r, active: Boolean(r.active) } }, 201);
});

// Update SLA rule
pulse.patch('/v1/pulse/projects/:id/sla-rules/:ruleId', async (c) => {
  const user = c.get('user');
  const { id, ruleId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
  const parts: string[] = [`updated_at = datetime('now')`];
  const params: unknown[] = [];
  if (body.name !== undefined) { parts.push('name = ?'); params.push(String(body.name).trim()); }
  if (body.window_hours !== undefined) { parts.push('window_hours = ?'); params.push(Math.max(1, Math.min(720, Number(body.window_hours)))); }
  if (body.applies_to !== undefined) { parts.push('applies_to = ?'); params.push(body.applies_to); }
  if (body.alert_email !== undefined) { parts.push('alert_email = ?'); params.push(body.alert_email || null); }
  if (body.active !== undefined) { parts.push('active = ?'); params.push(body.active ? 1 : 0); }
  params.push(ruleId, id);
  await query(`UPDATE pulse_sla_rules SET ${parts.join(', ')} WHERE id = ? AND project_id = ?`, params);
  const updated = await query('SELECT * FROM pulse_sla_rules WHERE id = ?', [ruleId]);
  const r = updated.rows[0] as Record<string, unknown> | undefined;
  if (!r) return c.json({ error: 'Rule not found' }, 404);
  return c.json({ rule: { ...r, active: Boolean(r.active) } });
});

// Delete SLA rule
pulse.delete('/v1/pulse/projects/:id/sla-rules/:ruleId', async (c) => {
  const user = c.get('user');
  const { id, ruleId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  await query('DELETE FROM pulse_sla_rules WHERE id = ? AND project_id = ?', [ruleId, id]);
  return c.json({ success: true });
});

// Toggle digest for a project
pulse.patch('/v1/pulse/projects/:id/digest', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);
  const body = await c.req.json().catch(() => ({})) as { enabled?: boolean };
  const enabled = body.enabled !== false;
  await query(
    `UPDATE pulse_projects SET digest_enabled = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?`,
    [enabled ? 1 : 0, id, user.id]
  );
  return c.json({ digest_enabled: enabled });
});

// ── AI Chat (RAG over project emails) ────────────────────────────────────────

// Index project emails into AI service for RAG
pulse.post('/v1/pulse/projects/:id/index', async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const emailsRes = await query(
    `SELECT e.id, e.subject, e.body_plain, e.sender_email, e.sender_name, e.received_at
     FROM pulse_emails e
     WHERE e.project_id = ? AND e.body_plain IS NOT NULL AND e.body_plain != ''
     ORDER BY e.received_at DESC LIMIT 200`,
    [id]
  );
  const emails = emailsRes.rows as {
    id: string; subject: string; body_plain: string;
    sender_email: string; sender_name: string | null; received_at: string;
  }[];
  if (emails.length === 0) return c.json({ indexed: 0, message: 'No emails to index' });

  const maskIdx = project.config?.mask_emails === true;
  const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8001';
  try {
    const resp = await fetch(`${aiServiceUrl}/pulse/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: id,
        project_name: (project as Record<string, unknown>).name,
        emails: emails.map((e) => ({
          id: e.id,
          subject: maskIdx ? '(masked)' : (e.subject || ''),
          body: maskIdx ? '[body masked]' : (e.body_plain || '').slice(0, 2000),
          sender: maskIdx
            ? (e.sender_email ? e.sender_email.replace(/^(.{2})[^@]+(@.+)$/, '$1***$2') : 'masked')
            : (e.sender_name || e.sender_email),
          received_at: e.received_at,
        })),
      }),
    });
    if (!resp.ok) {
      const err = await resp.text().catch(() => '');
      return c.json({ error: `AI service error: ${err}` }, 500);
    }
    const data = await resp.json() as Record<string, unknown>;
    return c.json({ indexed: emails.length, ...data });
  } catch (e: unknown) {
    return c.json({ error: `AI service unreachable: ${(e as Error).message}` }, 503);
  }
});

// Chat with project emails using RAG
pulse.post('/v1/pulse/projects/:id/chat', async (c) => {
  const user = c.get('user');
  if (!checkChatRateLimit(user.id)) {
    return c.json({ error: 'Too many chat requests. Please wait a moment and try again.' }, 429);
  }
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as {
    query?: string; history?: { role: string; content: string }[];
  };
  if (!body.query?.trim()) return c.json({ error: 'query required' }, 400);

  const maskEmails = project.config?.mask_emails === true;

  // Fetch recent emails as inline context (no Qdrant indexing required)
  const emailsRes = await query(
    `SELECT e.subject, e.body_plain, e.sender_email, e.sender_name, e.received_at,
            GROUP_CONCAT(ps.signal_type || ':' || ps.subtype, ', ') as signals
     FROM pulse_emails e
     LEFT JOIN pulse_signals ps ON ps.email_id = e.id
     WHERE e.project_id = ? AND e.body_plain IS NOT NULL AND e.body_plain != ''
     GROUP BY e.id
     ORDER BY e.received_at DESC LIMIT 30`,
    [id]
  );
  const contextEmails = (emailsRes.rows as {
    subject: string; body_plain: string; sender_email: string;
    sender_name: string | null; received_at: string; signals: string | null;
  }[]).map((e) => ({
    subject: maskEmails ? '(masked)' : (e.subject || '(no subject)'),
    body: maskEmails ? '[body masked]' : (e.body_plain || '').slice(0, 800),
    sender: maskEmails
      ? (e.sender_email ? e.sender_email.replace(/^(.{2})[^@]+(@.+)$/, '$1***$2') : 'masked')
      : (e.sender_name || e.sender_email),
    received_at: e.received_at,
    signals: e.signals || '',
  }));

  const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8001';
  try {
    const resp = await fetch(`${aiServiceUrl}/pulse/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project_id: id,
        project_name: (project as Record<string, unknown>).name,
        query: body.query.trim(),
        history: body.history || [],
        context_emails: contextEmails,
      }),
    });
    if (!resp.ok) {
      const err = await resp.text().catch(() => '');
      return c.json({ error: `AI service error: ${err}` }, 500);
    }
    const data = await resp.json() as Record<string, unknown>;
    return c.json(data);
  } catch (_aiErr: unknown) {
    // AI service unreachable — fall back to direct LLM call using the user's configured key
    const llmConfig = await getDefaultLLMConfig(user.id).catch(() => null);
    if (!llmConfig) {
      return c.json({
        error: 'AI service is not running and no LLM connector is configured. Start the AI service (pnpm dev:ai) or add an LLM API key in Settings → LLM Connector.',
      }, 503);
    }

    // Build context string from emails
    const ctxParts = contextEmails.slice(0, 20).map((e, i) => [
      `Email ${i + 1}:`,
      `  Subject: ${e.subject}`,
      `  From: ${e.sender}`,
      `  Date: ${e.received_at?.slice(0, 10) ?? ''}`,
      e.signals ? `  Signals: ${e.signals}` : '',
      `  Body:\n${String(e.body ?? '').slice(0, 600)}`,
    ].filter(Boolean).join('\n'));
    const contextText = ctxParts.length ? ctxParts.join('\n\n---\n\n') : '(No email context available)';

    const systemPrompt = `You are an AI assistant for Gruveon Pulse. You help analyse account health and email signals. You have access to recent emails from the project '${(project as Record<string, unknown>).name}'. Answer based only on the provided context. Be concise and cite specific emails when relevant.`;
    const messages = [
      { role: 'system', content: systemPrompt },
      ...(body.history ?? []).slice(-6).map((h) => ({ role: h.role as string, content: h.content as string })),
      { role: 'user', content: `Email context:\n${contextText}\n\nQuestion: ${body.query!.trim()}` },
    ];

    try {
      let answer = '';
      if (llmConfig.provider === 'anthropic') {
        const anthropicResp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': llmConfig.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: llmConfig.model || 'claude-3-5-haiku-20241022',
            max_tokens: 800,
            system: systemPrompt,
            messages: messages.filter((m) => m.role !== 'system'),
          }),
        });
        if (!anthropicResp.ok) throw new Error(`Anthropic error: ${anthropicResp.status}`);
        const ad = await anthropicResp.json() as { content?: { text?: string }[] };
        answer = ad.content?.[0]?.text ?? '';
      } else {
        // OpenAI-compatible (openai, azure, groq, etc.)
        const _model0 = llmConfig.model || 'gpt-4o-mini';
        const _isReasoning0 = /^(o1|o3)(-|$)/.test(_model0);
        const openaiResp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${llmConfig.apiKey}`,
          },
          body: JSON.stringify({
            model: _model0,
            ...(_isReasoning0 ? { max_completion_tokens: 800 } : { max_tokens: 800, temperature: 0.3 }),
            messages,
          }),
        });
        if (!openaiResp.ok) throw new Error(`OpenAI error: ${openaiResp.status}`);
        const od = await openaiResp.json() as { choices?: { message?: { content?: string } }[] };
        answer = od.choices?.[0]?.message?.content ?? '';
      }
      return c.json({ answer: answer || 'No response generated.', sources: [] });
    } catch (llmErr: unknown) {
      return c.json({ error: `LLM call failed: ${(llmErr as Error).message}` }, 500);
    }
  }
});

// ── Streaming Chat (SSE) ──────────────────────────────────────────────────────
pulse.post('/v1/pulse/projects/:id/chat/stream', async (c) => {
  const user = c.get('user');
  if (!checkChatRateLimit(user.id)) {
    return c.json({ error: 'Too many chat requests. Please wait a moment.' }, 429);
  }
  const id = c.req.param('id');
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as {
    query?: string; history?: { role: string; content: string }[];
  };
  if (!body.query?.trim()) return c.json({ error: 'query required' }, 400);

  const llmConfig = await getDefaultLLMConfig(user.id).catch(() => null);
  if (!llmConfig) {
    return c.json({ error: 'No LLM connector configured. Add an API key in Settings → LLM Connector.' }, 503);
  }

  // Fetch email context (same logic as non-streaming endpoint)
  const maskEmails = (project as Record<string, unknown> & { config?: Record<string, unknown> }).config?.mask_emails === true;
  const emailsRes = await query(
    `SELECT e.subject, e.body_plain, e.sender_email, e.sender_name, e.received_at,
            GROUP_CONCAT(ps.signal_type || ':' || ps.subtype, ', ') as signals
     FROM pulse_emails e
     LEFT JOIN pulse_signals ps ON ps.email_id = e.id
     WHERE e.project_id = ? AND e.body_plain IS NOT NULL AND e.body_plain != ''
     GROUP BY e.id
     ORDER BY e.received_at DESC LIMIT 15`,
    [id]
  );
  const contextEmails = (emailsRes.rows as {
    subject: string; body_plain: string; sender_email: string;
    sender_name: string | null; received_at: string; signals: string | null;
  }[]).map((e) => ({
    subject: maskEmails ? '(masked)' : (e.subject || '(no subject)'),
    body: maskEmails ? '[body masked]' : (e.body_plain || '').slice(0, 400),
    sender: maskEmails
      ? (e.sender_email ? e.sender_email.replace(/^(.{2})[^@]+(@.+)$/, '$1***$2') : 'masked')
      : (e.sender_name || e.sender_email),
    received_at: e.received_at,
    signals: e.signals || '',
  }));

  const ctxParts = contextEmails.map((e, i) => [
    `Email ${i + 1}:`,
    `  Subject: ${e.subject}`,
    `  From: ${e.sender}`,
    `  Date: ${e.received_at?.slice(0, 10) ?? ''}`,
    e.signals ? `  Signals: ${e.signals}` : '',
    `  Body:\n${String(e.body ?? '')}`,
  ].filter(Boolean).join('\n'));
  const contextText = ctxParts.length ? ctxParts.join('\n\n---\n\n') : '(No email context available)';

  const systemPrompt = `You are an AI assistant for Gruveon Pulse, a project email intelligence platform. You help revenue managers understand account health and relationship signals. You have access to recent emails from the project '${(project as Record<string, unknown>).name}'. Answer based on the provided email context. Be concise, factual, and cite specific emails or senders when relevant. Format your answer in clean markdown with headers and bullet points where appropriate.`;
  const messages: { role: string; content: string }[] = [
    { role: 'system', content: systemPrompt },
    ...(body.history ?? []).slice(-6).map((h) => ({ role: h.role, content: h.content })),
    { role: 'user', content: `Email context:\n${contextText}\n\nQuestion: ${body.query!.trim()}` },
  ];

  return streamSSE(c, async (sseStream) => {
    try {
      if (llmConfig.provider === 'anthropic') {
        const resp = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': llmConfig.apiKey,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: llmConfig.model || 'claude-3-5-haiku-20241022',
            max_tokens: 1200,
            stream: true,
            system: systemPrompt,
            messages: messages.filter((m) => m.role !== 'system'),
          }),
        });
        if (!resp.ok) throw new Error(`Anthropic error: ${resp.status}`);
        const reader = resp.body!.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const parts = buf.split('\n\n');
          buf = parts.pop() ?? '';
          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith('data: ')) continue;
            try {
              const ev = JSON.parse(line.slice(6));
              if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
                await sseStream.writeSSE({ data: JSON.stringify({ delta: ev.delta.text }) });
              } else if (ev.type === 'message_stop') {
                await sseStream.writeSSE({ data: JSON.stringify({ done: true }) });
              }
            } catch { /* skip */ }
          }
        }
      } else {
        // OpenAI-compatible
        const _model1 = llmConfig.model || 'gpt-4o-mini';
        const _isReasoning1 = /^(o1|o3)(-|$)/.test(_model1);
        const resp = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${llmConfig.apiKey}`,
          },
          body: JSON.stringify({
            model: _model1,
            ...(_isReasoning1 ? { max_completion_tokens: 1200 } : { max_tokens: 1200, temperature: 0.3 }),
            stream: true,
            messages,
          }),
        });
        if (!resp.ok) throw new Error(`OpenAI error: ${resp.status}`);
        const reader = resp.body!.getReader();
        const decoder = new TextDecoder();
        let buf = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split('\n');
          buf = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const data = line.slice(6).trim();
            if (data === '[DONE]') {
              await sseStream.writeSSE({ data: JSON.stringify({ done: true }) });
              continue;
            }
            try {
              const ev = JSON.parse(data);
              const delta = ev.choices?.[0]?.delta?.content;
              if (delta) await sseStream.writeSSE({ data: JSON.stringify({ delta }) });
            } catch { /* skip */ }
          }
        }
      }
    } catch (e: unknown) {
      await sseStream.writeSSE({ data: JSON.stringify({ error: (e as Error).message }) });
    }
  });
});

// ── CRM Push ──────────────────────────────────────────────────────────────────

// Push a signal as a CRM activity (Salesforce)
pulse.post('/v1/pulse/projects/:id/signals/:signalId/push-to-crm', async (c) => {
  const user = c.get('user');
  const { id, signalId } = c.req.param();
  const project = await getProject(id, user.id);
  if (!project) return c.json({ error: 'Project not found' }, 404);

  const body = await c.req.json().catch(() => ({})) as {
    crmConnectorInstanceId?: string;
    subject?: string;
    description?: string;
  };
  if (!body.crmConnectorInstanceId) return c.json({ error: 'crmConnectorInstanceId required' }, 400);

  // Load signal with email context
  const sigRes = await query(
    `SELECT ps.id, ps.signal_type, ps.subtype, ps.snippet, ps.confidence,
            e.subject as email_subject, e.sender_email, e.sender_name, e.received_at
     FROM pulse_signals ps
     LEFT JOIN pulse_emails e ON e.id = ps.email_id
     WHERE ps.id = ? AND ps.project_id = ?`,
    [signalId, id]
  );
  const sig = sigRes.rows[0] as {
    id: string; signal_type: string; subtype: string;
    snippet: string | null; confidence: number;
    email_subject: string | null; sender_email: string | null;
    sender_name: string | null; received_at: string | null;
  } | undefined;
  if (!sig) return c.json({ error: 'Signal not found' }, 404);

  const projectName = (project as Record<string, unknown>).name as string;
  const activitySubject = body.subject?.trim()
    || `[Pulse Signal] ${sig.signal_type}/${sig.subtype} — ${projectName}`;
  const description = body.description?.trim()
    || [
        `Project: ${projectName}`,
        `Signal: ${sig.signal_type} / ${sig.subtype} (confidence: ${Math.round((sig.confidence || 0) * 100)}%)`,
        sig.email_subject ? `Email Subject: ${sig.email_subject}` : null,
        sig.sender_name || sig.sender_email ? `From: ${sig.sender_name || sig.sender_email}` : null,
        sig.received_at ? `Received: ${new Date(sig.received_at).toLocaleDateString()}` : null,
        sig.snippet ? `Excerpt: ${sig.snippet}` : null,
      ]
        .filter(Boolean)
        .join('\n');

  const { executeConnectorAction } = await import('../services/connectors/index');
  // Salesforce uses create_record with objectType=Task — map fields to SF Task schema
  const result = await executeConnectorAction(
    body.crmConnectorInstanceId,
    'create_record',
    {
      objectType: 'Task',
      data: {
        Subject: activitySubject,
        Description: description,
        Priority: sig.signal_type === 'escalation' ? 'High' : 'Normal',
        Status: 'Not Started',
        ActivityDate: new Date().toISOString().slice(0, 10),
      },
    },
    user.id
  );

  if (!result.success) {
    return c.json({ error: result.error || 'CRM push failed' }, 500);
  }

  // Mark signal as pushed to CRM
  try {
    await query(
      `UPDATE pulse_signals SET feedback = 'pushed_to_crm', feedback_at = datetime('now'), feedback_by = ?
       WHERE id = ?`,
      [user.id, signalId]
    );
  } catch { /* ignore */ }

  return c.json({ pushed: true, subject: activitySubject, crmResult: result.data });
});

// List email connectors for project setup (gmail, outlook, or all)
pulse.get('/v1/pulse/connectors/:type', async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  const type = c.req.param('type'); // 'gmail' | 'outlook' | 'all'
  const supportedTypes = ['gmail', 'outlook'];
  const fetchTypes = type === 'all' ? supportedTypes : supportedTypes.includes(type) ? [type] : [];
  if (fetchTypes.length === 0) return c.json({ connectors: [] });
  const allInstances = await Promise.all(
    fetchTypes.map((t) => listConnectorInstances(user.id, orgId || undefined, t))
  );
  const connectors = allInstances
    .flat()
    .filter((i) => i.isActive)
    .map((i) => ({ id: i.id, name: i.name, connectorId: i.connectorId }));
  return c.json({ connectors });
});

export default pulse;
