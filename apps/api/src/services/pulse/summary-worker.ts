/**
 * Pulse Summary Worker — generate executive summaries for projects.
 */
import { query } from '../database';
import { getProjectById } from './projects';
import { gatherSummaryContext, generateAndStoreSummary } from './summary';

export interface SummaryPayload {
  projectId: string;
  userId: string;
  periodDays?: number;
  periodEnd?: string; // YYYY-MM-DD for dedupe
}

export async function runSummaryGeneration(payload: SummaryPayload): Promise<void> {
  const { projectId, userId, periodDays = 7, periodEnd: explicitPeriodEnd } = payload;
  const project = await getProjectById(projectId);
  if (!project) {
    throw new Error(`Project not found: ${projectId}`);
  }

  const end = explicitPeriodEnd ? new Date(explicitPeriodEnd) : new Date();
  const start = new Date(end);
  start.setDate(start.getDate() - periodDays);
  const periodStart = start.toISOString().slice(0, 10);
  const periodEnd = end.toISOString().slice(0, 10);

  // Dedupe: skip if we already have a summary for this period
  const existing = await query(
    'SELECT id FROM pulse_executive_summaries WHERE project_id = ? AND period_end = ? LIMIT 1',
    [projectId, periodEnd]
  );
  if (existing.rows.length > 0) {
    return; // Already generated for this period
  }

  const context = await gatherSummaryContext(projectId, project.name, periodStart, periodEnd);
  await generateAndStoreSummary(projectId, userId, context);
}
