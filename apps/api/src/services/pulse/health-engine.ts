/**
 * Pulse Health Engine — trend-based Green/Amber/Red scoring.
 */
import { query } from '../database';
import { randomUUID } from 'crypto';

export type HealthScore = 'green' | 'amber' | 'red';

export interface HealthFactors {
  escalation: number;
  sentiment: number;
  delay: number;
  budgetRisk: number;
  appreciation: number;
}

export interface HealthConfig {
  health_window_days?: number;
  escalation_amber_threshold?: number;
  escalation_red_threshold?: number;
  sentiment_amber_threshold?: number;
  weights?: {
    escalation?: number;
    sentiment?: number;
    delay?: number;
    budget_risk?: number;
    appreciation?: number;
  };
}

const DEFAULT_CONFIG: Required<HealthConfig> = {
  health_window_days: 7,
  escalation_amber_threshold: 3,
  escalation_red_threshold: 5,
  sentiment_amber_threshold: -0.3,
  weights: {
    escalation: 0.3,
    sentiment: 0.25,
    delay: 0.2,
    budget_risk: 0.15,
    appreciation: -0.1,
  },
};

export interface HealthResult {
  score: HealthScore;
  scoreNumeric: number;
  factors: HealthFactors;
}

export async function computeHealthScore(
  projectId: string,
  userId: string,
  config?: HealthConfig | null
): Promise<HealthResult> {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const windowDays = cfg.health_window_days;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - windowDays);
  const cutoffStr = cutoff.toISOString();

  // Count distinct EMAILS per signal type — not individual signal rows.
  // 1 email with 4 escalation keywords = 1 escalation email (not 4).
  // Priority: escalation > risk > appreciation (an email with both escalation and
  // appreciation signals counts as an escalation email only).
  const [emailCountsRow, delayRow, budgetRow, sentRows] = await Promise.all([
    query(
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
         JOIN pulse_emails e ON s.email_id = e.id
         WHERE s.project_id = ? AND e.received_at >= ?
         GROUP BY s.email_id
       )`,
      [projectId, cutoffStr]
    ),
    // Delay: distinct emails with at least one delay escalation signal
    query(
      `SELECT COUNT(DISTINCT s.email_id) as cnt
       FROM pulse_signals s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND e.received_at >= ?
         AND s.signal_type = 'escalation' AND s.subtype = 'delay' AND s.closing_only = 0`,
      [projectId, cutoffStr]
    ),
    // Budget risk: distinct emails with budget risk signal
    query(
      `SELECT COUNT(DISTINCT s.email_id) as cnt
       FROM pulse_signals s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND e.received_at >= ?
         AND s.signal_type = 'risk' AND s.subtype IN ('budget', 'budget_overrun') AND s.closing_only = 0`,
      [projectId, cutoffStr]
    ),
    query(
      `SELECT AVG(s.score) as avg_score
       FROM pulse_sentiments s
       JOIN pulse_emails e ON s.email_id = e.id
       WHERE s.project_id = ? AND e.received_at >= ?`,
      [projectId, cutoffStr]
    ),
  ]);

  const ecRow = emailCountsRow.rows[0] as { escalation_emails: number | null; risk_emails: number | null; appreciation_emails: number | null } | undefined;
  const escalationCount = Number(ecRow?.escalation_emails ?? 0);
  const appreciationCount = Number(ecRow?.appreciation_emails ?? 0);
  const delayCount = Number((delayRow.rows[0] as { cnt: number } | undefined)?.cnt ?? 0);
  const budgetRiskCount = Number((budgetRow.rows[0] as { cnt: number } | undefined)?.cnt ?? 0);

  const avgSentiment = (sentRows.rows[0] as { avg_score: number | null })?.avg_score ?? 0;
  const sentimentNorm = Math.max(-1, Math.min(1, avgSentiment));

  // Normalize factors to 0–1 (worse = higher for escalation, delay, budget; better = higher for appreciation)
  const escNorm = Math.min(1, escalationCount / (cfg.escalation_red_threshold || 5));
  const delayNorm = Math.min(1, delayCount / 3);
  const budgetNorm = Math.min(1, budgetRiskCount / 2);
  const apprNorm = Math.min(1, appreciationCount / 5);
  const sentNorm = sentimentNorm < 0 ? Math.abs(sentimentNorm) : 0;

  const w = cfg.weights!;
  // Higher composite = worse health. Appreciation weight is negative (-0.1 default)
  // so + w.appreciation * apprNorm reduces composite when appreciation is high.
  const composite =
    w.escalation! * escNorm +
    w.sentiment! * sentNorm +
    w.delay! * delayNorm +
    w.budget_risk! * budgetNorm +
    w.appreciation! * apprNorm;

  const factors: HealthFactors = {
    escalation: escNorm,
    sentiment: sentimentNorm,
    delay: delayNorm,
    budgetRisk: budgetNorm,
    appreciation: apprNorm,
  };

  let score: HealthScore;
  let scoreNumeric: number;

  if (composite >= 0.6 || escalationCount >= (cfg.escalation_red_threshold ?? 5)) {
    score = 'red';
    scoreNumeric = Math.max(0, Math.min(49, 50 - composite * 30));
  } else if (composite >= 0.35 || escalationCount >= (cfg.escalation_amber_threshold ?? 3)) {
    score = 'amber';
    scoreNumeric = Math.max(50, Math.min(79, 80 - composite * 50));
  } else {
    score = 'green';
    scoreNumeric = Math.max(80, Math.min(100, 100 - composite * 30));
  }

  return { score, scoreNumeric, factors };
}

export async function persistHealthScore(
  projectId: string,
  userId: string,
  result: HealthResult
): Promise<void> {
  // Load previous score to detect transitions
  const prevRow = await query(
    `SELECT score FROM pulse_health_scores WHERE project_id = ? ORDER BY computed_at DESC LIMIT 1`,
    [projectId]
  );
  const prevScore = (prevRow.rows[0] as { score: string } | undefined)?.score;

  const id = randomUUID();
  await query(
    `INSERT INTO pulse_health_scores (id, user_id, project_id, score, score_numeric, factors)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, userId, projectId, result.score, result.scoreNumeric, JSON.stringify(result.factors)]
  );

  // Alerting is handled by health-worker.ts (has full recipient list, Slack, Teams, Orbit)
}
