# Phase 4: Executive Summaries & Dashboard

> **Duration:** 2–3 weeks  
> **Status:** Planned  
> **Prerequisites:** Phase 3 (health scores)

---

## 1. Scope

- LLM-generated executive summaries (weekly)
- Dashboard UI: project list, health, trends, signals
- Export / Share
- Scheduled summary generation

---

## 2. Executive Summary Generation

### 2.1 Prompt Structure

**Input to LLM:**
- Project name
- Period (e.g. last 7 days)
- Aggregated signals (counts by type)
- Sentiment trend
- Health score and factors
- Top 5 escalation snippets
- Sample appreciation snippets

**Output:**
- `summary_text`: 2–4 paragraph executive summary
- `risk_themes`: Array of strings
- `suggested_actions`: Array of strings

**Example (PRD):**
> Project shows increasing escalation frequency over last 5 days with recurring dependency blockers. Sentiment trend declining. Recommend intervention.

### 2.2 Summary Worker

**Queue:** `pulse-summaries`

**Trigger:** Weekly (configurable per project) or on-demand

**Flow:**
1. Load project + signals + sentiments + health for period
2. Build prompt
3. Call AI Service LLM
4. Parse structured output
5. Insert `pulse_executive_summaries`

### 2.3 AI Service Endpoint

- `POST /pulse/generate-summary` — Input: project_id, period_start, period_end; Output: summary JSON

---

## 3. Dashboard UI

### 3.1 Pages

| Route | Purpose |
|-------|---------|
| `/pulse` | Project list with health status |
| `/pulse/projects/:id` | Project detail: health, signals, sentiment trend, summary |
| `/pulse/projects/:id/export` | Export CSV/PDF |

### 3.2 Components

- **Project list table:** Name, Health (🟢🟠🔴), Trend, Escalation count, Sentiment trend, Appreciation count
- **Project detail:** Health score, factor breakdown, sentiment graph (Recharts), top risk keywords, latest summary
- **Export:** CSV (signals, emails metadata), PDF (summary + health)

### 3.3 API Endpoints

| Endpoint | Purpose |
|----------|---------|
| `GET /v1/pulse/dashboard` | Aggregated view: projects + latest health + counts |
| `GET /v1/pulse/projects/:id/detail` | Full project detail for detail page |
| `GET /v1/pulse/projects/:id/export` | Generate export (CSV/PDF) |
| `POST /v1/pulse/projects/:id/summaries/generate` | Trigger summary generation |

---

## 4. Files to Create/Modify

| File | Action |
|------|--------|
| `apps/web/src/app/(app)/pulse/page.tsx` | Dashboard page |
| `apps/web/src/app/(app)/pulse/projects/[id]/page.tsx` | Project detail |
| `apps/web/src/components/pulse/ProjectList.tsx` | Project list table |
| `apps/web/src/components/pulse/HealthBadge.tsx` | Health indicator |
| `apps/web/src/components/pulse/SentimentChart.tsx` | Sentiment trend chart |
| `apps/web/src/components/pulse/ExecutiveSummary.tsx` | Summary display |
| `apps/ai-service/app/services/pulse_summary.py` | Summary generation |
| `apps/api/src/services/pulse/summary-worker.ts` | BullMQ worker |

---

## 5. Dashboard Requirements (PRD)

- Project list with health status
- Trend indicator
- Escalation count
- Sentiment trend graph
- Top risk keywords
- Appreciation count
- Export / Share option

---

## 6. Testing

- Unit: Summary prompt → mock LLM → parse output
- Integration: Generate summary → store → API returns
- E2E: Navigate dashboard, view project, trigger export

---

## 7. Acceptance Criteria

- [ ] Weekly summaries generated for active projects
- [ ] Dashboard shows project list with health, trends, counts
- [ ] Project detail shows sentiment graph, top risks, summary
- [ ] Export produces valid CSV and PDF
