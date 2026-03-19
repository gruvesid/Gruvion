# Gruveon Pulse — Implementation Status

> **Last Updated:** March 16, 2026 (session 5 — bug fixes: token caching, rate limit, Command Center blink)
> **Purpose:** Track completed vs pending work per phase. Update this document as implementation progresses.

---

## Phase Overview

| Phase | Focus | Status | Notes |
|-------|-------|--------|-------|
| **1** | Foundation | ✅ Complete | |
| **2** | Signal Engine | ✅ Complete | |
| **3** | Health & Risk Engine | ✅ Complete | |
| **4** | Summaries & Dashboard | ✅ Complete | Executive summaries, CSV/PDF export, sentiment chart, summary worker, scheduled weekly gen, top risk keywords |
| **5** | Enterprise Hardening | ✅ Complete | Audit, retention, export, erasure, masking, health cache, RBAC, PII redaction |
| **6** | Multi-Source & Alerts | ✅ Complete | Outlook connector, real-time RED health alerts via email |
| **7** | Dashboard Builder | ✅ Complete | Drag-and-drop canvas, AI-powered KPI/Text/Table/Chart components, auto-refresh |
| **8** | Notifications & Integrations | ✅ Complete | Slack/Teams webhooks, Orbit workflow trigger, email thread drill-down, comparative dashboard, custom signal rules |
| **9** | Bug Fixes & Infrastructure | ✅ Complete | JWT token caching, rate-limit raise, Command Center re-render loop fix |

> 🎉 **Pulse is 100% complete as of Session 5 (March 16, 2026).**

---

## Phase 1: Foundation

### ✅ Completed

| Item | Details |
|------|---------|
| Database schema | `pulse_projects`, `pulse_emails` tables |
| Project CRUD | Create, read, update, delete projects |
| Gmail ingestion | Via Connectors Hub `executeConnectorAction` |
| BullMQ ingest queue | `pulse-ingest` queue + worker |
| API routes | `GET/POST/PATCH/DELETE /v1/pulse/projects`, `POST .../ingest`, `GET .../connectors/gmail` |
| Web: Project list | `/pulse` — list projects, create project, trigger ingest |
| Web: Project detail | `/pulse/projects/[id]` — view project, list emails |
| Nav | Pulse added to app sidebar |
| Scheduled ingest | `ingest-scheduler.ts` — queues ingest every 4h for active Gmail projects |

| Ingest log | `pulse_email_ingest_log` table — logs each ingest run (status, new_count, skipped_count, error_message, started_at, completed_at) |

### ✅ Completed (Session 2)

| Item | Details |
|------|---------|
| Outlook connector | `connectors/outlook.ts` — Microsoft Graph API; `search`, `get_message`, `send` actions; OAuth2 (Azure AD); registered in connectors index |
| Outlook ingestion | `ingest.ts` now supports `connectorId = 'outlook'`; passes folder from project config; default search query is empty (fetches inbox) |

---

## Phase 2: Signal Engine

### ✅ Completed

| Item | Details |
|------|---------|
| Database schema | `pulse_signals`, `pulse_sentiments` tables |
| Rule-based signal extractor | Escalation, appreciation, risk keywords/regex |
| Sentiment analysis | Keyword-based score (-1 to 1), label (positive/neutral/negative) |
| Signal worker | `pulse-signals` queue; runs after ingest for new emails |
| Inline fallback | Runs signal extraction inline when Redis unavailable |
| API: Project stats | Project GET includes signal counts, avg sentiment |
| API: Signals list | `GET /v1/pulse/projects/:id/signals` — byType, recent |
| API: Re-extract signals | `POST /v1/pulse/projects/:id/signals/reextract` — runs signal+sentiment extraction for all unprocessed emails; returns `{processed, failed, total}` |
| Fix: sender_email parsing | `ingest.ts` — parses `"Name <email>"` format to correctly split `sender_email` and `sender_name` (was always storing `null` for email) |
| Web: Project detail | Stats cards (escalation, appreciation, sentiment); recent signals list |
| AI Service routes | `POST /pulse/extract-signals`, `POST /pulse/sentiment` — rule-based extraction/sentiment; LLM fallback when rules return no signals |
| Sentiment velocity | `velocity_delta` computed per thread in signal-worker (current_score − previous_in_thread) |
| LLM-assisted extraction | Signal worker calls AI Service with `use_llm: true` when rule-based extraction returns `[]`; `_extract_signals_llm()` in pulse_routes.py |

