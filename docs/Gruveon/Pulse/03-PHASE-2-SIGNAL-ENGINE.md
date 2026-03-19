# Phase 2: Signal Engine — Extraction & Sentiment

> **Duration:** 2–3 weeks  
> **Status:** Planned  
> **Prerequisites:** Phase 1 (emails in DB)

---

## 1. Scope

- Rule-based signal extraction (escalation, appreciation, risk)
- LLM-assisted signal extraction (fallback)
- Sentiment analysis per email
- Persist signals and sentiments
- Trigger health recomputation on new signals

---

## 2. Deliverables

### 2.1 Rule-Based Signal Extractor (Node.js or Python)

**Signal taxonomy:**

| Type | Subtype | Patterns / Keywords |
|------|---------|---------------------|
| escalation | urgent | urgent, asap, critical, immediate |
| escalation | delay | delayed, behind schedule, slipping |
| escalation | blocked | blocked, dependency, waiting on |
| escalation | issue | issue, problem, concern |
| escalation | missed_deadline | missed deadline, overdue |
| appreciation | thank | thank you, thanks, appreciate |
| appreciation | positive | great job, excellent, well done |
| risk | budget | budget overrun, cost overrun |
| risk | change_request | change request, scope change |
| risk | resource | resource shortage, staffing |

**Output:** Array of `{ signal_type, subtype, confidence, snippet, raw_span }`

**File:** `apps/api/src/services/pulse/signal-extractor.ts` or `apps/ai-service/app/services/pulse_signals.py`

### 2.2 LLM-Assisted Signal Extraction (AI Service)

- **Endpoint:** `POST /extract-signals` (Python FastAPI)
- **Input:** `{ "email_body": "...", "subject": "...", "thread_context": "..." }`
- **Output:** `{ "signals": [...], "sentiment": { "score": 0.2, "label": "neutral" } }`

**When used:** Rule confidence < threshold (e.g. 0.7) or no rule match.

### 2.3 Sentiment Analysis

- **Per-email:** Score -1.0 to 1.0, label (positive/neutral/negative)
- **Implementation:** Rule-based (keyword) or AI Service (LLM/transformer)
- **Store:** `pulse_sentiments` table

### 2.4 Signal Extraction Worker

**Queue:** `pulse-signals`

**Flow:**
1. Job receives `email_id`
2. Load email from `pulse_emails`
3. Run rule-based extractor
4. If needed, call AI Service for LLM extraction
5. Run sentiment analysis
6. Insert `pulse_signals`, `pulse_sentiments`
7. Enqueue `pulse.health` for project

---

## 3. AI Service Additions

| Endpoint | Purpose |
|----------|---------|
| `POST /pulse/extract-signals` | Extract signals from email text |
| `POST /pulse/sentiment` | Get sentiment score (optional; can be rule-based) |

**Files:**
- `apps/ai-service/app/api/pulse_routes.py` (new)
- `apps/ai-service/app/services/pulse_signals.py` (new)

---

## 4. Files to Create/Modify

| File | Action |
|------|--------|
| `apps/api/src/services/pulse/signal-extractor.ts` | Rule-based extraction |
| `apps/api/src/services/pulse/signal-worker.ts` | BullMQ worker for `pulse-signals` |
| `apps/ai-service/app/api/pulse_routes.py` | New routes |
| `apps/ai-service/app/services/pulse_signals.py` | LLM extraction, sentiment |
| `apps/ai-service/app/main.py` | Register pulse routes |

---

## 5. Testing

- Unit: Rule patterns match expected snippets
- Unit: Sentiment scoring edge cases
- Integration: Email → extractor → verify `pulse_signals`, `pulse_sentiments`
- E2E: Ingest → signals job → health job triggered

---

## 6. Acceptance Criteria

- [ ] Escalation, appreciation, risk signals detected from sample emails
- [ ] Sentiment score stored per email
- [ ] LLM fallback produces valid signals when rules miss
- [ ] Health recomputation is triggered after signals are written
