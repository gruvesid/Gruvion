/**
 * Pulse Ingest Scheduler — queues periodic email ingest for active projects.
 * Runs every 4 hours by default.
 */
import { query } from '../database';
import { addPulseIngestJob } from './queue';

const TICK_INTERVAL_MS = 60 * 60 * 1000; // check every hour
const MIN_INTERVAL_BETWEEN_POLLS_MS = 4 * 60 * 60 * 1000; // 4 hours between polls per project

export async function runPulseIngestSchedulerTick(): Promise<void> {
  const result = await query(
    `SELECT id, user_id, last_ingested_at FROM pulse_projects
     WHERE status = 'active' AND connector_id IN ('gmail', 'outlook')
     ORDER BY last_ingested_at ASC`
  );
  const projects = result.rows as { id: string; user_id: string; last_ingested_at: string | null }[];
  const now = Date.now();
  let queued = 0;
  for (const p of projects) {
    const lastAt = p.last_ingested_at ? new Date(p.last_ingested_at).getTime() : 0;
    if (now - lastAt < MIN_INTERVAL_BETWEEN_POLLS_MS) continue;
    const ok = await addPulseIngestJob({ projectId: p.id, userId: p.user_id });
    if (ok) queued++;
  }
  if (queued > 0) {
    console.log(`[pulse-ingest-scheduler] Queued ${queued} ingest job(s) for active projects`);
  }
}

export function startPulseIngestScheduler(): ReturnType<typeof setInterval> {
  runPulseIngestSchedulerTick().catch((e) =>
    console.error('[pulse-ingest-scheduler] Tick error:', (e as Error).message)
  );
  const timer = setInterval(() => {
    runPulseIngestSchedulerTick().catch((e) =>
      console.error('[pulse-ingest-scheduler] Tick error:', (e as Error).message)
    );
  }, TICK_INTERVAL_MS);
  console.log('[pulse-ingest-scheduler] Periodic ingest scheduler started (every 4h per project)');
  return timer;
}
