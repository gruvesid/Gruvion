# Phase 2: Triggers (Schedule, Webhook)

> Add schedule and webhook triggers so Orbit workflows can run on a schedule or be invoked by external events. **Status: Already implemented.**

## Scope

| Trigger | Description | Backend |
|---------|-------------|---------|
| Schedule (Cron) | Run at fixed intervals | Scheduler service, cron expression |
| Webhook (Inbound) | HTTP POST triggers workflow | Webhook route + token |

## Current State

- Orbit has a fixed **Start** node; trigger type is implicit.
- Build workflow supports `trigger_manual`, `trigger_webhook`, `trigger_schedule`.

## Implementation

### Schedule Trigger
- Store cron expression in workflow definition.
- Use existing scheduler (e.g. `apps/api/src/services/scheduler.ts`) to enqueue runs.
- On cron tick → call workflow run API with `trigger: schedule`.

### Webhook Trigger
- Persist webhook URL + token per workflow.
- `POST /api/v1/workflows/:id/webhook/:token` → trigger run with payload as input.
- Input available as `{{trigger.body}}` in steps.

## Files to Modify

| File | Changes |
|------|---------|
| `apps/web/src/components/orbit/` | Add trigger config panel (Schedule cron, Webhook URL) |
| `apps/api/src/services/scheduler.ts` | Register cron jobs for Orbit workflows |
| `apps/api/src/routes/workflows.ts` | Add webhook route |
| `apps/api/src/services/database.ts` | Workflow metadata: trigger_type, cron, webhook_token |

## Implemented

- **Schedule**: orbit_workflows has schedule_type (hourly/daily/weekly), schedule_time (HH:mm), next_run_at. `startOrbitWorkflowScheduler()` runs every 5 min and executes due workflows.
- **Webhook**: `POST /api/orbit/workflows/:id/webhook` with `X-Webhook-Secret`. Workflow stores webhook_secret. Canvas has webhook toggle (PATCH).

## Estimate

**3–4 hours** (N/A — done)
