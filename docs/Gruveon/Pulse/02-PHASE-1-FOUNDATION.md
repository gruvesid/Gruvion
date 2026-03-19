# Phase 1: Foundation — Schema, Projects, Ingestion

> **Duration:** 2–3 weeks  
> **Status:** Planned  
> **Prerequisites:** Connectors Hub (Gmail, Outlook), Organizations model

---

## 1. Scope

- Database schema for Pulse entities
- Project CRUD and configuration
- Email ingestion pipeline (Gmail, Outlook)
- Queue setup for async processing
- Basic API routes

---

## 2. Deliverables

### 2.1 Database Migrations

| Table | Purpose |
|-------|---------|
| `pulse_projects` | Project config, connector, monitoring inbox |
| `pulse_emails` | Raw email storage (subject, body, metadata) |
| `pulse_email_ingest_log` | Track last sync per project to avoid duplicates |

**Files:**
- `apps/api/src/services/database.ts` — Add Pulse migrations
- Or: `apps/api/migrations/YYYYMMDD_pulse_schema.sql`

### 2.2 Pulse Projects Service

| Operation | Endpoint | Auth |
|-----------|----------|------|
| List projects | `GET /v1/pulse/projects` | org-scoped |
| Create project | `POST /v1/pulse/projects` | editor+ |
| Get project | `GET /v1/pulse/projects/:id` | org-scoped |
| Update project | `PATCH /v1/pulse/projects/:id` | editor+ |
| Delete project | `DELETE /v1/pulse/projects/:id` | editor+ |

**Payload (create):**
```json
{
  "name": "Project Alpha",
  "connector_instance_id": "conn_xxx",
  "monitoring_email": "projects@company.com",
  "config": {
    "search_query": "label:project-alpha",
    "retention_days": 90,
    "opt_in_confirmed": true
  }
}
```

### 2.3 Email Ingestion Worker

**Flow:**
1. Cron or manual trigger → enqueue `pulse.ingest` per project
2. Worker loads connector (Gmail/Outlook) by `connector_instance_id`
3. Fetch messages (search or inbox filter)
4. Parse: subject, body, sender, timestamp, thread_id
5. Upsert `pulse_emails` (dedupe by `external_id`)
6. Enqueue `pulse.signals` per new email

**Connector integration:**
- Gmail: use `search` action with query from project config
- Outlook: use `fetchOutlookEmails` (existing in `microsoft-graph.ts`)

### 2.4 Queue & Scheduler

**BullMQ:**
- Queue: `pulse-ingest`
- Job data: `{ projectId, orgId, connectorInstanceId, ... }`
- Concurrency: 1 per project (rate limit safe)

**Scheduler:**
- Add to `workflow_schedules` or new `pulse_schedules` table
- Default: poll every 15 minutes per active project

---

## 3. Files to Create/Modify

| File | Action |
|------|--------|
| `apps/api/src/services/database.ts` | Add Pulse tables |
| `apps/api/src/routes/pulse.ts` | New route file |
| `apps/api/src/services/pulse/projects.ts` | Project CRUD |
| `apps/api/src/services/pulse/ingest.ts` | Ingestion logic |
| `apps/api/src/services/pulse/queue.ts` | BullMQ queues |
| `apps/api/src/index.ts` | Register `pulse` route |

---

## 4. Dependencies

- Connectors Hub: Gmail connector (`search`, `get_message`)
- Connectors Hub: Outlook / Microsoft Graph (existing `fetchOutlookEmails`)
- Organizations: `org_id` resolution from JWT
- BullMQ + Redis

---

## 5. Testing

- Unit: Project CRUD, ingest deduplication
- Integration: Mock connector → ingest → verify `pulse_emails`
- E2E: Create project → connect Gmail → run ingest → check DB

---

## 6. Acceptance Criteria

- [ ] Projects can be created with connector and monitoring email
- [ ] Emails are ingested from Gmail/Outlook and stored in `pulse_emails`
- [ ] Duplicate emails (same `external_id`) are not re-inserted
- [ ] Poll runs on schedule (configurable)
- [ ] API returns 401/403 for unauthorized access