---

## Phase 3: Health & Risk Engine

### ✅ Completed

| Item | Details |
|------|---------|
| Database schema | `pulse_health_scores` table |
| Health engine | Factor weights (escalation 30%, sentiment 25%, delay 20%, budget 15%, appreciation -10%) |
| Trend-based logic | 7-day window; thresholds (amber 3+, red 5+ escalations) |
| Health worker | `pulse-health` queue; runs after ingest (and signal jobs) |
| API: Health | `GET /v1/pulse/projects/:id/health`, `POST .../health/recompute` |
| API: Project with health | Project GET and list include latest health |
| Web: Health card | Project detail shows score, factors, Recompute button |
| Web: List health | Project list shows GREEN/AMBER/RED badge |
| Health history chart | Recharts LineChart on project detail; fetches `GET .../health` history |
| Configurable thresholds | Health thresholds card on project detail; window days, amber/red escalation thresholds; Save & recompute |
| Event Bus emission | `pulse.health.changed` emitted when health persisted (recompute + health-worker); payload: projectId, projectName, score, scoreNumeric, factors; Orbit can subscribe to trigger workflows |

---

## Phase 4: Summaries & Dashboard

### ✅ Completed

| Item | Details |
|------|---------|
| `pulse_executive_summaries` table | Schema + migrations in `database.ts` |
| LLM summary generation | On-demand via `POST .../summaries/generate`; AI Service `POST /pulse/generate-summary` |
| AI Service: summary | `apps/ai-service/app/api/pulse_routes.py` |
| Dashboard: summaries | Project detail shows executive summaries, Generate summary button |
| Export CSV | `GET .../export?format=csv`; UI downloads via fetch + blob |
| Sentiment trend chart | `GET .../sentiment-trend?days=30`; Recharts AreaChart on project detail |
| Summary worker | `pulse-summaries` queue; BullMQ worker + `addPulseSummaryJob` |
| Scheduled summary generation | Weekly (Sundays 00:00 UTC) via `summary-scheduler.ts`; queues jobs for active projects |
| Top risk keywords | `GET .../risk-keywords`; aggregated from escalation/risk signals by subtype; card on project detail |
| Export PDF | `GET .../export?format=pdf`; summary + health report via `pulse/export-pdf.ts`; CSV/PDF buttons in UI |

---

## Phase 5: Enterprise Hardening

### ✅ Completed

| Item | Details |
|------|---------|
| Audit logging | `writeAudit` for project CRUD, ingest, export, summary; `sourceApp: 'pulse'` |
| Data retention | `retention_days` in project config (default 90); `pulse/retention.ts` purge; `POST .../retention/purge` |
| GDPR: Export | `GET .../export?format=json` — full emails (body), signals, sentiments, health, summaries |
| GDPR: Erasure | `DELETE .../projects/:id/data` — removes all project data; keeps project record |
| Email masking | `config.mask_emails: true` → sender_email/sender_name masked in emails list |
| Performance: health cache | Redis cache 60s TTL for health; invalidation on recompute, worker, erasure |
| RBAC | `pulse:read` / `pulse:write` permissions; requirePermission middleware; GET=read, POST/PATCH/DELETE=write; editor=full, viewer=read-only |
| PII redaction | `config.redact_pii: true` → pre-storage redaction of body + subject via platform DLP (security/dlp.ts) |

---

---

## Phase 6: Multi-Source & Alerts

### ✅ Completed

