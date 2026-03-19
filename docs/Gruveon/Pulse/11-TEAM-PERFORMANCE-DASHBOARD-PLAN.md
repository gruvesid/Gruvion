# Pulse — Team Performance Dashboard
## Implementation Plan (Phase-wise)

> **Goal:** Surface per-developer performance metrics (appreciation, escalation, delays, client sentiment) derived from ingested emails, so managers can objectively assess team health on any Pulse project.

---

## Background & Problem Statement

The current Pulse system tracks account health at the **project level** — it tells you *"Kia Automotive is at RED risk"* but not *"which team member's emails triggered that risk"*.

A developer performance layer solves:
- **Accountability** — who is generating escalations vs appreciation?
- **Early intervention** — catch a team member sliding before the client escalates to leadership
- **Performance reviews** — objective signal data instead of subjective gut feel
- **Workload visibility** — is one person handling 80% of client emails?

---

## Data Already Available (No New Ingestion Needed)

| Data Point | Source Table / Column |
|---|---|
| Escalation signals | `pulse_signals.signal_type = 'escalation'` |
| Appreciation signals | `pulse_signals.signal_type = 'appreciation'` |
| Risk signals (delay, budget) | `pulse_signals.signal_type = 'risk'` |
| Sentiment per email | `pulse_sentiments.score`, `.label`, `.velocity_delta` |
| LLM intent per email | `pulse_emails.llm_intent`, `.llm_reason`, `.llm_confidence` |
| Sender name/email | `pulse_emails.sender_name`, `.sender_email` |
| Recipients | `pulse_emails.to_recipients` |
| Email subject + body | `pulse_emails.subject`, `.body_plain` |
| Team members configured | `pulse_projects.config.team_members` |
| Signal subtype (e.g. delay, blocked) | `pulse_signals.subtype` |

---

## Phase 1 — Per-Member Signal Summary (Project Page Tab)
**Effort:** Small | **Value:** High | **Timeline:** 1–2 days

### What Gets Built
A **"Team"** tab on the existing `/pulse/projects/[id]` page showing a simple scorecard table per configured team member.

### Features
- Signal count table: Member | Emails | Escalations | Appreciations | Risks | Sentiment | Score
- Performance score formula:
  ```
  score = 100
        + (appreciations × 10)
        - (escalations × 15)
        - (risk_signals × 8)
        + (avg_sentiment × 10)
  clamped to 0–100
  ```
- Color-coded score badge: GREEN (≥70) / AMBER (40–69) / RED (<40)
- "No data" state when team_members not configured (prompts to add in Step 1)

### Backend Changes
- New API endpoint: `GET /v1/pulse/projects/:id/team-performance`
- SQL query: join `pulse_emails` → `pulse_signals` → `pulse_sentiments`, group by which team member name appears in `sender_name`, `to_recipients`, or `body_plain`
- Returns array: `[{ member, emailCount, escalations, appreciations, risks, avgSentiment, score }]`

### Frontend Changes
- Add `TeamPerformanceTab` component to project page
- Add "Team" tab pill alongside existing tabs (Emails, Signals, Health, etc.)
- Simple table with score badges — no charts yet

### DB Changes
None — reads from existing tables.

---

## Phase 2 — Developer Scorecard & Drill-Down
**Effort:** Medium | **Value:** High | **Timeline:** 2–3 days

### What Gets Built
A dedicated **`/pulse/projects/[id]/team/[memberName]`** page showing a full scorecard for one developer with email drill-down.

### Features
- Summary cards: Total emails, Escalation rate %, Appreciation rate %, Avg sentiment, Score trend
- **Trend chart** — score over last 30 days (line chart)
- **Email list** — all emails referencing this member, with signal badges
- **Signal breakdown** — pie chart: escalation vs appreciation vs risk vs neutral
- **Top risk subjects** — most escalated email subjects
- **LLM reasoning samples** — show 3 most recent LLM intent classifications for context
- "View full email" from the member page (reuses existing full-email modal)

### Backend Changes
- New endpoint: `GET /v1/pulse/projects/:id/team/:member/emails` — paginated email list for one member
- New endpoint: `GET /v1/pulse/projects/:id/team/:member/trend` — daily score aggregation over N days
- Extend team-performance endpoint to return `top_subjects` and `signal_breakdown`

### Frontend Changes
- New page: `apps/web/src/app/(app)/pulse/projects/[id]/team/[member]/page.tsx`
- Score trend line chart (reuses existing chart components)
- Signal breakdown doughnut chart
- Paginated email table with expand-to-details (reuses existing signal row component)

### DB Changes
None — reads from existing tables.

---

## Phase 3 — Cross-Project Developer View
**Effort:** Medium | **Value:** Very High | **Timeline:** 2–3 days

### What Gets Built
A **`/pulse/team`** page (top-level, not project-specific) showing how each team member is performing **across all projects**.

### Features
- Global leaderboard table: Member | Projects | Total Escalations | Total Appreciations | Global Score
- Filter by date range (last 7 / 30 / 90 days)
- Click any member → drill-down showing per-project breakdown
- **"Hotspot" alert** — highlight if a member has RED score on 2+ projects simultaneously
- Export as CSV

### Backend Changes
- New endpoint: `GET /v1/pulse/team-performance` (no project scope)
- Aggregates across all projects the user owns
- Groups by member name across all `pulse_emails` for the user

