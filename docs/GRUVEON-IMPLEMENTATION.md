# Gruveon — Phase-wise Implementation Plan

> **Version:** 1.0
> **Date:** February 2026
>
> **Related Docs:**
> - [GRUVEON-ARCHITECTURE.md](./GRUVEON-ARCHITECTURE.md) — High-level architecture & gap analysis
> - [GRUVEON-MULTITENANCY.md](./GRUVEON-MULTITENANCY.md) — Multi-tenancy strategy, RBAC, onboarding flow, migration scripts
> - [GRUVEON-REVIEW.md](./GRUVEON-REVIEW.md) — Vision & architecture assessment

---

## Overview

This document is the engineering execution plan for evolving Gruveon from its current state into the full Solar System architecture. Each phase is self-contained, delivers working software, and sets the foundation for the next phase.

**Two principles govern every phase:**

> **1. Build for extensibility** — every feature must be designed so a new planet (app) or a new complex agent can plug into it without changing existing code.
>
> **2. Zero breaking changes** — every phase must leave all existing functionality fully working. No exceptions.

```
Phase 1  →  Connectors Hub + Audit Log + Workflow Triggers + API Key Foundation  (Weeks 1–4)
Phase 2  →  Organization Model + RBAC + Shared Knowledge                         (Weeks 5–10)
Phase 3  →  Event Bus + Agent Builder + Agent Mesh + Platform SDK + API Auth     (Weeks 11–18)
Phase 4  →  Enterprise Grade (SSO, Vault, Observability, External API Suite)     (Weeks 19–26)
Phase 5  →  Planet SDK + App Registry + Marketplace + Developer Portal           (Weeks 27+)
```

---

## Table of Contents

