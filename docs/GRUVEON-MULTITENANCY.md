# Gruveon — Multi-Tenancy Architecture

> **Version:** 1.0
> **Date:** February 2026
> **Related Docs:** [GRUVEON-ARCHITECTURE.md](./GRUVEON-ARCHITECTURE.md) · [GRUVEON-IMPLEMENTATION.md](./GRUVEON-IMPLEMENTATION.md)

---

## Table of Contents

1. [What Is Multi-Tenancy?](#1-what-is-multi-tenancy)
2. [The Three Patterns — Which One Gruveon Uses](#2-the-three-patterns--which-one-gruveon-uses)
3. [Gruveon's Tenant Model](#3-gruveons-tenant-model)
4. [How a Company Onboards](#4-how-a-company-onboards)
5. [What Is Shared at Org Level vs. Personal Level](#5-what-is-shared-at-org-level-vs-personal-level)
6. [Database Design](#6-database-design)
7. [Vector Store Multi-Tenancy (Qdrant)](#7-vector-store-multi-tenancy-qdrant)
8. [RBAC — Roles & Permissions](#8-rbac--roles--permissions)
9. [Auth Flow with Org Context](#9-auth-flow-with-org-context)
10. [Migration from User-Level to Org-Level](#10-migration-from-user-level-to-org-level)
11. [Security Rules — Never Break These](#11-security-rules--never-break-these)

---

## 1. What Is Multi-Tenancy?

Multi-tenancy means **one deployed instance of Gruveon serves many companies simultaneously**, with complete data isolation between them.

Without multi-tenancy:
```
Company A signs up → gets their own server deployment
Company B signs up → gets their own server deployment
Company C signs up → gets their own server deployment
```
This is expensive, unscalable, and hard to maintain.

With multi-tenancy:
```
Company A  ─────┐
Company B  ──── ┼──► Single Gruveon deployment  (fully isolated data)
Company C  ─────┘
```
One deployment serves all companies. Each company sees **only their own data** — as if they had their own private instance.

---

## 2. The Three Patterns — Which One Gruveon Uses

### Pattern A — Silo (Database per Tenant)

```
┌──────────────┐   ┌──────────────┐   ┌──────────────┐
│  Database    │   │  Database    │   │  Database    │
│  Acme Corp   │   │  Beta Ltd    │   │  Gamma Inc   │
└──────────────┘   └──────────────┘   └──────────────┘
```

**Pros:** Maximum isolation. Easy per-customer backup and deletion.
**Cons:** Extremely expensive. Schema migrations must run N times. Impossible to manage at scale.
**Used by:** Very large enterprise SaaS where compliance mandates it (banks, healthcare at petabyte scale).

---

### Pattern B — Bridge (Schema per Tenant)

```
┌──────────────────────────────────────────────────┐
│              Single Database Server              │
│  schema_acme  │  schema_beta  │  schema_gamma    │
│  ──────────── │ ────────────  │  ─────────────   │
│  workflows    │  workflows    │  workflows       │
│  agents       │  agents       │  agents          │
└──────────────────────────────────────────────────┘
```

**Pros:** Good isolation at the schema level.
**Cons:** Complex migrations (apply per schema). PostgreSQL supports it, SQLite does not. Gets unwieldy at 100+ tenants.
**Used by:** Some enterprise software that needs strong isolation without a full DB per tenant.

---

### Pattern C — Pool (Shared Schema + org_id) ← **GRUVEON USES THIS**

```
┌──────────────────────────────────────────────┐
│            Single Database                   │
│                                              │
│  workflows                                   │
│  ┌──────────┬──────────────────────────────┐ │
│  │ org_id   │  name              │ status  │ │
│  ├──────────┼────────────────────┼─────────┤ │
│  │ acme_001 │  Sales Pipeline    │ active  │ │
│  │ acme_001 │  Weekly Report     │ active  │ │
│  │ beta_002 │  HR Onboarding     │ active  │ │  ← Beta NEVER sees Acme rows
│  │ beta_002 │  Support Bot       │ active  │ │
│  │ gama_003 │  Invoice Processor │ draft   │ │
│  └──────────┴────────────────────┴─────────┘ │
│                                              │
│  data_sources                                │
│  ┌──────────┬──────────────────────────────┐ │
│  │ org_id   │  name              │ type    │ │
│  ├──────────┼────────────────────┼─────────┤ │
│  │ acme_001 │  Salesforce Org    │ sf      │ │
│  │ beta_002 │  SharePoint Docs   │ sp      │ │
│  └──────────┴────────────────────┴─────────┘ │
└──────────────────────────────────────────────┘
```

**The Rule:** `org_id` column on every shared table. Every query filters by it. This is the wall between tenants.

**Pros:**
- One schema migration applies to all customers at once
- Most cost-efficient — N companies, 1 database
- Easy to add new tenants (just a new row in `organizations`)
- Standard for modern SaaS — Slack, Notion, Intercom, HubSpot all use this
- SQLite-compatible today; PostgreSQL Row Level Security (RLS) enforces it in production

**Cons:**
- A missed `WHERE org_id = ?` filter is a data leak (mitigated by RLS in PostgreSQL)
- Single database becomes a bottleneck at very large scale (solvable by sharding later)

**Used by:** Virtually all modern SaaS companies at startup and growth stage.

---

## 3. Gruveon's Tenant Model

```
┌─────────────────────────────────────────────────────────────┐
│                    ORGANIZATION  (Tenant)                   │
│                                                             │
│  id: acme_001  ·  name: Acme Corp  ·  plan: pro            │
│  slug: acme-corp  ·  settings: { max_users: 50, ... }      │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                     TEAMS  (optional)               │   │
│  │  Sales Team  ·  Engineering Team  ·  HR Team        │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │                    MEMBERS (Users)                  │   │
│  │                                                     │   │
│  │  John      →  Admin   (full control)                │   │
│  │  Sarah     →  Editor  (create, run, edit)           │   │
│  │  Mike      →  Viewer  (read and run only)           │   │
│  │  Lisa      →  Editor  (create, run, edit)           │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  SHARED RESOURCES  (visible to all members by role)        │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐ ┌───────────┐  │
│  │Connectors │ │Workflows  │ │   Data    │ │  Agents   │  │
│  │(LLM, Vec, │ │(Orbit     │ │  Sources  │ │(Registry) │  │
│  │ SF, etc.) │ │ Canvas)   │ │(Indexed)  │ │           │  │
│  └───────────┘ └───────────┘ └───────────┘ └───────────┘  │
│  ┌───────────┐ ┌───────────┐ ┌───────────┐                │
│  │Knowledge  │ │ Analytics │ │ Audit Log │                │
│  │   Base    │ │ (Sense)   │ │(Admin only│                │
│  └───────────┘ └───────────┘ └───────────┘                │
└─────────────────────────────────────────────────────────────┘
```

**Key insight:** The Organization is the unit of tenancy — not the individual user. When Sarah creates a workflow, every Editor and Admin in Acme Corp can see and use it. When John adds a Salesforce connector, every member of Acme can use that connector.

---

## 4. How a Company Onboards

### Step 1 — First User Signs Up

```
John (CTO, Acme Corp) visits gruveon.io/signup
  ↓
Fills in: Name, Email, Company Name, Password
  ↓
System creates:
  users row:          { id: user_001, email: john@acme.com, ... }
  organizations row:  { id: acme_001, name: "Acme Corp", slug: "acme-corp" }
  org_members row:    { org_id: acme_001, user_id: user_001, role: "admin" }
  ↓
John's JWT now contains: { user_id: user_001, org_id: acme_001, role: "admin" }
  ↓
John lands on Gruveon dashboard — empty org, ready to configure
```

### Step 2 — Admin Invites Team Members

```
John → Settings → Members → "Invite Member"
  ↓
Enters: sarah@acme.com, role: Editor
  ↓
System creates:
  org_invites row: { org_id: acme_001, email: sarah@acme.com, token: "xyz...", role: "editor" }
  ↓
Email sent to sarah@acme.com:
  "John invited you to join Acme Corp on Gruveon → [Accept Invite]"
  ↓
Sarah clicks link → signup page pre-filled with email
  ↓
Sarah creates password → account created
  ↓
System creates:
  users row:       { id: user_002, email: sarah@acme.com, ... }
  org_members row: { org_id: acme_001, user_id: user_002, role: "editor" }
  ↓
Sarah's JWT: { user_id: user_002, org_id: acme_001, role: "editor" }
  ↓
Sarah sees ALL of Acme's existing workflows, data sources, agents immediately
```

### Step 3 — Shared Workspace in Action

```
Sarah creates Orbit workflow "Lead Enrichment"
  → stored: { org_id: acme_001, created_by: user_002, name: "Lead Enrichment" }
  → John logs in → sees "Lead Enrichment" in his workflow list ✓
  → Mike (Viewer) logs in → can see and run it, cannot edit ✓

John adds OpenAI connector (GPT-4o key)
  → stored: { org_id: acme_001, type: "openai", ... }
  → Sarah's workflow automatically uses this connector ✓
  → No one needs to add their own API key ✓

Mike runs a Knowledge Base search
  → searches org_acme_001_orbit Qdrant collection
  → returns ONLY Acme Corp documents ✓
  → NEVER returns Beta Ltd documents ✓
```

### Step 4 — Complete Isolation Between Companies

```
Beta Ltd signs up separately
  → org_id: beta_002
  → Completely separate row in organizations table
  → Their data: { org_id: beta_002, ... } — different value
  → API middleware checks org_id on every request
  → Even if same database server — filters make cross-org access impossible
```

---

## 5. What Is Shared at Org Level vs. Personal Level

| Resource | Scope | Who Can See It | Who Can Edit It |
|---|---|---|---|
| Workflows | **Org** | All members | Admin + Editor |
| Workflow Runs / History | **Org** | All members | Read-only for Viewer |
| Data Sources | **Org** | All members | Admin + Editor |
| Agents | **Org** | All members | Admin + Editor |
| Connectors (LLM, Vector, Salesforce) | **Org** | All members (read) | Admin only |
| Knowledge Base (Qdrant collections) | **Org** | All members | Admin + Editor |
| Analytics / Dashboards | **Org** | All members | Admin + Editor |
| Audit Log | **Org** | Admins only | Read-only (append-only) |
| Org Settings | **Org** | Admins only | Admin only |
| Member Management | **Org** | Admins only | Admin only |
| Personal API Tokens | **User** | Only that user | Only that user |
| Personal Preferences (theme, etc.) | **User** | Only that user | Only that user |
| User Profile (name, avatar) | **User** | Visible to org | Only that user |

---

## 6. Database Design

### Core Tenancy Tables

```sql
-- The tenant unit
CREATE TABLE organizations (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  name         TEXT NOT NULL,
  slug         TEXT UNIQUE NOT NULL,            -- URL-safe: "acme-corp"
  plan         TEXT DEFAULT 'starter',          -- 'starter', 'pro', 'enterprise'
  settings     TEXT DEFAULT '{}',               -- JSON: feature flags, plan limits
  created_at   TEXT DEFAULT (datetime('now')),
  updated_at   TEXT DEFAULT (datetime('now'))
);

-- Users belong to orgs via this join table
CREATE TABLE org_members (
  id        TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id    TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  role      TEXT DEFAULT 'editor',              -- 'admin', 'editor', 'viewer'
  joined_at TEXT DEFAULT (datetime('now')),
  UNIQUE(org_id, user_id)
);
CREATE INDEX idx_org_members_user ON org_members(user_id);
CREATE INDEX idx_org_members_org  ON org_members(org_id);

-- Teams within an org (optional grouping)
CREATE TABLE teams (
  id       TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id   TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role    TEXT DEFAULT 'member',
  PRIMARY KEY (team_id, user_id)
);

-- Pending invites
CREATE TABLE org_invites (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email      TEXT NOT NULL,
  role       TEXT DEFAULT 'editor',
  token      TEXT UNIQUE NOT NULL,              -- secure random token in email link
  invited_by TEXT NOT NULL,                    -- user_id of inviter
  accepted   INTEGER DEFAULT 0,
  expires_at TEXT NOT NULL,                    -- 48 hours from creation
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_org_invites_token ON org_invites(token);
```

### Every Shared Table Gets org_id

Every table that contains shared org data follows this pattern:

```sql
-- Example: workflows
CREATE TABLE orbit_workflows (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,  -- ← TENANT KEY
  created_by TEXT NOT NULL REFERENCES users(id),
  name       TEXT NOT NULL,
  steps      TEXT DEFAULT '[]',
  ...
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_workflows_org ON orbit_workflows(org_id);  -- ← ALWAYS INDEX THIS

-- Example: data sources
CREATE TABLE glean_data_sources (
  id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id     TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,  -- ← TENANT KEY
  created_by TEXT NOT NULL REFERENCES users(id),
  name       TEXT NOT NULL,
  ...
);
CREATE INDEX idx_sources_org ON glean_data_sources(org_id);
```

### JWT Token Carries Org Context

```typescript
// JWT payload
interface JWTPayload {
  user_id: string;
  org_id:  string;     // ← org context baked into every token
  role:    'admin' | 'editor' | 'viewer';
  email:   string;
  iat:     number;
  exp:     number;
}

// Every authenticated request extracts both
const { user_id, org_id, role } = verifyJWT(token);

// Every DB query uses org_id
const workflows = db.query(
  'SELECT * FROM orbit_workflows WHERE org_id = ?',
  [org_id]   // ← never trust org_id from the request body
);
```

> **Security rule:** `org_id` must always come from the verified JWT — never from a request body or query parameter. A user cannot claim a different org by changing a URL parameter.

---

## 7. Vector Store Multi-Tenancy (Qdrant)

### Collection Naming Convention

Each org gets its own Qdrant collections, namespaced by `org_id`:

```
org_{orgId}_orbit       ← Orbit data sources (indexed documents)
org_{orgId}_shared      ← Knowledge shared across all apps
org_{orgId}_sense       ← Sense-private analytics context
org_{orgId}_shift       ← Shift-private operational data
```

### Example

```
Acme Corp (org_id = acme_001):
  org_acme_001_orbit
  org_acme_001_shared
  org_acme_001_sense

Beta Ltd (org_id = beta_002):
  org_beta_002_orbit
  org_beta_002_shared
  org_beta_002_sense
```

### Search is Always Scoped

```python
# Every vector search call includes the org's collection
def search_orbit(query: str, org_id: str, limit: int = 10):
    collection = f"org_{org_id}_orbit"          # ← org-scoped collection
    return qdrant_client.search(
        collection_name=collection,
        query_vector=embed(query),
        limit=limit
    )
# Physically impossible to return another org's documents
# because the collection itself is org-specific
```

---

## 8. RBAC — Roles & Permissions

### Role Definitions

| Role | Description | Typical User |
|---|---|---|
| **Admin** | Full control over org — settings, members, billing | CTO, IT Admin, Founder |
| **Editor** | Create, edit, run everything — cannot manage members or connectors | Developer, Power User |
| **Viewer** | Read and run — cannot create or edit | Manager, Stakeholder |

### Permission Matrix

| Permission | Admin | Editor | Viewer |
|---|---|---|---|
| View workflows | ✅ | ✅ | ✅ |
| Create / edit workflows | ✅ | ✅ | ❌ |
| Run workflows | ✅ | ✅ | ✅ |
| Delete workflows | ✅ | ✅ | ❌ |
| View data sources | ✅ | ✅ | ✅ |
| Create / delete data sources | ✅ | ✅ | ❌ |
| View agents | ✅ | ✅ | ✅ |
| Create / edit agents | ✅ | ✅ | ❌ |
| Run agents | ✅ | ✅ | ✅ |
| View connectors | ✅ | ✅ | ✅ |
| Create / edit connectors | ✅ | ❌ | ❌ |
| View analytics | ✅ | ✅ | ✅ |
| View audit log | ✅ | ❌ | ❌ |
| Invite / remove members | ✅ | ❌ | ❌ |
| Change member roles | ✅ | ❌ | ❌ |
| Edit org settings | ✅ | ❌ | ❌ |

### RBAC Middleware Implementation

```typescript
// apps/api/src/services/rbac.ts

type Permission =
  | 'workflows:read'   | 'workflows:write'  | 'workflows:run'
  | 'datasources:read' | 'datasources:write'
  | 'agents:read'      | 'agents:write'     | 'agents:run'
  | 'connectors:read'  | 'connectors:write'
  | 'analytics:read'
  | 'audit:read'
  | 'members:manage';

const ROLE_PERMISSIONS: Record<string, Permission[] | ['*']> = {
  admin:  ['*'],
  editor: [
    'workflows:read', 'workflows:write', 'workflows:run',
    'datasources:read', 'datasources:write',
    'agents:read', 'agents:write', 'agents:run',
    'connectors:read',
    'analytics:read',
  ],
  viewer: [
    'workflows:read', 'workflows:run',
    'datasources:read',
    'agents:read', 'agents:run',
    'connectors:read',
    'analytics:read',
  ],
};

export function can(role: string, permission: Permission): boolean {
  const perms = ROLE_PERMISSIONS[role];
  if (!perms) return false;
  if (perms[0] === '*') return true;
  return (perms as Permission[]).includes(permission);
}

export function requirePermission(permission: Permission): MiddlewareHandler {
  return async (c, next) => {
    const { role } = c.get('jwtPayload');
    if (!can(role, permission)) {
      return c.json({ error: 'Forbidden' }, 403);
    }
    await next();
  };
}
```

**Usage on routes:**
```typescript
// Only admin can create connectors
app.post('/v1/connectors',
  authMiddleware,
  requirePermission('connectors:write'),
  createConnectorHandler
);

// Any member can run a workflow
app.post('/v1/workflows/:id/run',
  authMiddleware,
  requirePermission('workflows:run'),
  runWorkflowHandler
);
```

---

## 9. Auth Flow with Org Context

### Login Flow (Returns Org-Scoped JWT)

```
1. User submits email + password
2. API validates password hash
3. API looks up org_members WHERE user_id = ? → gets org_id + role
4. If user belongs to multiple orgs → return org list, user picks one
5. JWT issued: { user_id, org_id, role, email, exp }
6. All subsequent requests carry org context automatically
```

### Switching Orgs (Future — if user belongs to multiple orgs)

```
GET /v1/auth/orgs        → lists all orgs the user belongs to
POST /v1/auth/switch-org → { org_id: "beta_002" } → returns new JWT for that org
```

### Invite Acceptance Flow

```
1. Admin sends invite → token stored in org_invites table
2. Email sent: "You're invited to join Acme Corp on Gruveon"
3. Invite link: /accept-invite?token=xyz...
4. If user exists → log in → auto-join org (new org_members row created)
5. If user doesn't exist → signup page → account created → auto-join org
6. Token marked as accepted → cannot be reused
7. New JWT issued with new org context
```

---

## 10. Migration from User-Level to Org-Level

### Current State (Before Phase 2)

All data is isolated by `user_id`:
```sql
SELECT * FROM orbit_workflows WHERE user_id = 'user_001';
SELECT * FROM glean_data_sources WHERE user_id = 'user_001';
```

### Migration Steps

**Step 1:** Create org tables (organizations, org_members, teams, org_invites)

**Step 2:** For every existing user — create a personal org automatically:
```sql
-- Create a personal org for each existing user
INSERT INTO organizations (id, name, slug)
SELECT
  'org_' || id,
  email || '''s Workspace',
  lower(replace(email, '@', '-at-'))
FROM users;

-- Link each user as admin of their personal org
INSERT INTO org_members (org_id, user_id, role)
SELECT 'org_' || id, id, 'admin'
FROM users;
```

**Step 3:** Backfill `org_id` on all shared tables:
```sql
ALTER TABLE orbit_workflows      ADD COLUMN org_id TEXT;
ALTER TABLE glean_data_sources   ADD COLUMN org_id TEXT;
ALTER TABLE glean_agents         ADD COLUMN org_id TEXT;
ALTER TABLE connectors           ADD COLUMN org_id TEXT;
ALTER TABLE llm_configs          ADD COLUMN org_id TEXT;
ALTER TABLE audit_log            ADD COLUMN org_id TEXT;

-- Backfill: each row's org_id = the user's personal org
UPDATE orbit_workflows    SET org_id = 'org_' || user_id;
UPDATE glean_data_sources SET org_id = 'org_' || user_id;
UPDATE glean_agents       SET org_id = 'org_' || user_id;
UPDATE connectors         SET org_id = 'org_' || user_id;
UPDATE llm_configs        SET org_id = 'org_' || user_id;
UPDATE audit_log          SET org_id = 'org_' || user_id;
```

**Step 4:** Update all API queries to filter by `org_id` instead of `user_id`

**Step 5:** Update JWT issuance to include `org_id` + `role`

**Step 6:** Rename Qdrant collections:
```python
# glean_{userId}  →  org_{orgId}_orbit
for user_id in all_users:
    org_id = f"org_{user_id}"
    old_collection = f"glean_{user_id}"
    new_collection = f"org_{org_id}_orbit"
    qdrant_client.recreate_collection(new_collection, ...)  # copy vectors
    qdrant_client.delete_collection(old_collection)
```

> **Backwards compatibility:** During migration, keep accepting `user_id`-based queries and translate to `org_id` in a compatibility middleware layer. Remove it after all clients are updated.

---

## 11. Security Rules — Never Break These

These are non-negotiable. Violating any of these can result in a tenant data breach:

```
RULE 1: org_id must always come from the verified JWT
        NEVER from request body, URL params, or query strings.
        A user cannot escalate to another org by changing a parameter.

RULE 2: Every DB query on a shared table MUST include WHERE org_id = ?
        Add a linting rule or DB middleware that rejects queries
        against shared tables without an org_id filter.

RULE 3: Every Qdrant search MUST use the org-namespaced collection name
        NEVER accept a collection name from the user's request.
        Always compute: f"org_{org_id}_{app}"

RULE 4: Invite tokens are single-use and time-limited (48 hours)
        After acceptance, mark as accepted. Cannot be reused.

RULE 5: Users can only belong to orgs they were invited to or created
        NEVER auto-join a user to an org based on email domain alone
        without explicit invite flow. (Email domain matching is a convenience
        feature, not an authorization mechanism.)

RULE 6: Deleting an org cascades and deletes ALL org data
        Organizations → Workflows → Steps → Runs
        Organizations → Data Sources → Index jobs
        Organizations → Qdrant collections (must handle separately)
        Always soft-delete first (is_deleted = 1), hard-delete after 30 days.
```

---

## Summary

| Question | Answer |
|---|---|
| Which multi-tenancy pattern? | Pool Model — shared schema with `org_id` isolation |
| Who is the tenant? | The **Organization** (a company) — not the individual user |
| How are users related to orgs? | Via `org_members` join table with a role |
| Can a user belong to multiple orgs? | Yes — they switch context by re-issuing a JWT for the selected org |
| How are teams used? | Optional sub-grouping within an org for large companies |
| Where is org context stored on requests? | In the JWT — verified server-side, never from client input |
| How is vector data isolated? | Separate Qdrant collections per org: `org_{orgId}_{app}` |
| What happens to existing user data? | Migrated to personal org automatically, user becomes admin |

---

*Document maintained by the Gruveon Platform Team.*
*Last updated: February 2026*
