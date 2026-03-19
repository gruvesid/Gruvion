# Gruveon Pulse — Implementation Roadmap

> **Version:** 1.0  
> **Date:** March 2026

---

## Phase Summary

| Phase | Focus | Duration | Status |
|-------|-------|----------|--------|
| **1** | Foundation (schema, projects, ingestion) | 2–3 weeks | Planned |
| **2** | Signal Engine (extraction, sentiment) | 2–3 weeks | Planned |
| **3** | Health & Risk Engine | 1.5–2 weeks | Planned |
| **4** | Executive Summaries & Dashboard | 2–3 weeks | Planned |
| **5** | Enterprise Hardening | 2 weeks | Planned |
| **Total** | | **10–13 weeks** | |

---

## Dependency Graph

```
Phase 1 (Foundation)
    │
    ├── Phase 2 (Signal Engine) ── depends on Phase 1
    │         │
    │         └── Phase 3 (Health & Risk) ── depends on Phase 2
    │                   │
    │                   └── Phase 4 (Summaries & Dashboard) ── depends on Phase 3
    │                             │
    │                             └── Phase 5 (Enterprise) ── depends on Phase 4
    │
    └── External: Connectors Hub (Gmail, Outlook), Organizations, BullMQ
```

---

## Implementation Order

1. **Phase 1** — Schema, project CRUD, Gmail/Outlook ingestion, queues
2. **Phase 2** — Rule-based + LLM signal extraction, sentiment, signal worker
3. **Phase 3** — Health scoring model, trend logic, health worker
4. **Phase 4** — Summary generation, dashboard UI, export
5. **Phase 5** — RBAC, PII, audit, retention, performance

---

## Resource Allocation (Suggested)

| Phase | Backend (API) | AI Service | Frontend |
|-------|---------------|------------|----------|
| 1 | 1 dev | 0 | 0 |
| 2 | 0.5 dev | 1 dev | 0 |
| 3 | 1 dev | 0 | 0 |
| 4 | 0.5 dev | 0.5 dev | 1 dev |
| 5 | 1 dev | 0 | 0.5 dev |

---

## Milestones

| Milestone | Phase | Deliverable |
|-----------|-------|-------------|
| M1 | 1 | Emails ingested from Gmail/Outlook into `pulse_emails` |
| M2 | 2 | Signals and sentiments extracted per email |
| M3 | 3 | Health score (G/A/R) computed and stored |
| M4 | 4 | Dashboard live with project list, health, summary |
| M5 | 5 | RBAC, audit, retention, export in place |

---

## Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| Gmail/Outlook rate limits | Throttle ingest; 1 job per project; backoff on 429 |
| LLM cost for summaries | Weekly only; cache; use smaller model |
| False red classification | Trend-based scoring; configurable thresholds |
| PII in emails | Masking option; optional redaction; consent |

---

## Post-MVP Enhancements

- Slack / Teams integration
- CRM task analysis (Salesforce, Jira)
- Predictive churn model
- Real-time alerts (webhook, Slack)
- Event Bus: `pulse.health.changed` → Orbit workflow trigger

---

## Document Index

| Document | Link |
|----------|------|
| Technical Architecture | [01-TECHNICAL-ARCHITECTURE.md](./01-TECHNICAL-ARCHITECTURE.md) |
| Phase 1 | [02-PHASE-1-FOUNDATION.md](./02-PHASE-1-FOUNDATION.md) |
| Phase 2 | [03-PHASE-2-SIGNAL-ENGINE.md](./03-PHASE-2-SIGNAL-ENGINE.md) |
| Phase 3 | [04-PHASE-3-HEALTH-RISK.md](./04-PHASE-3-HEALTH-RISK.md) |
| Phase 4 | [05-PHASE-4-SUMMARIES-DASHBOARD.md](./05-PHASE-4-SUMMARIES-DASHBOARD.md) |
| Phase 5 | [06-PHASE-5-ENTERPRISE.md](./06-PHASE-5-ENTERPRISE.md) |
| README | [README.md](./README.md) |