| Item | Details |
|------|---------|
| Outlook connector | `apps/api/src/services/connectors/outlook.ts` — Microsoft Graph API; actions: `search` (OData `$search`/`$filter`), `get_message` (normalized subject/from/date/body/threadId/to), `send`; OAuth2 Azure AD scopes: `Mail.Read`, `Mail.Send`, `offline_access`; auto token refresh; testConnection via mailFolders/inbox |
| Outlook registered | `connectors/index.ts` — `['outlook', outlookConnector]` added to `builtInConnectors` map |
| Outlook ingestion | `pulse/ingest.ts` — `supportedConnectors = ['gmail', 'outlook']`; Outlook uses empty default query (returns recent inbox); folder configurable via `project.config.folder` |
| RED health alerts | `pulse/health-worker.ts` — before persisting score, reads previous score from DB; if new=`red` and previous≠`red`, sends branded HTML alert email via `sendNotificationEmail` to project owner; non-blocking (`.catch(() => {})`) |
| Alert email template | Inline red-themed HTML email with project name, score transition (e.g. Amber → Red), CTA button linking to project detail page (`APP_URL` env var, default `http://localhost:3001`) |
| Connectors route | `routes/pulse.ts` — `GET /v1/pulse/connectors/:type` replaces single `/connectors/gmail`; accepts `gmail`, `outlook`, or `all`; fetches multiple types in parallel |
| Ingest route fix | `routes/pulse.ts` — sync-fallback branch was missing `return c.json()`; fixed silent success |
| UI: Outlook support | `pulse/page.tsx` — email provider selector (Gmail/Outlook); fetches `/connectors/all`; per-type connector list; per-type search query default/placeholder; sends correct `connectorId` to API |
| UI: project list | `pulse/page.tsx` — shows connector type badge (Gmail/Outlook) on each project card |
| UI: project detail | `pulse/projects/[id]/page.tsx` — empty-state message shows correct provider name |

---

## Phase 7: Pulse Dashboard Builder (Session 3)

### ✅ Completed

| Item | Details |
|------|---------|
| DB: `pulse_dashboards` | `(id, project_id, user_id, name, status, created_at, updated_at)` — stores dashboard metadata |
| DB: `pulse_dashboard_components` | `(id, dashboard_id, project_id, type, x, y, w, h, title, prompt, config, last_result, last_run_at)` — stores components with position, prompt, and cached AI result |
| API: Dashboard CRUD | `GET/POST /v1/pulse/projects/:id/dashboards`, `GET/PATCH/DELETE .../dashboards/:dashId` |
| API: Component CRUD | `POST/PATCH/DELETE .../dashboards/:dashId/components/:compId` |
| API: Run component | `POST .../components/:compId/run` — gathers project context (signals, health, sentiment, email count), calls AI service, caches result in `last_result` |
| API: Run all | `POST .../dashboards/:dashId/run-all` — runs all components in parallel using `Promise.allSettled` |
| API: `gatherComponentContext()` | Queries `pulse_signals`, `pulse_health_scores`, `pulse_sentiments`, `pulse_emails`, `pulse_signals` (snippets) in parallel |
| AI Service: `/pulse/component/run` | New FastAPI endpoint — takes `prompt`, `component_type`, `project_name`, `context`; formats output per type; falls back to rule-based data when LLM unavailable |
| AI: KPI output | `{ value, label, unit?, trend: "up"|"down"|"neutral" }` |
| AI: Text output | `{ content }` — 2-4 paragraphs of analysis |
| AI: Table output | `{ columns[], rows[][] }` — max 20 rows |
| AI: Chart output | `{ chart_type, labels[], datasets[{ label, data[] }] }` |
| AI: Fallback | Rule-based fallback when LLM not configured — returns context-derived defaults |
| Web: Dashboard list | `/pulse/projects/[id]/dashboards` — list, create, delete dashboards |
| Web: Canvas editor | `/pulse/projects/[id]/dashboards/[dashId]` — full 3-panel editor |
| Canvas: Left panel | Component palette (KPI Tile, Insight Text, Table, Chart, Divider) — click to add |
| Canvas: Center | CSS Grid (12 cols × N rows × 80px/row) — each component positioned via `grid-column`/`grid-row`; component header with Run + Delete; body renders last_result |
| Canvas: Right inspector | Title, Prompt (textarea), Width/Height, Chart type selector, Save + Run buttons, prompt ideas |
| Canvas: KPI renderer | Big number + unit + trend arrow (TrendingUp/Down/Neutral icon) |
| Canvas: Text renderer | Paragraph whitespace-preserved text block |
| Canvas: Table renderer | HTML `<table>` with columns + rows |
| Canvas: Chart renderer | recharts BarChart/LineChart/AreaChart — auto-switches based on `chart_type` |
| Auto-refresh | 10-minute `setInterval` silently re-runs all components |
| "Dashboards" button | Project detail page header → navigates to dashboard list |
| Phase overview update | Phase 7 added to phase table |

