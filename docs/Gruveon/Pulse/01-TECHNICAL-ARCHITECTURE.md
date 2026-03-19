# Gruveon Pulse — Technical Architecture

> **Version:** 1.0  
> **Date:** March 2026  
> **Status:** Design Document  
> **Related:** [Gruveon_Pulse_PRD.md](./Gruveon_Pulse_PRD.md) | [README.md](./README.md)

---

## 1. Executive Summary

Gruveon Pulse is an **AI-powered project signal intelligence engine** that sits beneath Orbit in the Gruveon Solar System. It continuously monitors communication streams (starting with email) to detect revenue risk, escalation signals, sentiment shifts, and performance indicators. Pulse integrates with the platform's Connectors Hub, Event Bus, and AI Service to deliver enterprise-grade monitoring without requiring behavioral change from project teams.

---

## 2. System Context

### 2.1 Positioning in Gruveon Platform

```
                    ☀️ GRUVEON (Sun)
                           │
        ┌──────────────────┼──────────────────┐
        │           ⚡ ENERGY CORE             │
        │   Connectors Hub · Event Bus · Job Queue · AI Service
        └──────────────────┼──────────────────┘
                           │
    ┌──────────┬───────────┼───────────┬──────────┐
    │  Orbit   │  Pulse    │  Sense    │  Shift   │
    │ Workflow │ Monitor   │ Analytics │ Migration│
    │ RAG      │ Signals   │ Reports   │          │
    └──────────┴───────────┴───────────┴──────────┘
```

**Pulse** consumes the same **Connectors Hub** (Gmail, Outlook) that Orbit uses for indexing. It adds:
- Dedicated **monitoring email** configuration (projects@company.com)
- **Passive ingestion** (polling or push via webhook)
- **Signal extraction** and **risk engine** (rule + LLM hybrid)
- **Health scoring** and **executive summaries**

### 2.2 Data Flow Overview

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────────┐
│  Gmail/Outlook  │───►│  Ingestion Svc   │───►│  pulse_emails       │
│  (Connector)    │    │  (API + Queue)   │    │  pulse_projects     │
└─────────────────┘    └──────────────────┘    └──────────┬──────────┘
                                                          │
        ┌─────────────────────────────────────────────────┼─────────────────────┐
        │                                                 ▼                     │
        │  ┌──────────────────┐    ┌──────────────────────────────────────┐   │
        │  │  Signal Engine   │───►│  pulse_signals  ·  pulse_sentiments  │   │
        │  │  (Rule + LLM)    │    └──────────────────────────────────────┘   │
        │  └──────────────────┘                       │                        │
        │                                             ▼                        │
        │  ┌──────────────────┐    ┌──────────────────────────────────────┐   │
        │  │  Risk Engine     │───►│  pulse_health_scores                  │   │
        │  │  (Trend-based)   │    │  pulse_executive_summaries            │   │
        │  └──────────────────┘    └──────────────────────────────────────┘   │
        │                                             │                        │
        └─────────────────────────────────────────────┼────────────────────────┘
                                                      ▼
                                             ┌─────────────────┐
                                             │  Dashboard      │
                                             │  (Web UI)       │
                                             └─────────────────┘
