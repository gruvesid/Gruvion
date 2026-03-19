# Gruveon Pulse — Phase 9–12 Implementation Plan

> **Created:** March 16, 2026
> **Purpose:** Step-by-step plan to build the next wave of Pulse features for revenue/account managers.
> **Approach:** Smallest DB footprint first, biggest AM value first.

---

## Strategy & Order

```
Phase 9A  →  Phase 9B  →  Phase 9C  →  Phase 9D  →  Phase 10A  →  Phase 10B  →  Phase 10C
 (Pure UI    (2 new       (Small DB     (Connectors   (Jobs &      (AI/RAG)     (CRM)
  + 1 API)    tables)      flags)        + modal)      Email)
```

**Guiding principles:**
1. No breaking changes to existing tables or routes
2. Every feature works without Redis (inline fallback)
3. Each phase is independently shippable
4. Backend first, then UI — so API is testable via curl before UI

---

## Phase 9A — Immediate Wins (0–1 new tables)

### Feature 1: Multi-Account Command Center

**Value:** Morning overview — ALL accounts sorted RED → AMBER → GREEN, then Tier 1 → 2 → 3

**Backend:** No new DB. One new endpoint aggregating existing data.

```
GET /v1/pulse/command-center
Returns:
{
  summary: { red: 2, amber: 3, green: 8, total: 13 },
  accounts: [
    {
      id, name, clientName, priority, connectorId,
      health: { score, scoreNumeric },
      stats: { emailCount, escalations, risks, appreciation },
      lastIngestedAt,
      trend: 'improving' | 'worsening' | 'stable'  // compare last 2 health scores
    }
  ]
}
```

**Sorting logic (server-side):**
1. RED first, then AMBER, then GREEN
2. Within same health: tier1 > tier2 > tier3
3. Within same tier: most recent escalation first

**Frontend:** New page `/pulse/command-center/page.tsx`
- Header: summary row (X🔴 RED · Y🟡 AMBER · Z🟢 GREEN · N total)
- Filter bar: health filter chips, priority filter, search by client name
- Account grid (3-col on desktop, 1-col on mobile):
  - Each card: health dot (animated pulse if RED), client name, project name, priority badge
  - Signal counts: escalations (red), risks (amber), appreciation (green)
  - Last ingested badge, trend arrow (↑↓→)
  - Quick actions: Ingest · View · Generate Summary
- Empty state with "Create your first project" CTA

**Nav:** Add "Command Center" link to sidebar under Pulse

---

### Feature 2: Signal Trend by Type

**Value:** Visual of "is this account getting worse?" — escalations over time, not just sentiment

**Backend:** One new endpoint.

```
GET /v1/pulse/projects/:id/signal-trend?days=30
Returns:
{
  data: [
    { date: "2026-03-01", escalation: 3, risk: 1, appreciation: 2 },
    ...
  ],
  totals: { escalation: 14, risk: 4, appreciation: 7 }
}
```

SQL: GROUP BY DATE(ps.created_at), ps.signal_type on pulse_signals table.

**Frontend:** Replace or extend the existing sentiment trend chart section on project detail.
- New tab group: "Sentiment" | "Signals by type"
- Stacked bar chart (Recharts BarChart) — escalation (red), risk (amber), appreciation (green)
- Shows 30 days by default
- Immediately visible whether escalations are clustered or spread

---

## Phase 9B — Action Intelligence (2 new tables)

### Feature 3: Action Items Tracker

**Value:** Close the loop on AI `suggestedActions` — convert them into checkboxes with owner + due date