### Frontend Changes
- New page: `apps/web/src/app/(app)/pulse/team/page.tsx`
- Add "Team" link to Pulse sidebar navigation
- Global leaderboard table with sorting
- Per-member modal showing project-by-project breakdown

### DB Changes
None — reads from existing tables.

---

## Phase 4 — AI-Powered Performance Insights
**Effort:** Medium-Large | **Value:** Very High | **Timeline:** 3–4 days

### What Gets Built
LLM-generated **written assessment** per developer — a short paragraph summarizing performance, flagging patterns, and suggesting actions.

### Features
- **Auto-generated summary** per member: "Maneet has 3 escalations this month, mostly around delivery delays on the Kia account. Client tone has been improving over the last 2 weeks."
- **Pattern detection**: repeated escalation subtypes (always 'delay'? always 'blocked'?)
- **Recommendation**: "Consider assigning Maneet a delivery checklist for the next sprint"
- Regenerate on demand (button)
- Stored in DB, not regenerated on every page load

### Backend Changes
- New service: `apps/api/src/services/pulse/team-insights.ts`
  - Collects signal summary for a member
  - Calls LLM (via existing `getDefaultLLMConfig`) with structured prompt
  - Stores result in new `pulse_team_insights` table
- New DB table: `pulse_team_insights (id, project_id, user_id, member_name, summary, patterns, recommendation, generated_at)`
- New endpoints:
  - `POST /v1/pulse/projects/:id/team/:member/insights` — generate/regenerate
  - `GET /v1/pulse/projects/:id/team/:member/insights` — fetch latest

### Frontend Changes
- AI insights card on Phase 2 member page (blue bordered box, similar to LLM analysis in signals)
- "Regenerate insights" button
- Show patterns as bullet list, recommendation as highlighted callout

### DB Changes
```sql
CREATE TABLE IF NOT EXISTS pulse_team_insights (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  member_name TEXT NOT NULL,
  summary TEXT,
  patterns TEXT,         -- JSON array of detected patterns
  recommendation TEXT,
  generated_at TEXT,
  FOREIGN KEY (project_id) REFERENCES pulse_projects(id) ON DELETE CASCADE
);
```

---

## Phase 5 — Manager Alerts & Notifications
**Effort:** Small | **Value:** High | **Timeline:** 1 day

### What Gets Built
Automatic alerts when a team member's performance score drops below a threshold.

### Features
- Configurable threshold per project: "Alert me if any team member drops below score 50"
- Alert channels: Email (SMTP), Slack webhook, Teams webhook (all already implemented in Pulse)
- Alert message: "⚠️ Maneet's performance score on Kia Automotive dropped to 38 (RED). 2 new escalations this week."
- Triggered after each signal re-extraction run
- Stored in `pulse_email_ingest_log` style table to avoid duplicate alerts

### Backend Changes
- Extend `health-worker.ts` (already runs after signal extraction) to check team member scores
- Reuse existing `webhook-notifier.ts` and SMTP notification code
- Add `team_alert_threshold` to project config (default: 40)

### Frontend Changes
- Add "Team alert threshold" input in project settings (alongside existing health thresholds)
- Show last alert timestamp per member on Phase 2 scorecard

### DB Changes
None beyond project config field.

---

## Summary Table

| Phase | Feature | Effort | DB Changes | New Files |
|---|---|---|---|---|
| 1 | Per-member summary tab on project page | Small | None | 1 component + 1 API endpoint |
| 2 | Developer scorecard + email drill-down | Medium | None | 1 new page + 2 endpoints |
| 3 | Cross-project global leaderboard | Medium | None | 1 new page + 1 endpoint |
| 4 | AI-generated performance insights | Medium-Large | 1 new table | 1 service + 1 page + 2 endpoints |
| 5 | Manager alerts when score drops | Small | None (config field only) | Extend health-worker |

---

## Recommended Build Order

```
Phase 1 → Phase 2 → Phase 5 → Phase 3 → Phase 4
```

**Rationale:**
- Phase 1 + 2 deliver immediate value and validate the scoring formula with real data
- Phase 5 is small and adds manager notification without needing Phase 3/4
- Phase 3 (cross-project) only makes sense once per-project data is solid
- Phase 4 (AI insights) is the "wow factor" — best saved for when core data is proven

---

## Key Design Decisions

### How to match emails to team members
An email is attributed to a team member if their name appears in:
1. `sender_name` — they sent the email
2. `to_recipients` — they received it
3. `body_plain` — they are mentioned in the email body

This means one email can be attributed to multiple members (e.g. "Maneet and Manish please review this critical issue").

### Performance score formula (Phase 1)
```
raw_score = 100
          + (appreciation_count × 10)
          - (escalation_count × 15)
          - (risk_count × 8)
          + (avg_sentiment_score × 10)   // sentiment is -1 to +1, so ±10 pts

final_score = clamp(raw_score, 0, 100)

band:
  GREEN  = score ≥ 70
  AMBER  = score 40–69
  RED    = score < 40
```

### Handling members with no emails
If a configured team member has zero emails referencing them, show them in the table with all zeros — this itself is useful information (are they not communicating with this client at all?).

---

*Document created: 2026-03-18*
*Status: Planning — Phase 1 ready to implement*