### Component Types Supported
| Type | Purpose | Example Prompt |
|------|---------|----------------|
| KPI Tile | Single metric with trend | "Show the total escalation count" |
| Insight Text | AI-written analysis | "What risks should I be aware of?" |
| Table | Structured data | "List all signal types with counts" |
| Chart | Bar/Line/Area chart | "Show escalation vs appreciation chart" |
| Divider | Layout separator | (no prompt needed) |

---

## Phase 8: Notifications & Integrations (Session 4)

### ✅ Completed

| Item | Details |
|------|---------|
| Slack webhook notifier | `pulse/webhook-notifier.ts` — `sendSlackAlert` (Block Kit with action button); fires on RED health transition |
| Teams webhook notifier | `sendTeamsAlert` (MessageCard with themeColor + CTA); same file |
| Health worker: multi-channel | `health-worker.ts` now calls email + Slack + Teams in parallel on RED; reads `config.slack_webhook_url`, `config.teams_webhook_url` |
| Orbit workflow trigger | `health-worker.ts` reads `config.orbit_workflow_ids` (comma-separated); POSTs to `/v1/workflows/{id}/run` with `trigger: 'pulse_red_alert'` payload |
| `PulseProjectConfig` updated | Added `slack_webhook_url`, `teams_webhook_url`, `orbit_workflow_ids`, `alert_emails` fields |
| Email thread drill-down API | `GET /v1/pulse/projects/:id/emails/:emailId` — returns email body + signals + sentiment + thread context |
| Email drill-down UI | Project detail: email rows clickable → right slide-over panel with body, signals, sentiment delta, thread navigation |
| Custom signal rules DB | `pulse_custom_rules` table: `(id, project_id, user_id, name, signal_type, keywords JSON, regex, confidence, active)` |
| Custom rules API | `GET/POST/PATCH/DELETE /v1/pulse/projects/:id/rules` |
| `signal-extractor.ts` extended | Added `CustomRule` interface + `extractSignalsWithCustomRules(text, customRules[])` — merges built-in + custom |
| `signal-worker.ts` updated | Loads active custom rules from DB and passes to new extractor |
| Custom rules UI | "Custom signal rules" card on project detail: add form (name, type, keywords CSV, regex, confidence), toggle active, delete |
| Comparative dashboard | `/pulse/compare` page — project selector chips, summary table (health badge, score %, emails, signals, sentiment), health trend chart (multi-line recharts), signal breakdown bars |
| Compare button | Added to `/pulse` list page header |
| Webhook settings UI | Health thresholds card expanded: Slack URL, Teams URL, Orbit workflow IDs inputs; saved on "Save & recompute health" |

---

## Phase 6 Polish (Session 3)

### ✅ Completed

| Item | Details |
|------|---------|
| Ingest log API | `GET /v1/pulse/projects/:id/ingest-log` — returns last N runs from `pulse_email_ingest_log` (status, new_count, skipped_count, error_message, started_at, completed_at) |
| Ingest log UI | "Ingest history" card on project detail; status dot (green/amber/red), +N new / N skipped, timestamps, run duration |
| Pause/resume | Pause/Resume button in project detail header; toggles `project.status` between `active`/`paused` via `PATCH .../projects/:id`; badge shown when paused; stops auto-scheduler from queuing jobs |
| Risk count in stats | Stats grid expanded to 5 cards: Emails, Escalations, **Risks** (red), Appreciation, Avg sentiment |
| Alert email config | `alert_emails` field in health thresholds settings card; comma-separated list; saved to `project.config.alert_emails`; `health-worker.ts` now sends RED alert to owner + all configured recipients via `Promise.all` |
| JSX fix | Summaries ternary false-branch was missing closing `)` — fixed `))}`  → `))` + true closing braces; rewritten card for clarity |

---

## Quick Reference: Files Touched