```

---

## 3. Component Architecture

### 3.1 Service Layer

| Component | Technology | Responsibility |
|-----------|------------|----------------|
| **API Gateway** | Hono (Node.js) | Pulse routes (`/v1/pulse/*`), auth, RBAC |
| **Pulse Ingestion** | API + BullMQ | Poll Gmail/Outlook via connector; queue jobs |
| **Pulse Worker** | Node.js (BullMQ worker) | Dequeue, parse, persist, enqueue signal extraction |
| **Signal Engine** | Python FastAPI (ai-service) | Rule-based + LLM signal extraction, sentiment |
| **Risk Engine** | Node.js + Python | Health scoring (trend-based), summary generation |
| **Dashboard** | Next.js | Project list, health status, trends, exports |

### 3.2 Database Schema (SQLite/PostgreSQL)

```sql
-- Core entities
CREATE TABLE pulse_projects (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  name            TEXT NOT NULL,
  monitoring_email TEXT,           -- e.g. projects@company.com (if shared)
  connector_id    TEXT,            -- Gmail/Outlook connector instance
  config          TEXT NOT NULL,   -- JSON: filters, opt-in, retention
  status          TEXT DEFAULT 'active',
  created_by      TEXT NOT NULL,
  created_at      TEXT DEFAULT (datetime('now')),
  updated_at      TEXT DEFAULT (datetime('now')),
  UNIQUE(org_id, name)
);

CREATE TABLE pulse_emails (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  project_id      TEXT NOT NULL REFERENCES pulse_projects(id),
  external_id     TEXT NOT NULL,   -- Gmail/Outlook message ID
  thread_id       TEXT,
  subject         TEXT,
  body_plain      TEXT,
  body_html       TEXT,
  sender_email    TEXT,
  sender_name     TEXT,
  to_recipients   TEXT,            -- JSON array
  received_at     TEXT NOT NULL,
  ingested_at     TEXT DEFAULT (datetime('now')),
  metadata        TEXT,            -- JSON: labels, flags
  UNIQUE(org_id, project_id, external_id)
);

CREATE TABLE pulse_signals (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  email_id        TEXT NOT NULL REFERENCES pulse_emails(id),
  signal_type     TEXT NOT NULL,   -- 'escalation'|'appreciation'|'risk'
  subtype         TEXT,            -- e.g. 'urgent','delay','blocked','budget_overrun'
  confidence      REAL DEFAULT 1.0,
  snippet         TEXT,
  raw_span        TEXT,            -- original text span
  created_at      TEXT DEFAULT (datetime('now'))
);

CREATE TABLE pulse_sentiments (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  email_id        TEXT NOT NULL REFERENCES pulse_emails(id),
  score           REAL NOT NULL,   -- -1.0 to 1.0
  label           TEXT,            -- 'positive'|'neutral'|'negative'
  velocity_delta  REAL,            -- change from previous email in thread
  created_at      TEXT DEFAULT (datetime('now'))
);

CREATE TABLE pulse_health_scores (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  project_id      TEXT NOT NULL REFERENCES pulse_projects(id),
  score           TEXT NOT NULL,   -- 'green'|'amber'|'red'
  score_numeric   REAL,            -- 0–100 for sorting
  factors         TEXT NOT NULL,   -- JSON: { escalation: 0.3, sentiment: 0.25, ... }
  computed_at     TEXT DEFAULT (datetime('now'))
);

CREATE TABLE pulse_executive_summaries (
  id              TEXT PRIMARY KEY,
  org_id          TEXT NOT NULL,
  project_id      TEXT NOT NULL REFERENCES pulse_projects(id),
  period_start    TEXT NOT NULL,
  period_end      TEXT NOT NULL,
  summary_text    TEXT NOT NULL,
  risk_themes     TEXT,            -- JSON array
  suggested_actions TEXT,          -- JSON array
  created_at      TEXT DEFAULT (datetime('now'))
);

-- Indexes
CREATE INDEX idx_pulse_emails_project_received ON pulse_emails(project_id, received_at DESC);
CREATE INDEX idx_pulse_signals_email ON pulse_signals(email_id);
CREATE INDEX idx_pulse_sentiments_email ON pulse_sentiments(email_id);
CREATE INDEX idx_pulse_health_project ON pulse_health_scores(project_id, computed_at DESC);
CREATE INDEX idx_pulse_summaries_project ON pulse_executive_summaries(project_id, period_end DESC);
```

### 3.3 Connectors Integration

Pulse uses existing **Connectors Hub**:

| Connector | Use | Actions |
|-----------|-----|---------|
| **Gmail** | Read messages from monitoring inbox | `search`, `get_message`, `get_thread` |
| **Outlook** | Same via Microsoft Graph | `listMessages`, `getMessage` |

**Project configuration** stores:
- `connector_instance_id` — which Gmail/Outlook connection
- `monitoring_email` — inbox to monitor (e.g. projects@company.com)
- `search_query` — optional filter (e.g. `label:project-alpha`)

### 3.4 Queue Topology

```
BullMQ Queues (Pulse-specific)
├── pulse.ingest     → Poll connector, fetch new emails, persist
├── pulse.signals    → Extract signals + sentiment per email (AI Service)
├── pulse.health     → Recompute health score when new signals arrive
└── pulse.summaries  → Generate weekly executive summary (LLM)
```

**Concurrency:**
- `pulse.ingest`: 1 job per project per poll (avoid rate limits)
- `pulse.signals`: 4 workers (batch per project for context)
- `pulse.health`: 2 workers
- `pulse.summaries`: 1 worker (scheduled weekly)

---

## 4. Signal Detection Engine

### 4.1 Rule-Based Signals (Fast Path)

| Signal Type | Subtype | Keywords/Patterns |
|-------------|---------|-------------------|
| Escalation | urgent | urgent, asap, critical, immediate |
| Escalation | delay | delayed, behind schedule, slipping |
| Escalation | blocked | blocked, dependency, waiting on |
| Escalation | issue | issue, problem, concern |
| Escalation | missed_deadline | missed deadline, overdue |
| Appreciation | thank | thank you, thanks, appreciate |
| Appreciation | positive | great job, excellent, well done |
| Risk | budget | budget overrun, cost overrun |
| Risk | change_request | change request, scope change |
| Risk | resource | resource shortage, staffing |

### 4.2 LLM-Assisted Signals (High Confidence)

- **Fallback** when rule confidence &lt; threshold
- **Context-aware** (thread history, project metadata)
- **Output:** `{ signal_type, subtype, confidence, snippet }`
- Uses **AI Service** `/extract-signals` endpoint

### 4.3 Sentiment Analysis

- **Per-email** sentiment: -1.0 (negative) to 1.0 (positive)
- **Rolling average** per project over configurable window (default 7 days)
- **Velocity:** delta from previous email in same thread

---

## 5. Health Scoring Model

### 5.1 Formula (PRD)

| Factor | Weight | Direction |
|--------|--------|-----------|
| Escalation frequency | 30% | ↑ = worse |
| Sentiment trend | 25% | ↓ = worse |
| Delay indicators | 20% | ↑ = worse |
| Budget risk mentions | 15% | ↑ = worse |
| Appreciation signals | 10% | ↑ = better (negative weight) |

**Output:** Green / Amber / Red

### 5.2 Trend-Based Logic

- Health is **never** changed by a single email
- Requires **configurable** number of signals over a window (e.g. 3+ escalations in 5 days)
- Thresholds configurable per org (e.g. amber if 2–4 escalations, red if 5+)

---

## 6. Executive Summary Generation

- **Trigger:** Weekly (configurable) or on-demand
- **Input:** Project emails + signals + health factors for period
- **LLM prompt:** Structured; output = summary text, risk themes, suggested actions
- **Stored in:** `pulse_executive_summaries`

---

## 7. Security & Compliance

### 7.1 RBAC

| Role | Projects | Emails | Dashboard | Export |
|------|----------|--------|-----------|--------|
| Org Admin | CRUD | Full | Full | Full |
| Editor | Create/Read | Read | Full | Own |
| Viewer | Read | Masked | Read | No |

### 7.2 PII & Privacy

- **Email masking:** Option to redact sender/recipient in UI
- **PII redaction:** Use platform `security/pii-detection` before storage (optional)
- **Opt-in per project:** Explicit consent before monitoring
- **Data retention:** Configurable (e.g. 90 days); auto-purge

### 7.3 Audit Logging

All Pulse actions written to `audit_log`:
- `pulse.project.created`, `pulse.project.updated`
- `pulse.ingest.started`, `pulse.ingest.completed`
- `pulse.export.requested`

---

## 8. Non-Functional Requirements

| Requirement | Target |
|-------------|--------|
| Email ingestion | &lt; 5 seconds (async; queue accepts in &lt; 1s) |
| Health recalculation | Near real-time (within 2 min of new email) |
| Dashboard load | &lt; 3 seconds |
| GDPR | Data retention, opt-in, export, delete |

---

## 9. Dependencies

| Dependency | Purpose |
|------------|---------|
| Connectors Hub | Gmail, Outlook OAuth |
| AI Service | Signal extraction, sentiment, summary LLM |
| Job Queue (BullMQ) | Async ingestion, signals, health, summaries |
| Audit Log | Platform audit table |
| Organizations | Multi-tenancy, RBAC |

---

## 10. Future Extensions

- **Slack / Teams** integration (additional connectors)
- **CRM task analysis** (Salesforce tasks, Jira)
- **Predictive churn model**
- **Real-time alerts** (webhook, email, Slack)
- **Event Bus** integration: `pulse.health.changed` → Orbit workflow trigger

---

*Document maintained by Gruveon Platform Team.*
