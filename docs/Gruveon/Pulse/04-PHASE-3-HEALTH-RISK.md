# Phase 3: Health & Risk Engine

> **Duration:** 1.5–2 weeks  
> **Status:** Planned  
> **Prerequisites:** Phase 2 (signals, sentiments in DB)

---

## 1. Scope

- Health scoring model (Green / Amber / Red)
- Trend-based logic (no single-email flip)
- Configurable weights and thresholds
- Persist health scores
- Optional: risk factor breakdown API

---

## 2. Health Scoring Model (PRD)

### 2.1 Factor Weights

| Factor | Weight | Direction |
|--------|--------|-----------|
| Escalation frequency | 30% | ↑ = worse |
| Sentiment trend | 25% | ↓ = worse |
| Delay indicators | 20% | ↑ = worse |
| Budget risk mentions | 15% | ↑ = worse |
| Appreciation signals | 10% | ↑ = better (negative contribution) |

### 2.2 Trend-Based Rules

- **Window:** Configurable (default 7 days)
- **Threshold:** e.g. 3+ escalations in 5 days → amber; 5+ → red
- **No single-email flip:** Health changes only when aggregated factors exceed thresholds

### 2.3 Output

- `score`: `'green' | 'amber' | 'red'`
- `score_numeric`: 0–100 (for sorting, e.g. green=80+, amber=50–79, red=&lt;50)
- `factors`: JSON breakdown for UI

---

## 3. Deliverables

### 3.1 Health Engine Service

**File:** `apps/api/src/services/pulse/health-engine.ts`

**Logic:**
1. Load signals + sentiments for project in window
2. Compute per-factor contributions
3. Aggregate using weights
4. Map to green/amber/red
5. Insert `pulse_health_scores`

### 3.2 Configurable Thresholds

**Project or org config:**
```json
{
  "health_window_days": 7,
  "escalation_amber_threshold": 3,
  "escalation_red_threshold": 5,
  "sentiment_amber_threshold": -0.3,
  "weights": {
    "escalation": 0.30,
    "sentiment": 0.25,
    "delay": 0.20,
    "budget_risk": 0.15,
    "appreciation": -0.10
  }
}
```

### 3.3 Health Worker

**Queue:** `pulse-health`

**Flow:**
1. Job receives `project_id`
2. Call health engine
3. Insert latest `pulse_health_scores`
4. (Optional) Emit `pulse.health.changed` to Event Bus

---

## 4. API Endpoints

| Endpoint | Purpose |
|----------|---------|
| `GET /v1/pulse/projects/:id/health` | Latest health + history |
| `GET /v1/pulse/projects/:id/health/factors` | Factor breakdown for current score |

---

## 5. Files to Create/Modify

| File | Action |
|------|--------|
| `apps/api/src/services/pulse/health-engine.ts` | Scoring logic |
| `apps/api/src/services/pulse/health-worker.ts` | BullMQ worker |
| `apps/api/src/routes/pulse.ts` | Add health endpoints |

---

## 6. Testing

- Unit: Factor calculation, threshold mapping
- Integration: Seed signals → run engine → verify score
- Edge: Empty project → green; single escalation → no flip

---

## 7. Acceptance Criteria

- [ ] Health score reflects escalation + sentiment + delay + budget + appreciation
- [ ] Score does not flip on a single email
- [ ] Configurable weights and thresholds
- [ ] API returns current health and factor breakdown