**New DB table:**
```sql
CREATE TABLE IF NOT EXISTS pulse_action_items (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES pulse_projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  summary_id TEXT,  -- nullable — link to originating executive summary
  title TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'open',  -- open | in_progress | done | dismissed
  priority TEXT NOT NULL DEFAULT 'medium',  -- high | medium | low
  due_date TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

**New API routes:**
```
GET    /v1/pulse/projects/:id/actions           → list (filter: status)
POST   /v1/pulse/projects/:id/actions           → create
PATCH  /v1/pulse/projects/:id/actions/:actionId → update (status, notes, due_date)
DELETE /v1/pulse/projects/:id/actions/:actionId → delete
POST   /v1/pulse/projects/:id/actions/from-summary/:summaryId → auto-create from suggestedActions[]
```

**Frontend changes on `/pulse/projects/[id]`:**
- New "Action items" card between Summaries and Custom Rules
- Kanban-style or simple list (open / in_progress / done columns)
- "Create from summary" button on each executive summary card — auto-imports `suggestedActions`
- Each item: title, priority badge, due date picker, status dropdown, notes, delete

**Command center integration:** Show open action count on each account card ("3 open actions")

---

### Feature 4: Contact-Level View

**Value:** See if it's always the same person escalating — per-sender health

**Backend:** No new table. New endpoint with SQL aggregation.

```
GET /v1/pulse/projects/:id/contacts
Returns:
{
  contacts: [
    {
      senderEmail: "angry@client.com",
      senderName: "John Angry",
      emailCount: 15,
      escalations: 8,
      risks: 3,
      appreciation: 0,
      avgSentiment: -0.6,
      lastEmailAt: "2026-03-15T...",
      riskLevel: 'high' | 'medium' | 'low'   // derived
    }
  ]
}
```

SQL: JOIN pulse_emails → pulse_signals, GROUP BY sender_email.

**Frontend:** New collapsible "Contacts" card on project detail (after KPI stats)
- Table sorted by escalation count desc
- Risk level badge per contact (red/amber/green)
- Click to filter the emails list below by that sender
- Shows "Top escalator" callout if one sender has > 50% of all escalations

---

## Phase 9C — Engagement Quality (small DB additions)

### Feature 5: Manual Notes on Signals & Emails

**Value:** "I called them, resolved" — institutional memory on specific signals

**New DB table:**
```sql
CREATE TABLE IF NOT EXISTS pulse_notes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES pulse_projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,  -- 'email' | 'signal' | 'project'
  entity_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pulse_notes_entity ON pulse_notes(entity_type, entity_id);