1. [Zero Breaking Changes — The Golden Rule](#zero-breaking-changes--the-golden-rule)
2. [Platform Vision — What Gruveon Must Enable](#platform-vision--what-gruveon-must-enable)
3. [Phase 1 — Strengthen the Core](#phase-1--strengthen-the-core)
4. [Phase 2 — Organization Model](#phase-2--organization-model)
5. [Phase 3 — Platform Services + Agent Builder](#phase-3--platform-services--agent-builder)
6. [Phase 4 — Enterprise Grade](#phase-4--enterprise-grade)
7. [Phase 5 — Planet SDK + Ecosystem + Marketplace](#phase-5--planet-sdk--ecosystem--marketplace)
8. [Technical Debt & Maintenance](#technical-debt--maintenance)
9. [File Structure After All Phases](#file-structure-after-all-phases)

> **External API & Auth design:** See [GRUVEON-ARCHITECTURE.md → Section 12](./GRUVEON-ARCHITECTURE.md#12-external-api--developer-platform) for the complete architectural design. This document covers the implementation plan only.

---

## Zero Breaking Changes — The Golden Rule

> Every implementation phase must leave all existing functionality working. A user using Gruveon today must notice zero disruption after any phase ships.

This is not optional. It is the contract between the platform and its users.

### Rules That Apply to Every Phase

#### Rule 1 — All Existing API Routes Keep Working

Never remove or rename an existing route. Add new routes alongside old ones.

```
WRONG:  Rename /api/orbit/search → /v1/orbit/search  (breaks existing clients)
RIGHT:  Keep /api/orbit/search working AND add /v1/orbit/search as the new canonical
        Old route becomes an alias that calls the new handler
```

Implementation pattern:
```typescript
// Keep old route as alias
app.post('/api/orbit/search', authMiddleware, searchHandler);   // existing — keep forever

// New versioned route — same handler
app.post('/v1/orbit/search', authMiddleware, searchHandler);    // new canonical
```

#### Rule 2 — Database Migrations Are Always Additive

Never drop a column, rename a column, or change a column type. Only ADD.

```sql
-- WRONG:  ALTER TABLE orbit_workflows RENAME COLUMN user_id TO owner_id;
-- RIGHT:  ALTER TABLE orbit_workflows ADD COLUMN org_id TEXT;
--         Backfill org_id from user_id, then use org_id in new code.
--         Keep user_id in place — old code still works.
```

#### Rule 3 — New Features Behind Feature Flags

Any new behaviour that changes an existing screen must be gated by a feature flag until it is stable.

```typescript
// In any component or API handler:
if (hasFeature(org.plan, org.features, 'org_model')) {
  // new multi-tenant behaviour
} else {
  // old user-scoped behaviour — unchanged
}
```

#### Rule 4 — New Packages Are Optional Dependencies

`packages/sdk`, `packages/ui` — planets adopt them when they are ready. No planet is forced to migrate immediately.

#### Rule 5 — Parallel Run Before Cutover

For any significant data migration (e.g., renaming Qdrant collections from `glean_{userId}` to `org_{orgId}_orbit`):
1. Write to BOTH old and new locations during transition period
2. Read from new location; fall back to old if empty
3. After all data confirmed migrated — stop writing to old location
4. After 30 days — delete old collections

#### Rule 6 — Test Existing Functionality After Every Change

Before merging any phase work, run the existing smoke test suite:
```bash
npm run orbit:smoke        # Orbit workflow run tests
npm run orbit:smoke:full   # Orbit + AI service integration
npm run orbit:e2e          # End-to-end UI tests
```
All tests must pass. If a test fails — fix the test or fix the regression. Never skip.

---

## Platform Vision — What Gruveon Must Enable

Before the phases, it is important to state clearly what the completed platform must allow a user or developer to do. Every phase is measured against this vision.

### Vision 1 — Design Any Agent, Any Complexity

A user must be able to **visually design a complex multi-step agent** without writing code:

```
┌─────────────────────────────────────────────────────────────────┐
│                     AGENT BUILDER CANVAS                        │
│                                                                 │
│  [Trigger: User Input]                                          │
│         │                                                       │
│         ▼                                                       │
│  [Knowledge Search] ──► [LLM: Classify Intent]                 │
│                                   │                             │
│              ┌────────────────────┤                             │
│              ▼                    ▼                             │
│     [Sub-Agent: Support]   [Sub-Agent: Sales]                   │
│              │                    │                             │
│              ▼                    ▼                             │
│     [Send Email]         [Create CRM Record]                    │
│              │                    │                             │
│              └──────────┬─────────┘                             │
│                         ▼                                       │
│              [Human Review (optional)]                          │
│                         │                                       │
│                         ▼                                       │
│                    [Final Output]                               │
└─────────────────────────────────────────────────────────────────┘
```

Agent nodes available:
- **LLM Call** — send prompt, get response
- **Knowledge Search** — search any indexed data source
- **Condition** — branch on output (if/else)
- **Loop** — iterate over a list
- **Tool Use** — call any connector action (Slack message, Jira ticket, SQL query)
- **Sub-Agent** — invoke another agent as a step (nested agents)
- **Human Review** — pause execution, wait for human approval
- **Code** — run a Python/JS snippet
- **Webhook** — call external URL
- **Memory Read** — retrieve a value from session, user, agent, or org memory (exact key or semantic search)
- **Memory Write** — store a fact, preference, summary, or entity into a memory scope
- **Memory Delete** — remove a specific memory entry

This is implemented as the **Agent Builder** in Phase 3.

---

### Vision 2 — Build and Register Any New Planet

A developer must be able to **build a completely new app and integrate it into Gruveon** with a single config file:

```typescript
// apps/my-new-planet/gruveon.config.ts
export default {
  id:          'my-planet',
  name:        'My Planet',
  description: 'What this planet does',
  icon:        'Rocket',
  nav_order:   6,
  route:       '/my-planet',
  permissions: ['agents:run', 'knowledge:read', 'connectors:read'],
  events: {
    emits:     ['my-planet.task.completed'],
    subscribes:['orbit.index.finished', 'agent.run.completed'],
  },
  knowledge_namespace: 'my-planet',
};
```

When registered:
- Appears automatically in Gruveon sidebar
- Gets its own Qdrant namespace: `org_{orgId}_my-planet`
- Can call `@gruveon/sdk` for agents, knowledge, connectors, events
- Its actions appear in the platform-wide Audit Log
- Org admins can toggle it on/off per org

This is implemented as the **Planet SDK + App Registry** in Phase 5.

---

---

## Phase 1 — Strengthen the Core

**Goal:** Fix the most critical gaps without breaking anything. Deliver a Connectors Hub, basic audit log, API versioning, and cron/webhook triggers for workflows.

**Duration:** 4 weeks
**Team:** 1–2 engineers

---

### 1.1 Connectors Hub v1

**What:** Replace the two isolated "Connect LLM" and "Connect Vector" pages with one unified Connectors Hub page that manages all integration types.

#### Database Changes

**File:** `apps/api/src/services/database.ts`

Add migration:
```sql
CREATE TABLE IF NOT EXISTS connectors (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id     TEXT NOT NULL,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,
  category    TEXT NOT NULL,
  config      TEXT NOT NULL,       -- AES-256 encrypted JSON
  status      TEXT DEFAULT 'active',
  last_tested TEXT,
  is_default  INTEGER DEFAULT 0,
  created_at  TEXT DEFAULT (datetime('now')),
  updated_at  TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_connectors_user ON connectors(user_id);
CREATE INDEX IF NOT EXISTS idx_connectors_type ON connectors(user_id, type);
```

**Migration task:** Write a one-time script to migrate existing `llm_configs` and `vector_configs` rows into the new `connectors` table, then keep both tables in sync (backwards compat).

#### API Routes

**New file:** `apps/api/src/routes/connectors.ts`

| Method | Path | Description |
|---|---|---|
| GET | `/v1/connectors` | List all connectors for user |
| POST | `/v1/connectors` | Create new connector |
| PUT | `/v1/connectors/:id` | Update connector config |
| DELETE | `/v1/connectors/:id` | Remove connector |
| POST | `/v1/connectors/:id/test` | Test connector health |
| PUT | `/v1/connectors/:id/set-default` | Set as default for its type |

Register in `apps/api/src/index.ts`:
```typescript
import connectors from './routes/connectors';
app.route('/v1', connectors);
```

#### Supported Connector Types (Phase 1)

| Type | Category | Config Fields |
|---|---|---|
| `openai` | llm | api_key, model, embedding_model |
| `anthropic` | llm | api_key, model |
| `azure_openai` | llm | api_key, endpoint, deployment_name, api_version |
| `gemini` | llm | api_key, model |
| `mistral` | llm | api_key, model |
| `ollama` | llm | base_url, model |
| `qdrant` | vector | url, api_key, collection_prefix |
| `pinecone` | vector | api_key, environment, index_name |
| `weaviate` | vector | url, api_key |

#### Frontend Changes

**New file:** `apps/web/src/app/(app)/connectors/page.tsx`

- Tabs: LLM Providers · Vector Stores · Data Sources · Databases · Communication *(Phase 1 only shows LLM + Vector)*
- Connector card: logo, name, status badge (green/red), "Used by" apps, Test button, Settings button
- Add connector dialog: select type → dynamic form fields based on type → Test before save

**Sidebar update:** `apps/web/src/app/(app)/layout.tsx`
- Remove "Connect LLM" and "Connect Vector" nav items
- Add "Connectors" nav item with `Plug` icon

**Backwards compatibility:** The existing Connect LLM and Connect Vector pages redirect to `/connectors`.

---

### 1.2 API Route Versioning

**What:** Prefix all routes with `/v1/` so future breaking changes can be introduced as `/v2/` without breaking existing clients.

**File:** `apps/api/src/index.ts`

Strategy: Keep old routes working, add versioned aliases. All new routes go under `/v1/`.

```typescript
// Existing routes stay as-is (backwards compat for running clients)
app.route('/', auth);
app.route('/', orbit);

// New routes — versioned from day one
app.route('/v1', connectors);   // new Phase 1
app.route('/v1', scheduler);    // new Phase 1
```

For the web app: update `useApi` hook to use `/v1/` prefix for all new endpoint calls.

---

### 1.3 Audit Log — Table + Writer + Basic Viewer

**What:** Every significant action writes an audit record. A minimal viewer shows recent activity.

#### Database Changes

**File:** `apps/api/src/services/database.ts`

```sql
CREATE TABLE IF NOT EXISTS audit_log (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id       TEXT NOT NULL,
  action        TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id   TEXT,
  source_app    TEXT,
  metadata      TEXT,
  ip_address    TEXT,
  severity      TEXT DEFAULT 'info',
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_user_time ON audit_log(user_id, created_at DESC);
```

#### Audit Writer Utility

**New file:** `apps/api/src/services/audit.ts`

```typescript
export async function writeAudit(params: {
  userId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  sourceApp?: string;
  metadata?: Record<string, any>;
  ipAddress?: string;
  severity?: 'info' | 'warning' | 'critical';
}): Promise<void>
```

Call `writeAudit()` at the end of key API handlers:
- `orbit.workflow.run` — on every workflow execution
- `orbit.datasource.created / deleted` — on data source changes
- `connector.created / deleted / tested` — on connector changes
- `agent.run` — on every agent execution
- `auth.login` — on user login
- `auth.failed_login` — on failed login attempt

#### API Routes

**New file:** `apps/api/src/routes/audit.ts`

| Method | Path | Description |
|---|---|---|
| GET | `/v1/audit` | List audit entries (filter: app, action, date range) |
| GET | `/v1/audit/:id` | Get single audit entry detail |

#### Frontend

Add "Activity" section to Settings page or Admin Panel:
- Table: timestamp, user, action, resource, app, severity badge
- Filters: date range, app, severity
- No editing or deletion (read-only)

---

### 1.4 Workflow Scheduler (Cron + Webhook Triggers)

**What:** Allow Orbit workflows to be triggered automatically — on a schedule or via inbound webhook.

#### Database Changes

```sql
CREATE TABLE IF NOT EXISTS workflow_schedules (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  user_id        TEXT NOT NULL,
  workflow_id    TEXT NOT NULL,
  trigger_type   TEXT NOT NULL,   -- 'cron', 'webhook', 'manual'
  cron_expr      TEXT,            -- e.g. '0 9 * * 1' (Mon 9am)
  cron_timezone  TEXT DEFAULT 'UTC',
  webhook_token  TEXT,            -- random secret token
  is_active      INTEGER DEFAULT 1,
  last_run_at    TEXT,
  next_run_at    TEXT,
  run_count      INTEGER DEFAULT 0,
  created_at     TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_schedules_workflow ON workflow_schedules(workflow_id);
CREATE INDEX IF NOT EXISTS idx_schedules_next_run ON workflow_schedules(next_run_at) WHERE is_active = 1;
```

#### API Routes

**New file:** `apps/api/src/routes/scheduler.ts`

| Method | Path | Description |
|---|---|---|
| GET | `/v1/workflows/:id/schedules` | List schedules for workflow |
| POST | `/v1/workflows/:id/schedules` | Create schedule |
| PUT | `/v1/workflows/:id/schedules/:sid` | Update schedule |
| DELETE | `/v1/workflows/:id/schedules/:sid` | Remove schedule |
| POST | `/v1/webhooks/workflow/:token` | **Public** — Inbound webhook trigger |

#### Cron Runner

**New file:** `apps/api/src/services/scheduler.ts`

- Runs `setInterval` every 60 seconds
- Queries `workflow_schedules WHERE next_run_at <= now() AND is_active = 1`
- For each due schedule: enqueue a BullMQ job to run the workflow
- Updates `last_run_at`, calculates and sets `next_run_at` using `cron-parser` npm package

#### Frontend Changes

In Orbit canvas page header:
- Add "Schedule" button next to "Run" button → opens dialog
- Dialog tabs: Manual | Cron | Webhook
- Cron tab: human-readable cron builder (every hour / every day / custom)
- Webhook tab: shows the webhook URL to copy, regenerate token button

---

### 1.5 API Key Infrastructure (Foundation)

**What:** Create the `api_keys` table and the key management UI. No external endpoints yet — this just gives org admins the ability to create and revoke keys before Phase 4 opens the external API.

**Why in Phase 1:** The table and UI are simple and low-risk. Having keys ready means Phase 4 can immediately test the full external API without a UI gap.

#### Database Changes

**File:** `apps/api/src/services/database.ts`

```sql
CREATE TABLE IF NOT EXISTS api_keys (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id        TEXT NOT NULL,
  created_by    TEXT NOT NULL,
  name          TEXT NOT NULL,
  key_hash      TEXT NOT NULL,      -- bcrypt hash — raw key never stored
  key_prefix    TEXT NOT NULL,      -- first 12 chars for UI display
  environment   TEXT DEFAULT 'live',
  scopes        TEXT DEFAULT '[]',  -- JSON array
  allowed_ips   TEXT,               -- JSON array or null
  rate_limit    INTEGER DEFAULT 1000,
  last_used_at  TEXT,
  expires_at    TEXT,
  is_active     INTEGER DEFAULT 1,
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_api_keys_org    ON api_keys(org_id);
CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);

CREATE TABLE IF NOT EXISTS api_key_usage_log (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  key_id       TEXT NOT NULL,
  org_id       TEXT NOT NULL,
  endpoint     TEXT NOT NULL,
  method       TEXT NOT NULL,
  status_code  INTEGER,
  tokens_used  INTEGER DEFAULT 0,
  latency_ms   INTEGER,
  ip_address   TEXT,
  error_code   TEXT,
  created_at   TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_api_usage_key ON api_key_usage_log(key_id, created_at DESC);
```

#### Key Generation Utility

**New file:** `apps/api/src/services/api-keys.ts`

```typescript
import { randomBytes } from 'crypto';
import bcrypt from 'bcrypt';

export function generateApiKey(environment: 'live' | 'test'): { raw: string; hash: string; prefix: string } {
  const random = randomBytes(48).toString('base64url');
  const raw = `gvn_${environment}_${random}`;
  const hash = bcrypt.hashSync(raw, 10);
  const prefix = raw.substring(0, 16);  // "gvn_live_AbC3..." shown in UI
  return { raw, hash, prefix };
}

export async function validateApiKey(rawKey: string): Promise<{ keyId: string; orgId: string; scopes: string[] } | null> {
  // 1. Extract prefix from rawKey (first 16 chars)
  // 2. Lookup rows WHERE key_prefix = prefix AND is_active = 1
  // 3. bcrypt.compare(rawKey, row.key_hash)
  // 4. If match: update last_used_at, return { keyId, orgId, scopes }
  // 5. If no match: return null
}
```

#### API Routes

**New file:** `apps/api/src/routes/api-keys.ts`

| Method | Path | Description |
|---|---|---|
| GET | `/v1/settings/api-keys` | List all keys for org (prefix only, never hash) |
| POST | `/v1/settings/api-keys` | Create new key — returns raw key **once** |
| DELETE | `/v1/settings/api-keys/:id` | Revoke a key (sets is_active = 0) |
| GET | `/v1/settings/api-keys/:id/usage` | Usage stats for a specific key |

#### Frontend

**New page:** `apps/web/src/app/(app)/settings/api-keys/page.tsx`

- Table: name, prefix, environment badge, scopes, last used, created date
- "New Key" button → dialog: name, environment, scope checkboxes, optional expiry
- On create: show key in copy-once modal with warning "Save this key now — it will never be shown again"
- Revoke button per key (with confirm dialog)

Add "API Keys" link to settings sidebar navigation.

---

### Phase 1 Deliverables Checklist

- [ ] `connectors` table migrated + seeded from `llm_configs` + `vector_configs`
- [ ] `GET/POST/PUT/DELETE /v1/connectors` API endpoints working
- [ ] `POST /v1/connectors/:id/test` tests each connector type
- [ ] Connectors Hub page live at `/connectors` with LLM + Vector tabs
- [ ] Old Connect LLM + Connect Vector pages redirect to `/connectors`
- [ ] `audit_log` table created
- [ ] `writeAudit()` called from 6+ key API handlers
- [ ] Audit viewer in Admin Panel / Settings
- [ ] `workflow_schedules` table created
- [ ] Cron runner service running alongside API
- [ ] Inbound webhook endpoint live
- [ ] Canvas shows Schedule button with cron/webhook UI
- [ ] All new API routes under `/v1/` prefix
- [ ] `api_keys` + `api_key_usage_log` tables created
- [ ] `generateApiKey()` + `validateApiKey()` utilities implemented
- [ ] `/settings/api-keys` page live (create, list, revoke)
- [ ] Key shown once on creation with copy-once modal

---

## Phase 2 — Organization Model

**Goal:** Add multi-tenancy. Organizations contain teams and users. LLM/vector connectors and knowledge are shared at org level.

**Duration:** 6 weeks
**Team:** 1–2 engineers

> **Full multi-tenancy deep-dive:** See [GRUVEON-MULTITENANCY.md](./GRUVEON-MULTITENANCY.md) for the complete explanation of the strategy, onboarding flow, security rules, and migration scripts.

---

### Strategy Summary

Gruveon uses the **Pool Model** — one shared database schema, all tenants in the same tables, isolated by an `org_id` column on every shared table.

```
Organization = The Tenant (a company)
  └── Members (users with roles: Admin / Editor / Viewer)
        └── All data tagged org_id — shared within the org, invisible outside it
```

The `org_id` always comes from the verified JWT — never from user input. Every DB query and every Qdrant search filters by it. This is the wall between companies.

See [GRUVEON-MULTITENANCY.md → Section 2](./GRUVEON-MULTITENANCY.md#2-the-three-patterns--which-one-gruveon-uses) for the full comparison of all three patterns and why Pool is the right choice.

---

### 2.1 Organization & Team Tables

#### Database Changes

```sql
CREATE TABLE IF NOT EXISTS organizations (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name         TEXT NOT NULL,
  slug         TEXT UNIQUE NOT NULL,
  plan         TEXT DEFAULT 'starter',   -- 'starter', 'pro', 'enterprise'
  settings     TEXT DEFAULT '{}',        -- JSON: feature flags, limits
  created_at   TEXT DEFAULT (datetime('now')),
  updated_at   TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS org_members (
  id        TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id    TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT DEFAULT 'editor',   -- 'admin', 'editor', 'viewer'
  joined_at TEXT DEFAULT (datetime('now')),
  UNIQUE(org_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_org_members_user ON org_members(user_id);
CREATE INDEX IF NOT EXISTS idx_org_members_org  ON org_members(org_id);

CREATE TABLE IF NOT EXISTS teams (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role    TEXT DEFAULT 'member',
  PRIMARY KEY (team_id, user_id)
);

CREATE TABLE IF NOT EXISTS org_invites (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  role       TEXT DEFAULT 'editor',
  token      TEXT UNIQUE NOT NULL,
  invited_by TEXT NOT NULL,
  accepted   INTEGER DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_org_invites_token ON org_invites(token);
```

#### Migration Strategy

Full migration SQL is documented in [GRUVEON-MULTITENANCY.md → Section 10](./GRUVEON-MULTITENANCY.md#10-migration-from-user-level-to-org-level). Summary:

1. Create org tables above
2. Auto-create a personal org for every existing user (`org_id = 'org_' + user_id`)
3. Add `org_id` column to all shared tables: `orbit_workflows`, `glean_data_sources`, `glean_agents`, `connectors`, `llm_configs`, `audit_log`
4. Backfill `org_id` on all rows from the personal org created in step 2
5. Update JWT issuance to include `org_id` + `role`
6. Update all API queries to filter by `org_id`
7. Rename Qdrant collections: `glean_{userId}` → `org_{orgId}_orbit`

---

### 2.2 RBAC — Role-Based Access Control

Full permission matrix is in [GRUVEON-MULTITENANCY.md → Section 8](./GRUVEON-MULTITENANCY.md#8-rbac--roles--permissions).

**New file:** `apps/api/src/services/rbac.ts`

```typescript
type Permission =
  | 'connectors:read'  | 'connectors:write'
  | 'workflows:read'   | 'workflows:run'   | 'workflows:write'
  | 'agents:read'      | 'agents:run'      | 'agents:write'
  | 'datasources:read' | 'datasources:write'
  | 'analytics:read'
  | 'audit:read'
  | 'members:manage';

const ROLE_PERMISSIONS: Record<string, Permission[] | ['*']> = {
  admin:  ['*'],
  editor: ['connectors:read', 'workflows:read', 'workflows:run', 'workflows:write',
           'agents:read', 'agents:run', 'agents:write',
           'datasources:read', 'datasources:write', 'analytics:read'],
  viewer: ['connectors:read', 'workflows:read', 'workflows:run',
           'agents:read', 'agents:run', 'datasources:read', 'analytics:read'],
};

export function can(role: string, permission: Permission): boolean
export function requirePermission(permission: Permission): MiddlewareHandler
```

Use `requirePermission()` as route middleware:
```typescript
app.delete('/v1/connectors/:id',
  authMiddleware,
  requirePermission('connectors:write'),
  handler
);
```

---

### 2.3 Connector Scope: Org-Level Sharing

Update `connectors` table: add `org_id` column.

```typescript
// Connector resolution order:
// 1. User's personal connector for this type (if exists)
// 2. Org's default connector for this type
// 3. Error: no connector available
export async function resolveConnector(type: string, userId: string, orgId: string)
```

All planets call `resolveConnector()` to get credentials — they never store connector config themselves.

---

### 2.4 Org-Level Qdrant Namespace Migration

**File:** `apps/ai-service/app/services/vectorstore.py`

Update collection naming convention:

```python
def get_collection_name(scope: str, org_id: str, app: str = None) -> str:
    if scope == 'shared':
        return f"org_{org_id}_shared"
    elif scope == 'app' and app:
        return f"org_{org_id}_{app}"
    else:
        return f"org_{org_id}_shared"
```

Migration: Rename existing collections from `glean_<userId>` → `org_{orgId}_orbit`.

---

### 2.5 Organization Management UI

**New pages:**
- `/settings/organization` — Org profile, name, plan
- `/settings/members` — Member list, invite, role change, remove
- `/settings/teams` — Team create/delete, member assignment

**Invite flow:**
1. Admin enters email at `/settings/members`
2. API creates invite token, sends email with link
3. Invitee clicks link → signs up or logs in → auto-joins org

---

### Phase 2 Deliverables Checklist

- [ ] `organizations`, `org_members`, `teams`, `team_members` tables created
- [ ] Personal org auto-created for all existing users on migration
- [ ] All data tables have `org_id` column backfilled
- [ ] RBAC middleware applied to all API routes
- [ ] Connector resolution uses org-level fallback
- [ ] Qdrant collections renamed to `org_{orgId}_*` scheme
- [ ] `/settings/organization` and `/settings/members` pages live
- [ ] Email invite flow working

---

## Phase 3 — Platform Services + Agent Builder

**Goal:** Build the central nervous system — Event Bus, Agent Builder (visual canvas for complex agents), Agent Registry at platform level, shared Knowledge Layer, Agent Memory System, and the cross-app SDK.

**Duration:** 8 weeks
**Team:** 2 engineers

---

### 3.1 Event Bus (Redis Streams)

#### Event Publisher

**New file:** `apps/api/src/services/events.ts`

```typescript
interface PlatformEvent {
  id: string;
  type: string;
  source_app: 'orbit' | 'shift' | 'sense' | 'system';
  org_id: string;
  user_id: string;
  payload: Record<string, any>;
  timestamp: string;
}

export async function emit(event: Omit<PlatformEvent, 'id' | 'timestamp'>): Promise<void>
export async function subscribe(
  eventType: string,
  handler: (event: PlatformEvent) => Promise<void>
): Promise<void>
```

#### Implementation using Redis Streams

```typescript
// Emit: XADD platform_events * type "orbit.workflow.completed" ...
// Subscribe: XREAD GROUP platform_consumers <app_name> ...
```

#### Standard Events to Implement in Phase 3

| Event Type | Emitted When | Payload |
|---|---|---|
| `orbit.workflow.completed` | Workflow run finishes | `{workflow_id, run_id, status, output}` |
| `orbit.index.finished` | Data source indexed | `{source_id, doc_count, collection}` |
| `agent.run.completed` | Agent execution done | `{agent_id, run_id, status, duration_ms}` |
| `connector.status.changed` | Connector goes up/down | `{connector_id, type, status}` |
| `sense.report.ready` | Wisdom report generated | `{report_id, org_id}` |

#### Event Subscription Examples

```typescript
// In Sense service: refresh dashboard when Orbit indexes new data
subscribe('orbit.index.finished', async (event) => {
  await refreshSenseDashboard(event.org_id);
  await writeAudit({ action: 'sense.auto_refresh', ... });
});

// In Orbit: trigger a workflow when Sense detects anomaly
subscribe('sense.anomaly.detected', async (event) => {
  const workflow = await findWorkflowByEventTrigger('sense.anomaly.detected', event.org_id);
  if (workflow) await runWorkflow(workflow.id, event.payload);
});
```

---

### 3.2 Agent Registry (Platform-Level)

#### Database Changes

Add columns to existing `glean_agents`:
```sql
ALTER TABLE glean_agents ADD COLUMN org_id TEXT;
ALTER TABLE glean_agents ADD COLUMN callable_by TEXT DEFAULT 'orbit';
-- callable_by: comma-separated app names or 'all'

ALTER TABLE glean_agents ADD COLUMN is_published INTEGER DEFAULT 0;
-- published agents appear in the platform-level Agent Registry
```

#### Agent Invocation API

**New file:** `apps/api/src/routes/agents-platform.ts`

| Method | Path | Description |
|---|---|---|
| GET | `/v1/agents` | List all published agents for org (cross-app) |
| POST | `/v1/agents/:id/run` | Run agent from any app |
| GET | `/v1/agents/:id/runs` | Get execution history |
| GET | `/v1/agents/:id/runs/:runId` | Get run detail |

The route replaces Orbit's `/api/orbit/agents/:agentId/run` — old route keeps working via alias.

#### Platform SDK — Agent Client

**New file:** `packages/sdk/src/agents.ts`

```typescript
export class AgentClient {
  constructor(private apiUrl: string, private token: string) {}

  async run(agentId: string, input: string, context?: Record<string, any>) {
    return fetch(`${this.apiUrl}/v1/agents/${agentId}/run`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ input, context, caller_app: this.callerApp }),
    }).then(r => r.json());
  }

  async list(filter?: { callable_by?: string }) {
    const qs = filter ? `?${new URLSearchParams(filter as any)}` : '';
    return fetch(`${this.apiUrl}/v1/agents${qs}`, {
      headers: { Authorization: `Bearer ${this.token}` },
    }).then(r => r.json());
  }
}
```

Used in Shift:
```typescript
const agentClient = new AgentClient(API_URL, token);
const result = await agentClient.run('agent_abc', 'Summarize today\'s performance');
```

---

### 3.3 Shared Knowledge Layer

#### Qdrant ACL Namespace Service

**New file:** `apps/ai-service/app/services/knowledge.py`

```python
class KnowledgeNamespace:
    SHARED = "shared"      # All apps can read
    ORBIT  = "orbit"       # Orbit private
    SENSE  = "sense"       # Sense private
    SHIFT  = "shift"       # Shift private

def get_collection(org_id: str, namespace: KnowledgeNamespace) -> str:
    return f"org_{org_id}_{namespace}"

def get_readable_collections(org_id: str, caller_app: str) -> list[str]:
    """Return collections this app is allowed to search."""
    shared = [get_collection(org_id, KnowledgeNamespace.SHARED)]
    app_private = [get_collection(org_id, caller_app)]
    return shared + app_private
```

#### Cross-App Search Endpoint

**New endpoint in AI Service:** `POST /v1/knowledge/search`

```python
class KnowledgeSearchRequest(BaseModel):
    query: str
    org_id: str
    caller_app: str        # 'orbit', 'shift', 'sense'
    namespaces: list[str] = []   # empty = all accessible
    limit: int = 10
    filter_payload: dict = {}

# Returns: results from all accessible collections, merged and re-ranked
```

---

### 3.4 Platform SDK (`packages/sdk`)

**New package:** `packages/sdk`

```
packages/sdk/
  src/
    index.ts             -- main export
    agents.ts            -- AgentClient
    knowledge.ts         -- KnowledgeClient
    events.ts            -- EventClient (subscribe to platform events)
    connectors.ts        -- ConnectorClient (resolve connector by type)
    audit.ts             -- AuditClient (write audit entries)
  package.json
  tsconfig.json
```

**Usage in any planet:**
```typescript
import { AgentClient, KnowledgeClient } from '@gruveon/sdk';

// Shift app example:
const knowledge = new KnowledgeClient(API_URL, token);
const results = await knowledge.search('quarterly revenue targets', { caller_app: 'shift' });

const agents = new AgentClient(API_URL, token);
const summary = await agents.run('analyst_agent', JSON.stringify(shiftData));
```

---

### 3.5 Agent Memory System

**What:** Implement the three-tier memory system that allows agents to remember across runs, share org-wide instructions, and pass state between workflow steps.

> **Architecture reference:** See [GRUVEON-ARCHITECTURE.md → Section 13](./GRUVEON-ARCHITECTURE.md#13-agent-memory-system) for the full design, data model, and privacy rules.

---

#### 3.5.1 Database Changes

**File:** `apps/api/src/services/database.ts`

```sql
CREATE TABLE IF NOT EXISTS agent_memories (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id       TEXT NOT NULL,
  agent_id     TEXT,               -- null = org-level memory
  user_id      TEXT,               -- null = agent/org scoped; set = user-personal
  scope        TEXT NOT NULL,      -- 'session' | 'user' | 'agent' | 'org'
  memory_type  TEXT DEFAULT 'fact',-- 'fact' | 'preference' | 'summary' | 'entity' | 'instruction'
  key          TEXT,               -- for exact key lookup; null for semantic-only entries
  value        TEXT NOT NULL,      -- JSON or plain text
  embedding_id TEXT,               -- Qdrant point ID if also vectorized
  source_run   TEXT,               -- run_id that created this memory
  importance   REAL DEFAULT 0.5,   -- 0.0–1.0; used by pruning job
  access_count INTEGER DEFAULT 0,
  last_accessed TEXT,
  expires_at   TEXT,               -- null = permanent
  created_at   TEXT DEFAULT (datetime('now')),
  updated_at   TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_memories_agent_scope ON agent_memories(agent_id, scope);
CREATE INDEX IF NOT EXISTS idx_memories_user_agent  ON agent_memories(user_id, agent_id);
CREATE INDEX IF NOT EXISTS idx_memories_org         ON agent_memories(org_id, scope);
CREATE INDEX IF NOT EXISTS idx_memories_key         ON agent_memories(agent_id, key);
```

**Qdrant namespaces (add to vectorstore.py naming convention):**
```
org_{orgId}_agent_memory          ← org-level collective/semantic memory (Tier 3)
org_{orgId}_orbit_agent_memory    ← agent-specific semantic memories (Tier 2)
```

---

#### 3.5.2 Memory Service (Python — AI Service)

**New file:** `apps/ai-service/app/services/memory.py`

```python
from dataclasses import dataclass
from typing import Any
import json

@dataclass
class MemoryEntry:
    id: str
    scope: str
    memory_type: str
    key: str | None
    value: Any
    importance: float

@dataclass
class MemoryContext:
    """Full memory context injected into agent at run start."""
    user: list[MemoryEntry]    # user-scoped memories for this user
    agent: list[MemoryEntry]   # agent-scoped shared memories
    org: list[MemoryEntry]     # org-wide instructions (top-N by relevance)
    session_id: str            # Redis key prefix for session memory

    def to_system_prompt_block(self) -> str:
        """Format all memories as a system prompt injection."""
        lines = ["[AGENT MEMORY — use this context to inform your response]"]
        if self.org:
            lines.append("\nCompany Instructions:")
            for m in self.org:
                lines.append(f"  - {m.value}")
        if self.user:
            lines.append("\nUser Preferences:")
            for m in self.user:
                lines.append(f"  - {m.key}: {m.value}")
        if self.agent:
            lines.append("\nAgent Context:")
            for m in self.agent:
                lines.append(f"  - {m.key}: {m.value}")
        lines.append("[END MEMORY]")
        return "\n".join(lines)


class MemoryService:

    async def load_run_context(
        self, agent_id: str, org_id: str, user_id: str, query: str
    ) -> MemoryContext:
        """Load all memory tiers at run start. Called by agent executor before first step."""
        user_mems  = await self._get_structured(agent_id, org_id, user_id, scope='user')
        agent_mems = await self._get_structured(agent_id, org_id, None,    scope='agent')
        org_mems   = await self._search_org_memory(org_id, query, top_k=5)
        session_id = f"session:{agent_id}:{org_id}"
        return MemoryContext(user=user_mems, agent=agent_mems, org=org_mems, session_id=session_id)

    async def read(
        self, agent_id: str, org_id: str, user_id: str | None,
        scope: str, key: str
    ) -> Any | None:
        """Exact key lookup from agent_memories."""
        row = await db.fetchone(
            """SELECT value, access_count FROM agent_memories
               WHERE agent_id = ? AND org_id = ? AND scope = ? AND key = ?
               AND (user_id = ? OR user_id IS NULL)
               AND (expires_at IS NULL OR expires_at > datetime('now'))""",
            [agent_id, org_id, scope, key, user_id]
        )
        if row:
            await db.run(
                "UPDATE agent_memories SET access_count = access_count + 1, last_accessed = datetime('now') WHERE agent_id = ? AND key = ?",
                [agent_id, key]
            )
            return json.loads(row['value'])
        return None

    async def search(
        self, agent_id: str, org_id: str, scope: str, query: str, top_k: int = 5
    ) -> list[MemoryEntry]:
        """Semantic search using Qdrant — finds most relevant memories by meaning."""
        collection = f"org_{org_id}_orbit_agent_memory"
        results = await qdrant.search(
            collection_name=collection,
            query_vector=await embed(query),
            query_filter={"must": [{"key": "agent_id", "match": {"value": agent_id}},
                                    {"key": "scope",    "match": {"value": scope}}]},
            limit=top_k
        )
        return [MemoryEntry(**r.payload) for r in results]

    async def write(
        self, agent_id: str | None, org_id: str, user_id: str | None,
        scope: str, key: str | None, value: Any, memory_type: str = 'fact',
        expires_at: str | None = None, also_embed: bool = False
    ) -> str:
        """Write a memory entry. Returns memory ID."""
        memory_id = generate_id()
        embedding_id = None

        if also_embed or scope == 'org':
            collection = f"org_{org_id}_agent_memory" if scope == 'org' else f"org_{org_id}_orbit_agent_memory"
            text = f"{key}: {value}" if key else str(value)
            embedding_id = await qdrant.upsert_point(
                collection_name=collection,
                point_id=memory_id,
                vector=await embed(text),
                payload={"agent_id": agent_id, "org_id": org_id, "scope": scope,
                         "memory_type": memory_type, "key": key, "value": str(value)}
            )

        await db.run(
            """INSERT INTO agent_memories
               (id, org_id, agent_id, user_id, scope, memory_type, key, value, embedding_id, expires_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(agent_id, scope, key) DO UPDATE SET
                 value = excluded.value, updated_at = datetime('now')""",
            [memory_id, org_id, agent_id, user_id, scope, memory_type,
             key, json.dumps(value), embedding_id, expires_at]
        )
        return memory_id

    async def write_run_summary(
        self, run_id: str, agent_id: str, org_id: str, user_id: str, summary: str
    ) -> None:
        """Auto-called at end of every agent run. Stores a summary for future context."""
        await self.write(
            agent_id=agent_id, org_id=org_id, user_id=user_id,
            scope='user', key=f"run_summary_{run_id}",
            value=summary, memory_type='summary',
            expires_at=None, also_embed=True   # embeddable so future runs can search it
        )

    async def delete(self, memory_id: str, org_id: str) -> None:
        """Remove memory entry and its Qdrant vector if present."""
        row = await db.fetchone("SELECT embedding_id FROM agent_memories WHERE id = ? AND org_id = ?", [memory_id, org_id])
        if row and row['embedding_id']:
            await qdrant.delete_points(collection_name=f"org_{org_id}_orbit_agent_memory", points=[row['embedding_id']])
        await db.run("DELETE FROM agent_memories WHERE id = ? AND org_id = ?", [memory_id, org_id])

    async def prune_old_memories(self, org_id: str) -> int:
        """Background job: delete low-importance, never-accessed, old memories."""
        result = await db.run(
            """DELETE FROM agent_memories
               WHERE org_id = ? AND importance < 0.2 AND access_count = 0
               AND created_at < datetime('now', '-90 days')""",
            [org_id]
        )
        return result.rowcount
```

---

#### 3.5.3 Session Memory (Redis)

**File:** `apps/ai-service/app/services/memory.py` (add to MemoryService)

```python
async def session_write(self, run_id: str, key: str, value: Any, ttl_seconds: int = 86400) -> None:
    """Write a value to session memory for this run. Auto-expires after 24h."""
    redis_key = f"session:{run_id}:{key}"
    await redis.set(redis_key, json.dumps(value), ex=ttl_seconds)

async def session_read(self, run_id: str, key: str) -> Any | None:
    """Read a value from session memory."""
    redis_key = f"session:{run_id}:{key}"
    raw = await redis.get(redis_key)
    return json.loads(raw) if raw else None

async def session_clear(self, run_id: str) -> None:
    """Clean up all session memory after run completes."""
    keys = await redis.keys(f"session:{run_id}:*")
    if keys:
        await redis.delete(*keys)
```

---

#### 3.5.4 Memory API Routes

**New file:** `apps/api/src/routes/memory.ts`

| Method | Path | Description |
|---|---|---|
| GET | `/v1/agents/:id/memory` | List all memories for agent (paginated) |
| GET | `/v1/agents/:id/memory/search?q=...` | Semantic search agent memories |
| DELETE | `/v1/agents/:id/memory/:memId` | Delete a specific memory entry |
| GET | `/v1/settings/org-memory` | List all org-level instructions |
| POST | `/v1/settings/org-memory` | Add new org instruction |
| DELETE | `/v1/settings/org-memory/:id` | Remove org instruction |

**AI Service memory endpoints:**

| Method | Path | Description |
|---|---|---|
| POST | `/memory/read` | Exact key read (called by agent executor) |
| POST | `/memory/write` | Write memory entry (called by Memory Write node) |
| POST | `/memory/search` | Semantic search (called by Memory Read node in semantic mode) |
| DELETE | `/memory/:id` | Delete memory + Qdrant vector |
| POST | `/memory/run-context` | Load full memory context at run start |

---

#### 3.5.5 Memory Injection in Agent Executor

**File:** `apps/ai-service/app/api/orbit_routes.py` (agent run handler)

```python
@router.post("/agents/{agent_id}/run")
async def run_agent(agent_id: str, request: AgentRunRequest):
    # 1. Load memory context before execution begins
    memory_ctx = await memory_service.load_run_context(
        agent_id=agent_id,
        org_id=request.org_id,
        user_id=request.user_id,
        query=request.input
    )

    # 2. Inject memory into system prompt
    system_prompt = agent.system_prompt + "\n\n" + memory_ctx.to_system_prompt_block()

    # 3. Execute agent with memory-enhanced prompt
    result = await execute_agent(agent_id, system_prompt, request.input, request.context)

    # 4. Auto-write run summary to persistent memory
    await memory_service.write_run_summary(
        run_id=result.run_id,
        agent_id=agent_id,
        org_id=request.org_id,
        user_id=request.user_id,
        summary=result.summary or result.output[:500]
    )

    # 5. Clean up session memory
    await memory_service.session_clear(result.run_id)

    return result
```

---

#### 3.5.6 Memory Prune Job

**New file:** `apps/api/src/services/memory-pruner.ts`

Runs weekly as a BullMQ scheduled job:

```typescript
// Enqueues for every active org
export async function scheduleMemoryPrune(): Promise<void> {
  const orgs = await db.query(`SELECT id FROM organizations WHERE is_active = 1`);
  for (const org of orgs) {
    await pruneQueue.add('memory.prune', { org_id: org.id }, {
      repeat: { cron: '0 3 * * 0' }  // Every Sunday at 3am UTC
    });
  }
}
```

The AI service handles the actual deletion via `MemoryService.prune_old_memories()`.

---

#### 3.5.7 Memory Management UI

**New tab** in agent detail page: `/orbit/agents/{agentId}` → "Memory" tab

- Three sections: User Memories | Agent Memories | Org Instructions
- Table per section: key, type badge, value preview, last accessed, created date
- Delete button per row (with confirm)
- Org Memory section visible only to Admins

**New settings page:** `/settings/org-memory`

- Plain-text editor for org instructions
- Each instruction shown as a card
- "Add Instruction" button → textarea → Save
- Instructions stored in Qdrant + `agent_memories` table with `scope = 'org'`

---

### Phase 3 Deliverables Checklist

- [ ] Redis Streams event bus: `emit()` and `subscribe()` working
- [ ] `orbit.workflow.completed` emitted on every workflow run
- [ ] `orbit.index.finished` emitted on every index completion
- [ ] Agent registry: `GET /v1/agents` returns agents callable by any app
- [ ] `POST /v1/agents/:id/run` callable from any app
- [ ] Qdrant namespace ACL: `get_readable_collections()` implemented
- [ ] Cross-app knowledge search endpoint working
- [ ] `packages/sdk` built and consumed by at least one planet (Orbit)
- [ ] Event subscriptions: Sense auto-refreshes on `orbit.index.finished`
- [ ] `agent_memories` table created with all indexes
- [ ] `org_{orgId}_agent_memory` Qdrant collection created on first org instruction
- [ ] `MemoryService.load_run_context()` called at start of every agent run
- [ ] `MemoryService.write_run_summary()` called at end of every agent run
- [ ] `MemoryService.session_write/read/clear()` working via Redis
- [ ] Memory Read / Write / Delete nodes available in Agent Builder canvas
- [ ] Memory API routes: list, search, delete working
- [ ] Org memory settings page live at `/settings/org-memory`
- [ ] Agent memory tab live in agent detail page
- [ ] Memory prune job scheduled (weekly, low-importance + old entries)

---

## Phase 4 — Enterprise Grade

**Goal:** Make Gruveon ready for enterprise customers — SSO, secret vault, full observability, complete connector library, external API access.

**Duration:** 8 weeks
**Team:** 2–3 engineers

---

### 4.1 SSO — SAML & OIDC

**New file:** `apps/api/src/routes/sso.ts`

#### SAML Flow
```
User → Gruveon Login → "Login with SSO"
  → Gruveon generates SAML AuthnRequest
  → Redirect to Customer's Identity Provider (Okta, Azure AD, Google Workspace)
  → IdP authenticates user
  → SAML Assertion POSTed to Gruveon `/v1/sso/saml/callback`
  → Gruveon validates assertion, extracts email + attributes
  → Creates or updates Gruveon user account
  → Issues Gruveon JWT
  → Redirects to app
```

#### OIDC Flow
```
User → "Login with [Provider]"
  → Gruveon redirects to OIDC provider (Google, Microsoft, Okta)
  → User authenticates at provider
  → Provider redirects back to `/v1/sso/oidc/callback?code=...`
  → Gruveon exchanges code for tokens, validates ID token
  → Creates/updates user account, issues Gruveon JWT
```

#### Database Changes
```sql
CREATE TABLE IF NOT EXISTS sso_configs (
  id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id      TEXT NOT NULL,
  provider    TEXT NOT NULL,    -- 'saml', 'google', 'microsoft', 'okta'
  config      TEXT NOT NULL,    -- Encrypted: cert, entity_id, client_id, client_secret
  is_active   INTEGER DEFAULT 1,
  created_at  TEXT DEFAULT (datetime('now'))
);
```

---

### 4.2 Secret Vault

**Goal:** Per-org encryption key envelopes, key rotation without data loss, vault-compatible interface.

#### Key Hierarchy
```
Platform Master Key  (KMS / env var for dev)
  └── Org Envelope Key  (one per org, stored in key_envelopes table)
        └── Data Encryption Keys  (used to encrypt individual secrets)
```

#### Database Changes
```sql
CREATE TABLE IF NOT EXISTS key_envelopes (
  id         TEXT PRIMARY KEY,
  org_id     TEXT UNIQUE NOT NULL,
  envelope   TEXT NOT NULL,   -- Org DEK encrypted with platform master key
  version    INTEGER DEFAULT 1,
  rotated_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
```

#### Key Rotation Process
1. Generate new Org DEK
2. Re-encrypt all `connectors.config` values for this org with new key
3. Update `key_envelopes.envelope` with new wrapped DEK
4. Increment version
5. Old key discarded

---

### 4.3 Full Observability Platform

#### Structured Logging

**File:** `apps/api/src/services/logger.ts`

Replace all `console.log` with a structured logger:
```typescript
logger.info('workflow.run', {
  org_id, user_id, workflow_id,
  duration_ms: Date.now() - start,
  step_count: steps.length,
  status: 'completed'
});
```

Output: JSON lines → aggregated by log collector (Datadog / CloudWatch / self-hosted Loki).

#### Metrics Collection

**New endpoints:**
```
GET /v1/metrics/llm-usage      → tokens, cost, latency by app/model/org
GET /v1/metrics/workflows      → run count, success rate, avg duration
GET /v1/metrics/agents         → invocations, success rate, top agents
GET /v1/metrics/connectors     → connector health, error rates
GET /v1/metrics/indexing       → jobs queued, processing, completed, failed
```

#### Observability Dashboard

New page: `/analytics` (or add tab to existing Sense analytics)

Panels:
- Platform Health (all services green/red)
- LLM Cost by App (stacked bar)
- Workflow Runs Timeline
- Agent Invocations Heatmap
- Connector Status Grid
- Top Errors (last 24h)

---

### 4.4 Complete Connector Library

Implement these connectors in Phase 4:

#### Data & Project Management

| Connector | Auth Type | Key API Operations |
|---|---|---|
| Google Drive | OAuth 2.0 | List files, download, watch changes |
| Confluence | API Token | Get spaces, pages, children |
| Notion | OAuth | Get databases, pages, blocks |
| Jira | API Token | Get issues, projects, comments |
| GitHub | OAuth / PAT | Get repos, issues, PRs, files |
| GitLab | OAuth / PAT | Get projects, issues, MRs |

#### Communication

| Connector | Auth Type | Key API Operations |
|---|---|---|
| Slack | OAuth | Send messages, read channels, webhooks |
| MS Teams | MS Graph | Send messages, read channels |
| Twilio | API Key | Send SMS, WhatsApp |
| SendGrid | API Key | Send transactional email |

#### Databases

| Connector | Auth Type | Key Operations |
|---|---|---|
| PostgreSQL | Connection string | Query, insert, schema read |
| MySQL | Connection string | Query, insert, schema read |
| MongoDB | Connection string | Find, aggregate |
| Snowflake | Account + key | Query, warehouse management |

Each connector gets:
1. A `connector_type` constant
2. A `test()` function (validate credentials + connectivity)
3. A `fetch()` function (pull data for indexing)
4. An icon + description for the Connectors Hub UI

---

### 4.5 External API — Full Public API Suite

**What:** Open Gruveon to external systems. Any third-party app, customer system, or automation tool can invoke agents, trigger workflows, query data, and receive webhook callbacks.

**Prerequisite:** Phase 1.5 created the `api_keys` table and key management UI. Phase 2 added `org_id` to all data. Phase 3 built the Agent Registry and knowledge layer. Phase 4 wires them all together under authenticated external endpoints.

---

#### 4.5.1 API Key Auth Middleware

**File:** `apps/api/src/middleware/api-key-auth.ts`

```typescript
export const apiKeyAuth: MiddlewareHandler = async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader?.startsWith('Bearer gvn_')) {
    return c.json({ error: 'missing_api_key' }, 401);
  }

  const rawKey = authHeader.replace('Bearer ', '');
  const result = await validateApiKey(rawKey);

  if (!result) {
    return c.json({ error: 'invalid_api_key' }, 401);
  }

  // Attach to context for downstream handlers
  c.set('apiKey', result);      // { keyId, orgId, scopes, rateLimit }
  c.set('orgId', result.orgId);
  await next();
};

export const requireScope = (scope: string): MiddlewareHandler => async (c, next) => {
  const apiKey = c.get('apiKey');
  if (!apiKey.scopes.includes(scope) && !apiKey.scopes.includes('*')) {
    return c.json({ error: 'insufficient_scope', required: scope }, 403);
  }
  await next();
};
```

Apply to all `/v1/external/*` routes:
```typescript
app.use('/v1/external/*', apiKeyAuth);
```

---

#### 4.5.2 Rate Limiting

**File:** `apps/api/src/middleware/rate-limit.ts`

Uses Redis sliding window counter per API key:

```typescript
export const rateLimitByApiKey: MiddlewareHandler = async (c, next) => {
  const apiKey = c.get('apiKey');
  const key = `ratelimit:${apiKey.keyId}`;
  const limit = apiKey.rateLimit;   // from api_keys.rate_limit

  const count = await redis.incr(key);
  if (count === 1) await redis.expire(key, 60);  // 1-minute window

  c.header('X-RateLimit-Limit', String(limit));
  c.header('X-RateLimit-Remaining', String(Math.max(0, limit - count)));
  c.header('X-RateLimit-Reset', String(Math.floor(Date.now() / 1000) + 60));

  if (count > limit) {
    return c.json({ error: 'rate_limit_exceeded', retry_after_seconds: 60 }, 429);
  }

  await next();
};
```

---

#### 4.5.3 External API Routes

**New file:** `apps/api/src/routes/external.ts`

```typescript
import { Hono } from 'hono';
import { apiKeyAuth, requireScope } from '../middleware/api-key-auth';
import { rateLimitByApiKey } from '../middleware/rate-limit';

const external = new Hono();
external.use('*', apiKeyAuth, rateLimitByApiKey);

// ── Agents ──────────────────────────────────────────────────────────────────

// List all published agents available to this org
external.get('/agents', requireScope('agents:read'), async (c) => {
  const orgId = c.get('orgId');
  const agents = await db.query(
    `SELECT id, name, description, callable_by, created_at
     FROM glean_agents WHERE org_id = ? AND is_published = 1`,
    [orgId]
  );
  return c.json({ agents, count: agents.length });
});

// Invoke an agent
external.post('/agents/:agentId/run', requireScope('agents:run'), async (c) => {
  const { agentId } = c.req.param();
  const { input, context, webhook_url } = await c.req.json();
  const orgId = c.get('orgId');
  const keyId = c.get('apiKey').keyId;

  // Enqueue agent run as BullMQ job
  const job = await agentQueue.add('agent.run.external', {
    agent_id: agentId, org_id: orgId, input, context,
    caller: 'external', api_key_id: keyId, webhook_url
  });

  const runId = job.id;
  await logApiUsage(keyId, orgId, '/v1/external/agents/:id/run', 'POST', 202);
  await writeAudit({ orgId, action: 'agent.run', resourceType: 'agent', resourceId: agentId, sourceApp: 'external' });

  return c.json({ run_id: runId, agent_id: agentId, status: 'queued',
    poll_url: `/v1/external/agents/${agentId}/runs/${runId}` }, 202);
});

// Get agent run result
external.get('/agents/:agentId/runs/:runId', requireScope('agents:read'), async (c) => {
  const { runId } = c.req.param();
  const job = await agentQueue.getJob(runId);
  const state = await job?.getState();

  if (!job) return c.json({ error: 'run_not_found' }, 404);

  return c.json({
    run_id: runId,
    status: state,
    output: state === 'completed' ? job.returnvalue : null,
    error:  state === 'failed'    ? job.failedReason : null,
  });
});

// ── Workflows ────────────────────────────────────────────────────────────────

// List triggerable workflows
external.get('/workflows', requireScope('workflows:list'), async (c) => {
  const orgId = c.get('orgId');
  const workflows = await db.query(
    `SELECT id, name, description, created_at FROM orbit_workflows WHERE org_id = ?`,
    [orgId]
  );
  return c.json({ workflows, count: workflows.length });
});

// Trigger a workflow
external.post('/workflows/:workflowId/trigger', requireScope('workflows:trigger'), async (c) => {
  const { workflowId } = c.req.param();
  const { input, webhook_url } = await c.req.json();
  const orgId = c.get('orgId');
  const keyId = c.get('apiKey').keyId;

  const job = await workflowQueue.add('workflow.run.external', {
    workflow_id: workflowId, org_id: orgId, input,
    caller: 'external', api_key_id: keyId, webhook_url
  });

  const runId = job.id;
  await logApiUsage(keyId, orgId, '/v1/external/workflows/:id/trigger', 'POST', 202);
  await writeAudit({ orgId, action: 'workflow.trigger', resourceType: 'workflow', resourceId: workflowId, sourceApp: 'external' });

  return c.json({ run_id: runId, workflow_id: workflowId, status: 'queued',
    poll_url: `/v1/external/workflows/runs/${runId}` }, 202);
});

// Poll workflow run status
external.get('/workflows/runs/:runId', requireScope('workflows:read'), async (c) => {
  const { runId } = c.req.param();
  const job = await workflowQueue.getJob(runId);
  if (!job) return c.json({ error: 'run_not_found' }, 404);

  return c.json({
    run_id: runId,
    status: await job.getState(),
    output: (await job.getState()) === 'completed' ? job.returnvalue : null,
  });
});

// ── Data ─────────────────────────────────────────────────────────────────────

// Ingest data for indexing
external.post('/data/ingest', requireScope('data:ingest'), async (c) => {
  const { documents, namespace = 'shared' } = await c.req.json();
  const orgId = c.get('orgId');
  // Enqueue indexing job — same pipeline as Orbit data source indexing
  const job = await indexingQueue.add('data.ingest.external', { org_id: orgId, documents, namespace });
  return c.json({ job_id: job.id, status: 'queued', document_count: documents.length }, 202);
});

// Query org knowledge (RAG search)
external.post('/data/query', requireScope('data:query'), async (c) => {
  const { query, limit = 10, namespace } = await c.req.json();
  const orgId = c.get('orgId');
  // Forward to AI service knowledge search
  const results = await aiService.post('/v1/knowledge/search', { query, org_id: orgId, caller_app: 'external', limit, namespaces: namespace ? [namespace] : [] });
  return c.json(results);
});

// ── Webhooks ─────────────────────────────────────────────────────────────────

external.get('/webhooks',      requireScope('webhooks:register'), listWebhooks);
external.post('/webhooks',     requireScope('webhooks:register'), createWebhook);
external.delete('/webhooks/:id', requireScope('webhooks:register'), deleteWebhook);

export default external;
```

Register in `apps/api/src/index.ts`:
```typescript
import external from './routes/external';
app.route('/v1/external', external);
```

---

#### 4.5.4 Outbound Webhook Dispatcher

**New file:** `apps/api/src/services/webhook-dispatcher.ts`

Called by the job queue worker when a run completes:

```typescript
export async function dispatchWebhook(
  webhookUrl: string,
  event: string,
  payload: Record<string, any>,
  secret: string
): Promise<void> {
  const body = JSON.stringify({ event, ...payload, timestamp: new Date().toISOString() });
  const signature = createHmac('sha256', secret).update(body).digest('hex');

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Gruveon-Signature': `sha256=${signature}`,
      'X-Gruveon-Timestamp': String(Math.floor(Date.now() / 1000)),
      'X-Gruveon-Event': event,
    },
    body,
    signal: AbortSignal.timeout(10_000),  // 10 second timeout
  });

  if (!response.ok) {
    // Increment failure_count in external_webhooks
    // Auto-disable webhook after 10 consecutive failures
    await handleWebhookFailure(webhookUrl, response.status);
  }
}
```

**Retry policy:** On failure, retry 3 times with exponential backoff (1s, 5s, 30s) using BullMQ job retries.

---

#### 4.5.5 Usage Logging Helper

**File:** `apps/api/src/services/api-keys.ts` (add to existing file)

```typescript
export async function logApiUsage(
  keyId: string, orgId: string, endpoint: string, method: string,
  statusCode: number, extras?: { tokensUsed?: number; latencyMs?: number; errorCode?: string }
): Promise<void> {
  await db.run(
    `INSERT INTO api_key_usage_log (id, key_id, org_id, endpoint, method, status_code, tokens_used, latency_ms, error_code)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [randomId(), keyId, orgId, endpoint, method, statusCode,
     extras?.tokensUsed ?? 0, extras?.latencyMs ?? null, extras?.errorCode ?? null]
  );
  // Also update api_keys.last_used_at
  await db.run(`UPDATE api_keys SET last_used_at = datetime('now') WHERE id = ?`, [keyId]);
}
```

---

#### 4.5.6 External Webhook Table

Add to database migrations:

```sql
CREATE TABLE IF NOT EXISTS external_webhooks (
  id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id         TEXT NOT NULL,
  key_id         TEXT REFERENCES api_keys(id) ON DELETE CASCADE,
  name           TEXT NOT NULL,
  url            TEXT NOT NULL,
  secret         TEXT NOT NULL,          -- HMAC signing secret (stored encrypted)
  events         TEXT NOT NULL,          -- JSON: ["workflow.completed", "agent.run.completed"]
  is_active      INTEGER DEFAULT 1,
  last_called_at TEXT,
  failure_count  INTEGER DEFAULT 0,
  created_at     TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_ext_webhooks_org ON external_webhooks(org_id);
```

---

#### 4.5.7 Usage Dashboard in Settings

Add "API Usage" tab to `/settings/api-keys`:

- Chart: requests per day (last 30 days), per key
- Table: recent calls with endpoint, status code, latency, timestamp
- Aggregate: total requests this month, total tokens consumed, error rate

```
┌──────────────────────────────────────────────────────────────┐
│  API Key Usage — Salesforce Integration                      │
├──────────────────────────────────────────────────────────────┤
│  This month: 4,231 requests  ·  99.2% success  ·  842K tokens│
├──────────────────────────────────────────────────────────────┤
│  [Chart: requests per day]                                   │
├──────────────────────────────────────────────────────────────┤
│  Recent Calls                                                │
│  POST /agents/run       200  234ms   2 mins ago              │
│  POST /workflows/trigger 202  12ms   8 mins ago              │
│  POST /data/query        200  890ms  15 mins ago             │
└──────────────────────────────────────────────────────────────┘
```

---

### Phase 4 Deliverables Checklist

- [ ] SAML 2.0 SSO working with at least one identity provider
- [ ] OIDC SSO working (Google, Microsoft)
- [ ] Per-org encryption key envelopes implemented
- [ ] Key rotation script written and tested
- [ ] Structured logger replacing all console.log calls
- [ ] Metrics endpoints returning real data
- [ ] Observability dashboard live in app
- [ ] Google Drive connector implemented + tested
- [ ] Jira connector implemented + tested
- [ ] Slack connector implemented + tested
- [ ] PostgreSQL connector (query + index) implemented
- [ ] `apiKeyAuth` middleware validating `gvn_` prefixed keys on all `/v1/external/*` routes
- [ ] Rate limiting middleware using Redis sliding window per key
- [ ] `GET /v1/external/agents` and `POST /v1/external/agents/:id/run` working
- [ ] `POST /v1/external/workflows/:id/trigger` and poll endpoint working
- [ ] `POST /v1/external/data/ingest` and `POST /v1/external/data/query` working
- [ ] `external_webhooks` table created
- [ ] `dispatchWebhook()` called on workflow + agent run completion
- [ ] Webhook HMAC-SHA256 signature verified in at least one test receiver
- [ ] `logApiUsage()` writing to `api_key_usage_log` on every external call
- [ ] API usage dashboard tab live in `/settings/api-keys`
- [ ] All external endpoints write to `audit_log` with `sourceApp: 'external'`

---

## Phase 5 — Ecosystem & Marketplace

**Goal:** Open Gruveon to the community. Connector marketplace, agent templates, new planets, public API docs.

**Duration:** Ongoing (8+ weeks)

---

### 5.1 Connector Marketplace

A catalog of community-built and Gruveon-verified connectors.

```
/connectors/marketplace
  ├── Featured  (Gruveon-verified, enterprise-grade)
  ├── Community (user-submitted, use at own risk)
  └── My Connectors (installed from marketplace)
```

**Connector Packaging Format:**
```json
{
  "name": "Zendesk",
  "type": "zendesk",
  "category": "crm",
  "version": "1.0.0",
  "author": "Gruveon",
  "config_schema": {
    "subdomain": { "type": "string", "required": true },
    "api_token":  { "type": "secret", "required": true }
  },
  "test_fn": "src/test.ts",
  "fetch_fn": "src/fetch.ts"
}
```

---

### 5.2 Agent Templates

Pre-built agents ready to deploy with one click:

| Template | Description | Tools Used |
|---|---|---|
| Customer Support Bot | Answers from indexed docs + CRM | search, ask, email |
| Sales Intelligence Agent | Researches prospects from web + CRM | search, http_request, salesforce |
| Data Analyst | Queries databases + generates charts | sql_query, chart, ask |
| Meeting Summarizer | Summarizes transcripts + creates tasks | ask, jira.create_issue |
| Compliance Checker | Reviews documents for policy violations | search, ask, slack.notify |

---

### 5.3 New Planet: Gruveon Build

A no-code/low-code app builder — users create internal tools that can embed Orbit workflows, Shift schedules, and Sense charts.

```
Build
  ├── Canvas (drag-drop UI builder)
  ├── Data Sources (connect to any connector)
  ├── Logic (if/else, loops — powered by Orbit workflows)
  └── Deploy (embed in Slack, publish as URL, iframe)
```

---

### 5.4 Developer Portal & Public API Documentation

**New route:** `/docs` (or `developers.gruveon.com`)

Auto-generated from OpenAPI spec using `@hono/zod-openapi`:

```typescript
// Every external route defined with full schema:
external.openapi(
  createRoute({
    method: 'post',
    path: '/agents/{agentId}/run',
    tags: ['Agents'],
    security: [{ ApiKeyAuth: [] }],
    request: {
      params: z.object({ agentId: z.string() }),
      body: { content: { 'application/json': { schema: AgentRunRequestSchema } } },
    },
    responses: {
      202: { content: { 'application/json': { schema: AgentRunResponseSchema } } },
    },
  }),
  handler
);
```

Documentation site includes:
- Authentication guide (API key setup, scopes reference)
- Rate limits and error codes reference
- Code examples for every endpoint in: cURL, Python, TypeScript, Node.js
- Interactive "Try it" button (uses test key)
- Webhook integration guide with verification examples
- Changelog for `/v1/` → `/v2/` migrations

---

### 5.5 npm SDK Package

**Package:** `@gruveon/sdk` — published to npm, usable from any Node.js / TypeScript project.

```typescript
import { GruveonClient } from '@gruveon/sdk';

const gruveon = new GruveonClient({
  apiKey: 'gvn_live_xxxx...',
  baseUrl: 'https://app.gruveon.com',
});

// Invoke an agent
const result = await gruveon.agents.run('agt_support', {
  input: 'What is the refund policy?',
  context: { customer_tier: 'enterprise' },
});

// Trigger a workflow
const run = await gruveon.workflows.trigger('wf_abc', {
  input: { customer_id: 'C-001' },
  onComplete: (result) => console.log(result),  // webhook handled internally
});

// Search org knowledge
const results = await gruveon.data.query('quarterly revenue targets');
```

SDK modules:
```
@gruveon/sdk
  ├── GruveonClient      — main entry point
  ├── agents             — run, list, get run status
  ├── workflows          — trigger, list, poll
  ├── data               — ingest, query
  ├── webhooks           — register, list, verify signature
  └── errors             — typed error classes (RateLimitError, ScopeError, etc.)
```

---

### Phase 5 Deliverables Checklist

- [ ] Connector marketplace UI live at `/connectors/marketplace`
- [ ] Connector packaging format documented + 3 community connectors submitted
- [ ] 5 agent templates available in Agent Registry
- [ ] OpenAPI spec auto-generated for all `/v1/external/*` routes using `@hono/zod-openapi`
- [ ] Public API docs hosted and accessible (hosted or at `/docs`)
- [ ] All endpoints have cURL + TypeScript code examples in docs
- [ ] Webhook verification guide published with working code sample
- [ ] `@gruveon/sdk` published to npm (or internal registry)
- [ ] SDK covers: agents.run, workflows.trigger, data.query, webhooks.verify
- [ ] SDK has TypeScript types for all request/response shapes

---

## Technical Debt & Maintenance

These items should be addressed incrementally across all phases:

### Database

- [ ] **Migrate SQLite → PostgreSQL** for production (Phase 2–3)
  - SQLite is excellent for development but single-writer limit becomes a bottleneck at scale
  - Use `pg` or `postgres` npm package, Drizzle ORM for type-safe queries
  - Qdrant remains for vectors

- [ ] **Add DB migrations tooling** — use a migration runner (e.g., `node-pg-migrate` or `drizzle-kit`) instead of raw SQL in startup code

### Frontend

- [ ] **`packages/ui` shared component library** — move shadcn components from `apps/web` to `packages/ui` (Phase 2)
- [ ] **React Query / TanStack Query** for server state management — replace manual `useState` + `useEffect` fetch patterns
- [ ] **Error Boundary components** — wrap all major page sections

### API

- [ ] **Request validation with Zod** on all routes (some routes currently do ad-hoc validation)
- [ ] **Circuit breakers** for AI service calls — if AI service is down, return a clear error instead of hanging
- [ ] **Response caching** — cache frequent LLM responses (e.g., same question + same context = same answer)

### AI Service

- [ ] **Async endpoint pattern** for long operations — instead of blocking on `/orbit/workflow/run`, return a `run_id` immediately and poll for result
- [ ] **Model routing** — route requests to cheapest capable model based on task type (embeddings → Ada, simple tasks → GPT-3.5, complex → GPT-4o)

---

## File Structure After All Phases

```
gruveon/
├── apps/
│   ├── web/                       # Next.js frontend
│   │   └── src/app/(app)/
│   │       ├── connectors/        # Phase 1: Connectors Hub
│   │       ├── orbit/             # Existing + Phase 1 scheduler UI
│   │       ├── shift/             # Planet
│   │       ├── sense/             # Planet
│   │       ├── settings/
│   │       │   ├── organization/  # Phase 2: Org management
│   │       │   ├── members/       # Phase 2: Member management
│   │       │   ├── api-keys/      # Phase 1: Key management UI (expanded Phase 4)
│   │       │   ├── org-memory/    # Phase 3: Org-wide agent instructions editor
│   │       │   └── sso/           # Phase 4: SSO config
│   │       └── analytics/         # Phase 4: Observability dashboard
│   │
│   ├── api/                       # Node.js/Hono API
│   │   └── src/
│   │       ├── routes/
│   │       │   ├── connectors.ts       # Phase 1
│   │       │   ├── scheduler.ts        # Phase 1
│   │       │   ├── audit.ts            # Phase 1
│   │       │   ├── api-keys.ts         # Phase 1: Key management CRUD
│   │       │   ├── external.ts         # Phase 4: Full /v1/external/* suite
│   │       │   ├── agents-platform.ts  # Phase 3
│   │       │   ├── knowledge.ts        # Phase 3
│   │       │   ├── memory.ts           # Phase 3: Memory CRUD + org memory
│   │       │   ├── sso.ts              # Phase 4
│   │       │   └── metrics.ts          # Phase 4
│   │       ├── middleware/
│   │       │   ├── api-key-auth.ts     # Phase 4: Key validation + scope check
│   │       │   └── rate-limit.ts       # Phase 4: Redis sliding window
│   │       └── services/
│   │           ├── audit.ts            # Phase 1
│   │           ├── api-keys.ts         # Phase 1: generateApiKey, validateApiKey, logApiUsage
│   │           ├── webhook-dispatcher.ts  # Phase 4: outbound webhook + HMAC sign
│   │           ├── rbac.ts             # Phase 2
│   │           ├── scheduler.ts        # Phase 1
│   │           ├── events.ts           # Phase 3
│   │           ├── memory-pruner.ts    # Phase 3: weekly low-importance memory prune job
│   │           ├── vault.ts            # Phase 4
│   │           └── logger.ts           # Phase 4
│   │
│   └── ai-service/                # Python FastAPI
│       └── app/
│           ├── services/
│           │   ├── knowledge.py        # Phase 3: namespace ACL
│           │   └── memory.py           # Phase 3: MemoryService (all 3 tiers)
│           └── api/
│               ├── knowledge_routes.py # Phase 3
│               └── memory_routes.py    # Phase 3: /memory/* endpoints
│
├── packages/
│   ├── shared/                    # Existing: TypeScript types
│   │   └── src/
│   │       └── api-key-scopes.ts  # Phase 1: Scope constants shared across services
│   ├── ui/                        # Phase 2: Shared component library
│   └── sdk/                       # Phase 3 (internal) + Phase 5 (public npm)
│       └── src/
│           ├── index.ts           # GruveonClient entry point
│           ├── agents.ts          # agents.run, agents.list
│           ├── workflows.ts       # workflows.trigger, workflows.poll
│           ├── data.ts            # data.ingest, data.query
│           ├── webhooks.ts        # webhooks.register, webhooks.verify
│           └── errors.ts          # Typed error classes
│
└── docs/
    ├── GRUVEON-ARCHITECTURE.md    # Architecture reference (incl. Section 12: External API)
    ├── GRUVEON-IMPLEMENTATION.md  # This file
    ├── GRUVEON-MULTITENANCY.md    # Multi-tenancy deep dive
    ├── GRUVEON-REVIEW.md          # Vision assessment
    └── api/                       # Phase 5: OpenAPI specs + generated docs
        ├── openapi.json           # Auto-generated from @hono/zod-openapi
        └── webhooks.md            # Webhook integration guide
```

---

*Implementation plan maintained by the Gruveon Platform Team.*
*Last updated: February 2026*
