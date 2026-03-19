/**
 * Pulse Summary Scheduler — queues weekly executive summaries for active projects.
 * Runs once per week (default: Sundays 00:15 UTC).
 */
import { query } from '../database';
import { addPulseSummaryJob } from './queue';

const SUMMARY_PERIOD_DAYS = 7;
const TICK_INTERVAL_MS = 60 * 60 * 1000; // check every hour

let lastScheduledRun = 0;

export async function runPulseSummarySchedulerTick(): Promise<void> {
  const now = new Date();
  const day = now.getUTCDay(); // 0=Sun, 6=Sat
  const hour = now.getUTCHours();
  // Run on Sundays between 00:00–01:00 UTC
  if (day !== 0 || hour !== 0) return;
  if (Date.now() - lastScheduledRun < 23 * 60 * 60 * 1000) return; // already ran in last 23h
  lastScheduledRun = Date.now();

  const result = await query(
    `SELECT id, user_id FROM pulse_projects WHERE status = 'active' ORDER BY created_at ASC`
  );
  const projects = result.rows as { id: string; user_id: string }[];
  const end = new Date();
  const periodEnd = end.toISOString().slice(0, 10);
  let queued = 0;
  for (const p of projects) {
    const ok = await addPulseSummaryJob({
      projectId: p.id,
      userId: p.user_id,
      periodDays: SUMMARY_PERIOD_DAYS,
      periodEnd,
    });
    if (ok) queued++;
  }
  if (queued > 0) {
    console.log(`[pulse-scheduler] Queued ${queued} weekly summary job(s) for active projects`);
  }
}

export function startPulseSummaryScheduler(): ReturnType<typeof setInterval> {
  runPulseSummarySchedulerTick().catch((e) =>
    console.error('[pulse-scheduler] Tick error:', (e as Error).message)
  );
  const timer = setInterval(() => {
    runPulseSummarySchedulerTick().catch((e) =>
      console.error('[pulse-scheduler] Tick error:', (e as Error).message)
    );
  }, TICK_INTERVAL_MS);
  console.log('[pulse-scheduler] Weekly summary scheduler started');
  return timer;
}