```

**New API routes:**
```
GET    /v1/pulse/projects/:id/notes?entity_type=&entity_id=  → list notes
POST   /v1/pulse/projects/:id/notes                          → add note
PATCH  /v1/pulse/projects/:id/notes/:noteId                  → edit note
DELETE /v1/pulse/projects/:id/notes/:noteId                  → delete note
```

**Frontend:**
- "Add note" button on each email row (hover state) → inline textarea
- "Add note" on each signal in the recent signals card
- Notes shown as thread below signal/email
- Project-level notes shown at top of project detail

---

### Feature 6: Signal Feedback / Calibration

**Value:** Mark a signal as false positive → improve rule accuracy

**DB change:** Add column to existing table (no new table):
```sql
ALTER TABLE pulse_signals ADD COLUMN feedback TEXT;
-- values: null | 'correct' | 'false_positive' | 'missed'
ALTER TABLE pulse_signals ADD COLUMN feedback_at TEXT;
ALTER TABLE pulse_signals ADD COLUMN feedback_by TEXT;
```

**New API routes:**
```
PATCH /v1/pulse/projects/:id/signals/:signalId/feedback
Body: { feedback: 'correct' | 'false_positive' | 'missed', notes?: string }
GET   /v1/pulse/projects/:id/signals/feedback-stats
Returns: { correct: N, false_positive: N, accuracy_rate: 0.87 }
```

**Frontend:**
- Thumbs up / thumbs down icons on each signal in the email drill-down panel
- Feedback summary in the Custom Signal Rules card ("87% accuracy based on your feedback")
- Red-flagged false positives shown in custom rules to guide refinement

---

### Feature 7: Competitor Mention Detection

**Value:** Early churn warning — client mentioning a competitor by name

**No new table.** Config stored in project config JSON.

**New project config fields:**
```json
{
  "competitor_names": ["Salesforce", "HubSpot", "Zoho"],
  "competitor_signal_enabled": true
}
```

**Backend changes:**
- `signal-extractor.ts`: check `project.config.competitor_names` list against email body/subject
- On match: create signal `{ signal_type: 'risk', subtype: 'competitor_mention', snippet: "..." }`
- Re-extraction picks this up automatically

**Frontend:**
- New field in Project Info card (edit mode): "Competitor names to watch" — tag input
- Competitor signals shown with special badge in recent signals
- Command center: competitor mention count shown on account card

---

## Phase 9D — Communication (no new DB tables)

### Feature 8: Email Reply from Pulse

**Value:** Respond to escalations without leaving Pulse

**Backend:** New endpoint using existing connector infrastructure.

```
POST /v1/pulse/projects/:id/emails/:emailId/reply
Body: { body: string, subject?: string }
Action: calls executeConnectorAction(connectorInstanceId, 'send', { to, subject, body, replyTo: threadId })
Returns: { sent: true, messageId: string }
```

Gmail connector already has a `send` action. Outlook connector needs a `reply` action added.

**Frontend:**
- "Reply" button in email detail slide panel
- Expandable compose area with: pre-filled subject (Re: original), body textarea, character count
- Sent confirmation with timestamp
- Replied emails show a "✓ Replied" badge in the email list

---

## Phase 10A — Automation & Scale

### Feature 9: SLA / Response-Time Tracker

**Value:** Alert when a client email has no reply for X hours — prevent relationship damage

**New DB table:**
```sql
CREATE TABLE IF NOT EXISTS pulse_sla_rules (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES pulse_projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  signal_type TEXT,         -- null = all emails, or 'escalation', 'risk'
  max_hours INTEGER NOT NULL DEFAULT 24,
  alert_email TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

-- Track reply status
ALTER TABLE pulse_emails ADD COLUMN replied_at TEXT;
ALTER TABLE pulse_emails ADD COLUMN reply_message_id TEXT;
```

**Background job:** New `sla-worker.ts`
- Runs every 30 min (cron)
- Finds emails older than `max_hours` without `replied_at`
- For escalation-priority SLAs: checks emails with matched signal types
- Sends email alert: "⚠️ 3 emails from [client] haven't been replied to in 24h"

**Frontend:**
- New "SLA Rules" section in Health Thresholds card
- Per-project configurable: response window (hours), apply to: all / escalations only
- Emails list shows overdue badge (red clock icon) for unreplied emails past SLA

---

### Feature 10: Weekly Digest Email

**Value:** Proactive awareness — HTML summary every Monday morning

**No new table.** Uses existing `pulse_executive_summaries` + health data.

**New scheduler job:** `digest-scheduler.ts` (runs Mondays 8am)
```
For each active project:
  1. Get latest health score
  2. Get top 5 signals from last 7 days
  3. Get open action items count
  4. Get suggested actions from latest summary
  5. Send HTML digest email to config.alert_emails + monitoring_email
```

**HTML email template:**
```
Subject: 📊 Weekly Pulse Digest — [N] accounts need attention

RED ACCOUNTS (N):
  • Acme Corp — 8 escalations, -0.6 sentiment → [View Account]

AMBER ACCOUNTS (N):
  • GlobalCo — 3 escalations, 0.1 sentiment → [View Account]

GREEN ACCOUNTS (N): Acme, GlobalCo, ...

TOP RISK SIGNALS THIS WEEK:
  • "urgent delivery issue" — Acme Corp (Mon Mar 10)
  • "evaluating alternatives" — GlobalCo (Wed Mar 12)

OPEN ACTION ITEMS: 7 total (3 overdue)

---
Sent by Gruveon Pulse · Unsubscribe
```

**Frontend:** New toggle in project settings: "Include in weekly digest" (default: on)

---

## Phase 10B — Advanced Intelligence

### Feature 11: "Ask AI About This Account" — RAG Chat

**Value:** Natural language queries over ingested emails — "What did they say about the renewal?"

**AI Service:** New endpoint `POST /pulse/chat`
```python
Body: { project_id, user_id, message, history: [] }
Process:
  1. Embed the user message
  2. Vector search over Qdrant (use pulse project's email embeddings namespace)
  3. Retrieve top-K relevant email snippets
  4. Build prompt: context = retrieved snippets + signal summary
  5. LLM call with context + conversation history
Returns: { answer: string, sources: [{ emailId, subject, snippet }] }
```

**Backend indexing:** New endpoint `POST /v1/pulse/projects/:id/index` — embeds all email bodies into Qdrant with `project_id` as namespace.

**Frontend:** Chat panel on project detail page
- Floating chat button (bottom right of project page)
- Slide panel with message history
- Suggested starter questions: "What are the top concerns?", "Any renewal discussions?", "Show escalation pattern"
- Source citations below each AI answer (clickable → opens email)

---

## Phase 10C — CRM Integration

### Feature 12: CRM Push (Salesforce / HubSpot)

**Value:** Sync signals to CRM as activity notes — no manual data entry

**Backend:** New endpoint + connector extension
```
POST /v1/pulse/projects/:id/signals/:signalId/push-to-crm
Body: { crmType: 'salesforce' | 'hubspot', recordId: string }
Action: calls executeConnectorAction(crmInstanceId, 'create_activity', { ... })
```

**Frontend:**
- "Push to Salesforce" button on signal cards (if Salesforce connector configured)
- Project settings: link this Pulse project to a Salesforce Account ID
- Shows "Pushed ✓" badge on synced signals

---

## Implementation Checklist (Full)

| # | Feature | Phase | DB changes | API changes | Frontend | Priority |
|---|---------|-------|-----------|-------------|---------|---------|
| 1 | Multi-account command center | 9A | None | 1 new endpoint | New page | 🔴 High |
| 2 | Signal trend by type | 9A | None | 1 new endpoint | New chart section | 🔴 High |
| 3 | Action items tracker | 9B | 1 new table | 5 new endpoints | New card + kanban | 🔴 High |
| 4 | Contact-level view | 9B | None | 1 new endpoint | New collapsible card | 🔴 High |
| 5 | Manual notes | 9C | 1 new table | 4 new endpoints | Inline notes UI | 🟡 Medium |
| 6 | Signal feedback | 9C | 3 new columns | 2 new endpoints | Thumbs up/down | 🟡 Medium |
| 7 | Competitor detection | 9C | None (config) | 0 new endpoints | Config UI | 🟡 Medium |
| 8 | Email reply | 9D | None | 1 new endpoint | Compose modal | 🟡 Medium |
| 9 | SLA tracker | 10A | 1 new table + 2 cols | Background job | SLA rules UI | 🟡 Medium |
| 10 | Weekly digest | 10A | None | Scheduler job | Toggle setting | 🟡 Medium |
| 11 | AI chat (RAG) | 10B | None (Qdrant) | AI service endpoint | Chat panel | 🟢 Nice |
| 12 | CRM push | 10C | None | CRM connector ext. | Push button | 🟢 Nice |

---

## Recommended Implementation Order (Optimal)

```
Day 1:  Phase 9A — Command center + Signal trend by type
         → Immediate AM value, no DB migrations, safe to ship
Day 2:  Phase 9B — Action items tracker (DB + API + UI)
         → Closes the "insight → action" gap
Day 3:  Phase 9B — Contact-level view (API + UI)
         → No DB, just SQL query + new card
Day 4:  Phase 9C — Notes + Signal feedback + Competitor detection
         → Three small features, can be done same day
Day 5:  Phase 9D — Email reply from Pulse
         → Uses existing connector infrastructure
Day 6-7: Phase 10A — SLA tracker + Weekly digest
         → Background jobs, more complex
Day 8+:  Phase 10B/10C — AI chat + CRM push
         → Most complex, tackle last
```

---

## Files That Will Be Created/Modified

### New files (backend)
- `apps/api/src/routes/pulse.ts` — add new endpoints (command center, signal-trend, actions, contacts, notes, feedback, reply)
- `apps/api/src/services/database.ts` — 2 new tables (action_items, notes), 3 new columns (signal feedback, email replied_at)
- `apps/api/src/services/pulse/sla-worker.ts` — SLA background job
- `apps/api/src/services/pulse/digest-scheduler.ts` — weekly digest emails

### New files (frontend)
- `apps/web/src/app/(app)/pulse/command-center/page.tsx`
- `apps/web/src/app/(app)/pulse/command-center/CommandCenter.tsx`

### Modified files (frontend)
- `apps/web/src/app/(app)/pulse/projects/[id]/page.tsx` — add: contacts card, signal trend chart, action items card, notes, feedback, reply modal
- `apps/web/src/app/(app)/layout.tsx` or sidebar — add Command Center nav link

### New files (AI service, Phase 10B)
- `apps/ai-service/app/api/pulse_chat_routes.py`

---

## Status Tracker

| Phase | Feature | Status |
|-------|---------|--------|
| 9A | Multi-account command center | ✅ Done (March 16, 2026) |
| 9A | Signal trend by type | ✅ Done (March 16, 2026) |
| 9B | Action items tracker | ✅ Done (March 16, 2026) |
| 9B | Contact-level view | ✅ Done (March 16, 2026) |
| 9C | Manual notes | ✅ Done — DB + API (March 16, 2026) |
| 9C | Signal feedback | ✅ Done (March 16, 2026) |
| 9C | Competitor detection | ✅ Done (March 16, 2026) |
| 9D | Email reply | ✅ Done (March 16, 2026) |
| 10A | SLA tracker | ⏳ Pending |
| 10A | Weekly digest | ⏳ Pending |
| 10B | AI chat (RAG) | ⏳ Pending |
| 10C | CRM push | ⏳ Pending |
