/**
 * Pulse Weekly Scheduler — enqueue summary jobs for all active projects every Sunday.
 */
import { listAllActiveProjects } from './projects';
import { addPulseSummaryJob } from './queue';

const TICK_MS = 60 * 60 * 1000; // 1 hour
const SUNDAY = 0;
const HOUR_UTC = 2; // 2am UTC

let lastEnqueuedWeek: string | null = null;

function getCurrentWeekKey(): string {
  const d = new Date();
  const jan1 = new Date(d.getFullYear(), 0, 1);
  const weekNum = Math.ceil(((d.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
  return `${d.getFullYear()}-W${weekNum}`;
}

function isSummaryWindow(): boolean {
  const d = new Date();
  const h = d.getUTCHours();
  return d.getUTCDay() === SUNDAY && h >= HOUR_UTC && h < HOUR_UTC + 3;
}

export async function runPulseSchedulerTick(): Promise<void> {
  const weekKey = getCurrentWeekKey();
  if (lastEnqueuedWeek === weekKey) return;
  if (!isSummaryWindow()) return;

  const projects = await listAllActiveProjects();
  if (projects.length === 0) return;

  const end = new Date();
  const periodEnd = end.toISOString().slice(0, 10);

  let enqueued = 0;
  for (const p of projects) {
    const ok = await addPulseSummaryJob({
      projectId: p.id,
      userId: p.userId,
      periodDays: 7,
      periodEnd,
    });
    if (ok) enqueued++;
  }
  lastEnqueuedWeek = weekKey;
  if (enqueued > 0) {
    console.log(`[pulse-scheduler] Enqueued ${enqueued} summary jobs for week ${weekKey}`);
  }
}

export function startPulseScheduler(): void {
  setInterval(() => runPulseSchedulerTick().catch((e) => console.error('[pulse-scheduler]', (e as Error).message)), TICK_MS);
  runPulseSchedulerTick().catch((e) => console.error('[pulse-scheduler]', (e as Error).message));
  console.log('[pulse-scheduler] Started (weekly summaries at Sunday 2am UTC)');
}
