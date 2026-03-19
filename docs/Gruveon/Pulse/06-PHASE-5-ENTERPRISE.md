# Phase 5: Enterprise Hardening

> **Duration:** 2 weeks  
> **Status:** Planned  
> **Prerequisites:** Phase 4 (Dashboard live)

---

## 1. Scope

- RBAC enforcement
- Email masking and PII redaction
- Audit logging
- GDPR compliance (retention, opt-in, export, delete)
- Performance tuning
- Observability

---

## 2. RBAC

### 2.1 Roles

| Role | Projects | Emails | Dashboard | Export |
|------|----------|--------|-----------|--------|
| Org Admin | CRUD | Full | Full | Full |
| Editor | Create, Read, Update (own) | Read | Full | Own |
| Viewer | Read | Masked (opt) | Read | No |

### 2.2 Enforcement

- All Pulse routes check `org_id` from JWT
- Project access: user must belong to org
- Export: require `pulse:export` or org admin
- Use platform `rbac` service where available

---

## 3. PII & Privacy

### 3.1 Email Masking

- **Option:** Mask sender/recipient in UI (e.g. `j***@company.com`)
- **Config:** Per project or org setting
- **Implementation:** API returns masked fields when `mask_emails: true`

### 3.2 PII Redaction (Optional)

- Use platform `security/pii-detection` before storing email body
- Or: Redact on read for sensitive viewers
- **Config:** Org-level opt-in

### 3.3 Opt-in Per Project

- `opt_in_confirmed` flag in project config
- Require explicit consent before ingestion starts
- UI: checkbox + acknowledgment

---

## 4. Audit Logging

### 4.1 Events to Log

| Action | Resource | Severity |
|--------|----------|----------|
| pulse.project.created | project | info |
| pulse.project.updated | project | info |
| pulse.project.deleted | project | warning |
| pulse.ingest.started | project | info |
| pulse.ingest.completed | project | info |
| pulse.export.requested | project | info |
| pulse.summary.generated | project | info |

### 4.2 Schema

Use platform `audit_log` table:

```
actor_id, actor_type, action, resource_type, resource_id, org_id, metadata, created_at
```

---

## 5. GDPR Compliance

### 5.1 Data Retention

- **Config:** `retention_days` per project (default 90)
- **Job:** Daily purge of `pulse_emails` older than retention
- Cascade: delete related signals, sentiments; keep health/summaries as aggregates (or anonymize)

### 5.2 Export (Data Portability)

- **Endpoint:** `GET /v1/pulse/projects/:id/export?format=json`
- **Payload:** Emails (metadata + body), signals, sentiments, health history
- **Scope:** Org admin or project owner

### 5.3 Right to Erasure

- **Endpoint:** `DELETE /v1/pulse/projects/:id/data` (soft or hard delete)
- Remove all emails, signals, sentiments for project
- Optional: Keep project config, zero out data

---

## 6. Performance

### 6.1 Targets (PRD)

| Metric | Target |
|--------|--------|
| Email ingestion | &lt; 5 s (queue accept) |
| Health recalculation | Within 2 min of new email |
| Dashboard load | &lt; 3 s |

### 6.2 Optimizations

- Indexes on `pulse_emails(project_id, received_at)`, `pulse_signals(email_id)`, etc.
- Pagination for project list and email list
- Caching: latest health per project (Redis, TTL 60s)
- Summary generation: async only; no blocking

---

## 7. Observability

- **Metrics:** Ingest jobs/min, signal extraction latency, health recompute count
- **Logs:** Structured logging for workers
- **Alerts:** Ingestion failures, connector errors
- Integrate with platform metrics service if available

---

## 8. Files to Create/Modify

| File | Action |
|------|--------|
| `apps/api/src/routes/pulse.ts` | Add RBAC checks, export, delete |
| `apps/api/src/services/pulse/retention.ts` | Retention purge job |
| `apps/api/src/services/pulse/audit.ts` | Audit helpers |
| Platform `audit_log` | Use existing |

---

## 9. Acceptance Criteria

- [ ] RBAC enforced on all Pulse endpoints
- [ ] Email masking available
- [ ] Audit log entries for key actions
- [ ] Retention purge runs and removes old data
- [ ] Export returns full project data
- [ ] Erasure removes project data on request
- [ ] Dashboard loads in &lt; 3 s under load