| Phase | Files |
|-------|-------|
| 1 | `database.ts`, `pulse/projects.ts`, `pulse/ingest.ts`, `pulse/ingest-scheduler.ts`, `pulse/queue.ts`, `routes/pulse.ts`, `index.ts`, `layout.tsx`, `pulse/page.tsx`, `pulse/projects/[id]/page.tsx` |
| 2 | `database.ts`, `pulse/signal-extractor.ts`, `pulse/signal-worker.ts`, `pulse/queue.ts`, `routes/pulse.ts`, `pulse/projects/[id]/page.tsx`, `pulse_routes.py` |
| 3 | `database.ts`, `pulse/health-engine.ts`, `pulse/health-worker.ts`, `pulse/queue.ts`, `routes/pulse.ts`, `index.ts`, `pulse/page.tsx`, `pulse/projects/[id]/page.tsx` (health history chart) |
| 4 | `database.ts`, `pulse/summary.ts`, `pulse/summary-worker.ts`, `pulse/summary-scheduler.ts`, `pulse/export-pdf.ts`, `pulse/queue.ts`, `pulse_routes.py`, `routes/pulse.ts`, `index.ts`, `pulse/projects/[id]/page.tsx` |
| 5 | `services/rbac.ts`, `routes/pulse.ts`, `pulse/projects.ts`, `pulse/ingest.ts`, `pulse/retention.ts`, `08-IMPLEMENTATION-STATUS.md` |
| 6 | `connectors/outlook.ts` (new), `connectors/index.ts`, `pulse/ingest.ts`, `pulse/ingest-scheduler.ts`, `pulse/health-worker.ts`, `routes/pulse.ts`, `pulse/page.tsx`, `pulse/projects/[id]/page.tsx`, `08-IMPLEMENTATION-STATUS.md` |
| 6 (polish) | `routes/pulse.ts` (ingest-log endpoint), `pulse/health-worker.ts` (multi-recipient alerts), `pulse/projects/[id]/page.tsx` (ingest log UI, pause/resume, risk card, alert config, JSX fix) |
| 9 | `hooks/useApiToken.ts`, `apps/api/src/index.ts`, `pulse/command-center/page.tsx` |

---

## Phase 9: Bug Fixes & Infrastructure (Session 5, March 16 2026)

### ✅ Completed

| Item | Details |
|------|---------|
| JWT token caching | `apps/web/src/hooks/useApiToken.ts` — token stored in `sessionStorage` with 1-hour TTL, keyed by user email. Skips `POST /api/auth/token` call if a fresh cache entry exists. Prevents rate-limit exhaustion on page navigation. |
| 429 auto-retry | `useApiToken.ts` — when the token endpoint returns HTTP 429, waits 2 seconds then retries once. Prevents permanent spinner if server is momentarily overloaded. |
| Session cache clear on sign-out | `useApiToken.ts` — `clearCachedToken()` called when session becomes `unauthenticated`, ensuring a stale cached token is never used after logout. |
| Rate limit raised to 500/min | `apps/api/src/index.ts` — `rateLimit(100, 60000)` → `rateLimit(500, 60000)`. Old 100 req/min global bucket (keyed by IP, defaulting to `127.0.0.1` in dev) was shared across all browser API calls, easily exhausted in local development. |
| Command Center re-render loop fix | `apps/web/src/app/(app)/pulse/command-center/page.tsx` — `useCallback` was capturing the whole `api` object (new reference every render) in its dep array. Replaced with `const { get, post, isReady } = useApi()` — these are stable references from a `useMemo` inside `useApi` that never change. Stops the `fetchData` recreation → effect re-run → `setLoading(true)` → re-render infinite loop that caused visible page blinking. |

### Root Cause Analysis

**Infinite spinner on Pulse pages:**
```
NextAuth session → useApiToken.getToken()
    → POST /api-backend/api/auth/token   (proxied via Next.js rewrite)
    → 429 Too many requests              (100 req/min limit exhausted by 127.0.0.1)
    → token stays null
    → api.isReady = false
    → useEffect gate never opens
    → loading spinner never stops
```

**Command Center blinking:**
```
render() → api = { get, post, ... }  (new object literal every render)
         → fetchData = useCallback(fn, [api])  (new function every render)
         → useEffect([isReady, fetchData])  fires every render
         → setLoading(true)  triggers re-render
         → repeat from top  (≈ infinite)
```

---

## How to Update This Document

1. When a phase item is completed, move it from **Pending** to **Completed**.
2. When starting a new phase, add items to **Pending** from the phase design doc.
3. Update the Phase Overview table status (✅ Complete / 🟡 In Progress / ⏳ Pending).
4. Bump **Last Updated** date.
