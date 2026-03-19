# Gruveon — High-Level Technical Architecture

> **Version:** 1.0
> **Date:** February 2026
> **Status:** Living Document
>
> **Related Docs:**
> - [GRUVEON-IMPLEMENTATION.md](./GRUVEON-IMPLEMENTATION.md) — Phase-wise engineering plan
> - [GRUVEON-MULTITENANCY.md](./GRUVEON-MULTITENANCY.md) — Multi-tenancy deep dive (Pool Model, RBAC, onboarding, migration)
> - [GRUVEON-REVIEW.md](./GRUVEON-REVIEW.md) — Vision & architecture assessment

---

## Table of Contents

1. [The Solar System Model](#1-the-solar-system-model)
2. [Current State — What Exists](#2-current-state--what-exists)
3. [Gap Analysis — What Is Missing](#3-gap-analysis--what-is-missing)
4. [Proposed Future Architecture](#4-proposed-future-architecture)
5. [Connectors Hub — Detailed Design](#5-connectors-hub--detailed-design)
6. [Agent Mesh — Satellite Model](#6-agent-mesh--satellite-model)
7. [Platform Services — Energy Core](#7-platform-services--energy-core)
8. [Data & Knowledge Layer](#8-data--knowledge-layer)
9. [Security & Multi-Tenancy](#9-security--multi-tenancy)
10. [Observability & Telemetry](#10-observability--telemetry)
11. [Implementation Roadmap Summary](#11-implementation-roadmap-summary)
12. [External API & Developer Platform](#12-external-api--developer-platform)
13. [Agent Memory System](#13-agent-memory-system)

---

## 1. The Solar System Model

Gruveon is modeled as a **Solar System** where every component has a defined gravitational role:

```
                         ┌─────────────────────────────────────────┐
                         │              G R U V E O N              │
                         │         (The Sun — App Shell)           │
                         │   Auth · Nav · Tenancy · Connectors     │
                         └──────────────────┬──────────────────────┘
                                            │
        ┌───────────────────────────────────────────────────────────────┐
        │                       ENERGY CORE                            │
        │    LLM Layer  ·  Vector DB  ·  Event Bus  ·  Job Queue       │
        └───────────────────────────────────────────────────────────────┘
               │              │              │               │
       ┌───────┘      ┌───────┘      ┌───────┘       ┌──────┘
       ▼              ▼              ▼               ▼
   ┌────────┐    ┌────────┐    ┌────────┐     ┌──────────┐
   │ Shift  │    │ Sense  │    │ Orbit  │     │ Future+  │  ◄── Planets
   │        │    │        │    │        │     │          │
   └────┬───┘    └────┬───┘    └────┬───┘     └──────────┘
        │             │             │
   ┌────▼─────────────▼─────────────▼────┐
   │         AGENT MESH  (Satellites)    │  ◄── Cross-planet data carriers
   │   Agent Registry · Execution Engine │
   └─────────────────────────────────────┘
```

### Metaphor Mapping

| Solar System | Gruveon Equivalent | Role |
|---|---|---|
| **Sun** | Gruveon App Shell | Auth, navigation, tenancy, the gravitational center |
| **Planets** | Shift, Sense, Orbit, (Future Apps) | Independent product domains |
| **Satellites** | Agents | Orbit multiple planets, carry data between them |
| **Energy / Gravity** | LLM, Vector DB, Data | The fuel that powers every planet |
| **Space (medium)** | Event Bus | The void through which energy travels between planets |
| **Telescope** | Observability Platform | See everything happening across the system |

---

## 2. Current State — What Exists

### Services & Ports

| Service | Tech | Port | Purpose |
|---|---|---|---|
| Web App | Next.js 14 + React 18 | 3001 | UI for all apps |
| API Gateway | Node.js + Hono | 4001 | Business logic, auth, routing |
| AI Service | Python FastAPI + LangChain | 8001 | LLM, embeddings, RAG, agents |
| Vector DB | Qdrant | 6333 | Semantic search, document index |
| Job Queue | Redis + BullMQ | 6379 | Async indexing jobs |

### Current Database Schema (SQLite)

```
Identity & Access
  users · trial_requests · otp_tokens

Organizations
  salesforce_orgs · org_metadata · org_data_sync · org_synced_data

Chat & Conversations
  chat_sessions · chat_messages

Deployments
  deployment_plans · deployment_plan_items · deployment_history

CRM Mappings
  target_crms · crm_object_mappings · crm_field_type_mappings

Documents & Knowledge
  documents · document_chunks · document_categories

Intelligence
  wisdom_reports

LLM & Vector Config
  llm_configs · vector_configs · llm_usage_logs

Orbit / Glean
  glean_data_sources · glean_indexing_jobs
  glean_agents · glean_agent_runs
  glean_workspaces · glean_workspace_members

Orbit Workflows
  orbit_workflows · orbit_workflow_steps · orbit_workflow_runs
```

### Current Connector Coverage

| Category | Connected | Missing |
|---|---|---|
| LLM | OpenAI only | Anthropic, Azure OpenAI, Gemini, Mistral, Ollama |
| Vector DB | Qdrant, Pinecone, FAISS | Weaviate, Chroma, PgVector |
| CRM | Salesforce, D365 target | HubSpot (partial), Zoho, Pipedrive |
| Cloud Storage | OneDrive, SharePoint | Google Drive, S3, Azure Blob, GCS |
| Communication | SMTP email | Slack, MS Teams, Twilio |
| Databases | None | PostgreSQL, MySQL, MongoDB, Snowflake |
| APIs | REST (basic) | GraphQL, Inbound Webhooks |
| Auth Providers | JWT/OTP | SAML, OIDC (SSO) |

### Current Planet Status

| Planet | Status | Core Features |
|---|---|---|
| **Orbit** | Active | Workflows canvas, RAG search, data source indexing, agents |
| **Shift** | Partial | Navigation exists, core features TBD |
| **Sense** | Partial | Wisdom reports, LLM usage analytics |
| **Connect LLM** | Minimal | OpenAI config only |
| **Connect Vector** | Minimal | Qdrant/Pinecone config only |

---

## 3. Gap Analysis — What Is Missing

### GAP 1 — No Unified Connectors Hub

**Current State:** "Connect LLM" and "Connect Vector" are two separate minimal pages. Orbit has its own Salesforce/SharePoint/Outlook connection logic hard-coded inside it.

**Problem:** Every new planet must re-implement connection logic. Credentials are duplicated. No shared catalog of available integrations.

**Required:** One **Connectors Hub** — the power grid all planets plug into. Connectors referenced by `connector_id` so planets never store raw credentials.

---

### GAP 2 — No Inter-App Communication (No Event Bus)

**Current State:** Orbit, Shift, and Sense are completely isolated islands. They share the same database and auth system but cannot signal or trigger each other.

**Problem:** The agent-as-satellite concept breaks down without a communication medium. A completed Orbit workflow cannot notify Sense to refresh its dashboard. Shift cannot trigger an Orbit automation.

**Required:** A platform-level **Event Bus** using Redis Streams with typed event schemas.

```
Orbit  ──► emits: workflow.completed, index.finished
Sense  ──► emits: anomaly.detected, report.ready
Shift  ──► emits: shift.completed, schedule.changed
               │
       ┌───────▼────────┐
       │   EVENT BUS    │  (Redis Streams)
       └───────┬────────┘
               │
       Agents + Planets subscribe and react
```

---

### GAP 3 — Agents Are Trapped Inside Orbit

**Current State:** Agents live only inside the Orbit/Glean tab. No other planet can invoke or discover them.

**Problem:** Agents are supposed to be satellites that orbit ALL planets. Currently they only orbit Orbit itself.

**Required:** A **Platform-Level Agent Registry** with cross-app invocation API.

---

### GAP 4 — No Multi-Tenancy / Organization Model

**Current State:** Isolation is at the user level only. No concept of org, team, or shared workspace.

**Problem:** Enterprise customers need: one Salesforce admin's indexed data available to their whole team. LLM configs shared at the org level. Usage limits enforced per org.

**Required:**
```
Organization
  └── Teams / Departments
        └── Users (roles: Admin, Editor, Viewer)
              └── Per-app permissions (can use Orbit? can create agents?)
```

---

### GAP 5 — No Unified Knowledge Layer

**Current State:** Each app has its own Qdrant collection namespace:
- Chat: `metadata_<org>` collection
- Orbit: `glean_<user>` collection
- Wisdom: `wisdom_<org>` collection

**Problem:** Shift cannot query knowledge indexed by Orbit. Sense cannot reference documents in Orbit's vector store. Cross-planet knowledge is impossible.

**Required:** A **Universal Knowledge Layer** with ACL-controlled namespaces.

```
org/{orgId}/shared    →  readable by all planets
org/{orgId}/orbit     →  Orbit-private
org/{orgId}/sense     →  Sense-private
org/{orgId}/shift     →  Shift-private
```

---

### GAP 6 — No Audit Log

**Current State:** Zero audit logging. No record of who ran which agent, what data was accessed, what workflow fired, or what LLM call was made.

**Problem:** This is a hard requirement for enterprise sales (SOC2, GDPR, HIPAA). Security incidents are untraceable.

**Required:** Append-only `audit_log` table written on every significant action, plus a UI viewer with filters.

---

### GAP 7 — No Scheduled or External Workflow Triggers

**Current State:** Orbit workflows only run when a user manually clicks the Run button.

**Problem:** Most production automation use cases require time-based or event-based triggers.

**Required Trigger Types:**

| Type | Example |
|---|---|
| Manual | User clicks Run |
| Schedule (Cron) | Every Monday 9am, run weekly report workflow |
| Webhook | External CRM posts event → fires workflow |
| Event | `orbit.index.completed` → auto-run summarize workflow |
| App Trigger | Shift shift-ended → Orbit processes shift data |
| Form | User submits form → workflow processes input |

---

### GAP 8 — No API Versioning, Gateway Features, or External Access

**Current State:** All routes are flat at `/api/*` with no versioning. No circuit breakers. No API keys for external access. No mechanism for external systems (customer apps, third-party tools, partner integrations) to connect to Gruveon and invoke agents, trigger workflows, or query data.

**Problem:** When Orbit's API changes, integrations break. When the AI service is down there is no graceful degradation. More importantly — there is no way for an external CRM, custom app, or partner system to programmatically trigger a Gruveon workflow, invoke an agent, or receive callbacks when Gruveon events occur.

**Required:**
- Route versioning: `/v1/orbit/*` → stable, `/v2/orbit/*` → new features
- Circuit breaker pattern for AI service calls
- External API keys so third-party apps can call Gruveon
- Scoped permissions per API key (agents:run, workflows:trigger, data:ingest, etc.)
- Rate limiting per key and per org plan tier
- Inbound webhook endpoints for external systems to trigger workflows
- Outbound webhook callbacks so Gruveon can notify external systems of completion
- Public API documentation for developers

See **Section 12** for the complete External API & Developer Platform design.

---

### GAP 9 — No Centralized Observability

**Current State:** "LLM Usage" tab shows basic token counts. No cross-service tracing. No error rate monitoring. No latency tracking.

**Required:** Platform-wide observability across all services:
- Request traces: Web → API → AI Service → Qdrant
- LLM cost per app, per user, per org
- Error rate and latency dashboards
- Alert rules (e.g., error rate > 5% → notify admin)

---

### GAP 12 — No Agent Memory System

**Current State:** Agents have zero memory between runs. Every time an agent is invoked it starts fresh with no knowledge of previous interactions, learned preferences, or accumulated facts.

**Problem:**
- A customer support agent cannot remember that a user always prefers formal English
- A sales agent cannot remember which companies it has already researched
- An org cannot give all agents a shared set of standing instructions ("Never mention competitor X")
- Each run is completely stateless — agents cannot learn or improve from experience

**Required:** A three-tier memory system:

```
Session Memory    → lives for one run only (steps share state within a workflow)
Persistent Memory → survives across runs (agent learns from each interaction)
Org Memory        → shared across ALL agents in the org (company-wide instructions)
```

See **Section 13** for the complete Agent Memory System design.

---

### GAP 10 — No Shared UI Package

**Current State:** UI components live in `apps/web/src/components/ui/` — duplicated shadcn copies used only by the web app.

**Problem:** As more apps join (potentially separate Next.js or React Native apps), UI diverges. Design tokens are inconsistent.

**Required:** `packages/ui` as a proper shared package with versioned design tokens.

---

### GAP 11 — Fragile Secret Management

**Current State:** All sensitive data encrypted with a single `ENCRYPTION_KEY` env var in SQLite. One key, one table, no rotation.

**Problem:** If the encryption key is compromised, all user secrets are at risk. Key rotation requires re-encrypting the entire database. No per-org isolation.

**Required:**
- Per-org encryption key envelopes
- Key rotation without data loss
- Vault-compatible interface for production (HashiCorp Vault / AWS Secrets Manager)

---

## 4. Proposed Future Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│                          GRUVEON PLATFORM                                │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │                      APP SHELL  (Sun)                            │   │
│  │  Auth/SSO (JWT + SAML + OIDC)  ·  Multi-tenancy (Org→Team→User) │   │
│  │  Navigation  ·  Feature Flags  ·  Audit Log Viewer               │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │                     CONNECTORS HUB                               │   │
│  │   LLM Providers  ·  Vector Stores  ·  CRM/ERP  ·  Databases     │   │
│  │   Cloud Storage  ·  Communication  ·  APIs & Webhooks            │   │
│  │   One connection — shared by all planets via connector_id        │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                          │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │                  PLATFORM SERVICES  (Energy Core)                │   │
│  │                                                                  │   │
│  │  ┌─────────────┐  ┌────────────┐  ┌──────────┐  ┌───────────┐  │   │
│  │  │  Event Bus  │  │ Job Queue  │  │Knowledge │  │  Agent    │  │   │
│  │  │Redis Streams│  │  BullMQ    │  │  Layer   │  │ Registry  │  │   │
│  │  └─────────────┘  └────────────┘  └──────────┘  └───────────┘  │   │
│  │                                                                  │   │
│  │  ┌─────────────┐  ┌────────────┐  ┌──────────┐  ┌───────────┐  │   │
│  │  │Observability│  │  Secret    │  │  Audit   │  │ Workflow  │  │   │
│  │  │  Platform   │  │   Vault    │  │   Log    │  │ Scheduler │  │   │
│  │  └─────────────┘  └────────────┘  └──────────┘  └───────────┘  │   │
│  └──────────────────────────────────────────────────────────────────┘   │
│                                                                          │
│  ┌──────────┐   ┌──────────┐   ┌──────────┐   ┌──────────────────┐     │
│  │  Shift   │   │  Sense   │   │  Orbit   │   │  Future Planet+  │     │
│  │Scheduling│   │Analytics │   │Workflows │   │   (extensible)   │     │
│  │& Ops     │   │& Insights│   │& RAG     │   │                  │     │
│  └────┬─────┘   └────┬─────┘   └────┬─────┘   └──────────────────┘     │
│       │              │              │                                    │
│       └──────────────┴──────────────┘                                    │
│                            │                                             │
│             ┌──────────────▼──────────────┐                              │
│             │       AGENT MESH            │  ← Satellites: orbit all     │
│             │  Cross-planet execution     │    planets, carry data        │
│             └─────────────────────────────┘    between them              │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Connectors Hub — Detailed Design

### Overview

The Connectors Hub replaces the current "Connect LLM" and "Connect Vector" pages with a unified integration control panel. Every planet references connectors by `connector_id` — they never store or manage raw credentials.

### Connector Categories

```
/connectors
  ├── LLM Providers
  │     OpenAI · Anthropic · Azure OpenAI · Google Gemini · Mistral · Ollama
  │
  ├── Vector Stores
  │     Qdrant · Pinecone · Weaviate · Chroma · PgVector
  │
  ├── CRM & ERP
  │     Salesforce · Dynamics 365 · HubSpot · Zoho · ServiceNow · SAP
  │
  ├── Cloud Storage & Docs
  │     SharePoint · OneDrive · Google Drive · Confluence · Notion · Dropbox
  │
  ├── Databases
  │     PostgreSQL · MySQL · MongoDB · Snowflake · BigQuery · Redis
  │
  ├── Communication
  │     Slack · MS Teams · Email (SMTP/IMAP) · Twilio · SendGrid
  │
  ├── Project Management
  │     Jira · Asana · Linear · GitHub · GitLab
  │
  └── APIs & Webhooks
        Custom REST · GraphQL · Inbound Webhooks · Outbound Webhooks
```

### Connector Data Model

```sql
CREATE TABLE connectors (
  id          TEXT PRIMARY KEY,
  org_id      TEXT NOT NULL,
  name        TEXT NOT NULL,           -- "My OpenAI Account"
  type        TEXT NOT NULL,           -- 'openai', 'qdrant', 'salesforce', etc.
  category    TEXT NOT NULL,           -- 'llm', 'vector', 'crm', 'storage', etc.
  config      TEXT NOT NULL,           -- Encrypted JSON config/credentials
  status      TEXT DEFAULT 'active',   -- 'active', 'error', 'disconnected'
  last_tested TEXT,
  is_default  INTEGER DEFAULT 0,       -- Default connector of this type for org
  scope       TEXT DEFAULT 'org',      -- 'org', 'team', 'personal'
  created_by  TEXT NOT NULL,
  created_at  TEXT DEFAULT (datetime('now'))
);

-- Which planets/apps can use which connector
CREATE TABLE connector_permissions (
  connector_id  TEXT NOT NULL,
  app           TEXT NOT NULL,  -- 'orbit', 'shift', 'sense', 'all'
  can_read      INTEGER DEFAULT 1,
  can_write     INTEGER DEFAULT 0
);
```

### Connector UI Card Design

```
┌──────────────────────────────────────────────┐
│  🟢 OpenAI GPT-4o                 [Default]  │
│  LLM Provider  ·  Connected Feb 2026         │
│  Used by: Orbit · Sense · Shift              │
│  Last tested: 2 hours ago                    │
│                           [Test] [Settings]  │
└──────────────────────────────────────────────┘
```

---

## 6. Agent Mesh — Satellite Model

### Current vs. Required

| | Current | Required |
|---|---|---|
| Location | Inside Orbit tab only | Platform-level registry |
| Invocable from | Orbit workflows only | Any planet, any workflow |
| Discovery | Hidden from other apps | Shared catalog across apps |
| Permissions | All or nothing | Per-app, per-connector scoped |
| Execution logs | Orbit-local | Platform-wide audit trail |

### Agent Registry Design

```
┌──────────────────────────────────────────────────────┐
│                  AGENT REGISTRY                      │
│                                                      │
│  ┌──────────────────────────────────────────────┐   │
│  │  Customer Support Agent                      │   │
│  │  Tools: search, ask, email                   │   │
│  │  Sources: CRM docs, Orbit KB                 │   │
│  │  Callable by: Orbit ✓  Shift ✓  Sense ✓     │   │
│  └──────────────────────────────────────────────┘   │
│                                                      │
│  ┌──────────────────────────────────────────────┐   │
│  │  Data Analyst Agent                          │   │
│  │  Tools: search, sql_query, chart             │   │
│  │  Sources: Snowflake, Orbit indexed data      │   │
│  │  Callable by: Sense ✓                        │   │
│  └──────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────┘
```

### Cross-App Agent Invocation

```
// From Shift
await agentSDK.run('agent_id_xyz', {
  input: 'Summarize today\'s shift performance',
  context: { shift_id: '...', date: '...' },
  caller_app: 'shift'
});

// From Sense
await agentSDK.run('agent_id_xyz', {
  input: 'Explain this anomaly in the data',
  context: { metric: 'revenue', anomaly_date: '...' },
  caller_app: 'sense'
});
```

---

## 7. Platform Services — Energy Core

### Event Bus (Redis Streams)

**Purpose:** Enable planets to communicate without direct coupling.

**Event Schema:**
```typescript
interface PlatformEvent {
  id: string;
  type: string;               // 'orbit.workflow.completed', 'sense.anomaly.detected'
  source_app: string;         // 'orbit' | 'shift' | 'sense'
  org_id: string;
  user_id: string;
  payload: Record<string, any>;
  timestamp: string;
}
```

**Standard Events:**

| Event | Emitted by | Consumed by |
|---|---|---|
| `orbit.workflow.completed` | Orbit | Sense, Shift, Agents |
| `orbit.index.finished` | Orbit | Sense (refresh), Agents |
| `sense.anomaly.detected` | Sense | Orbit (trigger workflow), Shift |
| `shift.shift.completed` | Shift | Orbit (process data), Sense |
| `connector.connected` | Connectors Hub | All planets (new capability available) |
| `agent.run.completed` | Agent Engine | Any subscriber |

### Job Queue (BullMQ — Extended Platform-Wide)

**Current:** Only used for Orbit indexing.
**Future:** All async operations platform-wide.

```
Queues:
  platform.indexing      → data source indexing (all apps)
  platform.agents        → agent execution runs
  platform.reports       → Sense report generation
  platform.notifications → email, Slack, Teams notifications
  platform.webhooks      → outbound webhook delivery
  platform.exports       → data export jobs
```

### Workflow Scheduler

```sql
CREATE TABLE workflow_schedules (
  id            TEXT PRIMARY KEY,
  workflow_id   TEXT NOT NULL,
  trigger_type  TEXT NOT NULL,  -- 'cron', 'webhook', 'event', 'manual'
  cron_expr     TEXT,           -- '0 9 * * 1' (every Monday 9am)
  webhook_token TEXT,           -- secret for inbound webhook
  event_filter  TEXT,           -- JSON: {type: 'orbit.index.finished'}
  is_active     INTEGER DEFAULT 1,
  last_run_at   TEXT,
  next_run_at   TEXT,
  created_at    TEXT DEFAULT (datetime('now'))
);
```

---

## 8. Data & Knowledge Layer

### Qdrant Namespace Strategy (Current vs. Future)

**Current (Fragmented):**
```
metadata_<orgslug>_<orgid>     ← Chat uses this
wisdom_<orgslug>_<orgid>       ← Wisdom uses this
glean_<userid>                 ← Orbit uses this
```

**Future (Unified + ACL-controlled):**
```
org_{orgId}_shared             ← All planets can read
org_{orgId}_orbit              ← Orbit private
org_{orgId}_sense              ← Sense private
org_{orgId}_shift              ← Shift private
org_{orgId}_legacy_metadata    ← Migrated from old metadata collections
```

### Data Catalog

A searchable inventory of all indexed data across the platform:

```
Data Catalog
  └── org/{orgId}
        ├── Source: "Salesforce Accounts Q1 2026"
        │     App: Orbit  ·  Indexed: Feb 20, 2026  ·  Chunks: 4,231
        │     Collections: org_{orgId}_orbit
        ├── Source: "SharePoint HR Policy Docs"
        │     App: Orbit  ·  Indexed: Feb 18, 2026  ·  Chunks: 892
        └── Source: "Shift Performance Data"
              App: Shift  ·  Indexed: Feb 25, 2026  ·  Chunks: 112
```

---

## 9. Security & Multi-Tenancy

### Tenancy Model

```
Organization  (has: LLM connectors, vector connectors, members, plan)
  │
  ├── Team A  (has: shared workspace, specific app permissions)
  │     ├── User 1  (role: Admin)
  │     └── User 2  (role: Editor)
  │
  └── Team B  (has: different data access)
        └── User 3  (role: Viewer)
```

### RBAC Matrix

| Role | Connectors | Workflows | Agents | Data Sources | Analytics | Admin |
|---|---|---|---|---|---|---|
| Org Admin | Full | Full | Full | Full | Full | Full |
| Editor | Read | Full | Run | Create/Delete | Read | None |
| Viewer | Read | Run only | Run | Read only | Read | None |

### Encryption Strategy (Future)

```
Current:  One ENCRYPTION_KEY  →  all user secrets
Future:
  Master Key (KMS)
    └── Org Envelope Key  (one per org, rotatable)
          └── Item-level encrypted secrets
```

---

## 10. Observability & Telemetry

### What Gets Measured

```
┌──────────────────────────────────────────────────────┐
│              OBSERVABILITY DASHBOARD                 │
├──────────────────────────────────────────────────────┤
│  PLATFORM HEALTH                                     │
│  API p99 latency: 240ms  ·  Error rate: 0.3%        │
│  AI Service: Healthy  ·  Queue depth: 12 jobs        │
├──────────────────────────────────────────────────────┤
│  LLM USAGE  (by app, by org, by model)              │
│  Total tokens: 4.2M  ·  Est. cost: $18.40           │
│  Orbit: 2.1M  ·  Sense: 1.8M  ·  Shift: 0.3M       │
├──────────────────────────────────────────────────────┤
│  AGENT ACTIVITY                                     │
│  Runs today: 234  ·  Avg duration: 8.4s             │
│  Success rate: 96.2%  ·  Top agent: Support Bot     │
├──────────────────────────────────────────────────────┤
│  CONNECTOR HEALTH                                   │
│  OpenAI: ✅  Qdrant: ✅  Salesforce: ⚠ Rate limit  │
└──────────────────────────────────────────────────────┘
```

### Audit Log Schema

```sql
CREATE TABLE audit_log (
  id            TEXT PRIMARY KEY,
  org_id        TEXT NOT NULL,
  actor_id      TEXT NOT NULL,
  actor_type    TEXT NOT NULL,   -- 'user', 'agent', 'system', 'webhook'
  action        TEXT NOT NULL,   -- 'workflow.run', 'agent.invoke', 'data.delete'
  resource_type TEXT NOT NULL,   -- 'workflow', 'agent', 'data_source', 'connector'
  resource_id   TEXT,
  source_app    TEXT,            -- 'orbit', 'shift', 'sense'
  ip_address    TEXT,
  metadata      TEXT,            -- JSON: input summary, output summary, duration
  severity      TEXT DEFAULT 'info',  -- 'info', 'warning', 'critical'
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_org_time ON audit_log(org_id, created_at DESC);
CREATE INDEX idx_audit_actor ON audit_log(actor_id, created_at DESC);
```

---

## 11. Implementation Roadmap Summary

### Phase 1 — Strengthen the Core (Weeks 1–4)
- Connectors Hub v1 (expand LLM + Vector, unified UI)
- Audit log table + basic viewer
- API route versioning (`/v1/`)
- Workflow scheduler (Cron + Webhook triggers)

### Phase 2 — Organization Model (Weeks 5–10)
- `organizations` + `teams` + RBAC tables
- Org-level connector sharing
- Org-level Qdrant namespaces

### Phase 3 — Platform Services (Weeks 11–18)
- Event Bus (Redis Streams)
- Agent Registry (platform-level)
- Shared Knowledge Layer
- Agent Memory System (session, persistent, org-level)
- `packages/sdk` (typed cross-app API client)

### Phase 4 — Enterprise Grade (Weeks 19–26)
- SSO (SAML/OIDC)
- Secret vault with key rotation
- Full connector library (Jira, Google Drive, Slack, Teams, etc.)
- Observability platform
- External API keys (full `/v1/external/*` suite) + webhook callbacks
- Rate limiting, IP allowlisting, usage logging per key

### Phase 5 — Developer Ecosystem (Weeks 27+)
- Developer portal + interactive API docs
- SDK packages (`@gruveon/sdk`) published to npm
- Connector marketplace
- Agent templates library

> See `GRUVEON-IMPLEMENTATION.md` for the detailed phase-wise implementation plan.

---

## 12. External API & Developer Platform

### Overview

The External API allows any system outside Gruveon — a customer's CRM, a partner application, a custom internal tool — to programmatically interact with Gruveon's agents, workflows, and data. This turns Gruveon from a standalone platform into a **platform-as-infrastructure** that other systems can plug into.

```
External CRM  ──────────────►  POST /v1/external/workflows/{id}/trigger
Custom App    ──────────────►  POST /v1/external/agents/{id}/run
Partner Tool  ──────────────►  POST /v1/external/data/ingest
Gruveon       ──────────────►  POST {your_webhook_url}  (callback on completion)
```

---

### Two-Layer Auth Model

#### Layer 1 — API Keys (Machine-to-Machine)

External systems authenticate using API keys, not user JWTs. The key resolves to an org, a set of scopes, and rate limits.

```
External System
      │
      │  Authorization: Bearer gvn_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
      ▼
  API Gateway (/v1/external/*)
      │
      ├── Is it a gvn_ prefixed key?  →  API key auth path
      ├── Hash key → lookup in api_keys table
      ├── Resolve: org_id, scopes, rate_limit, allowed_ips
      ├── Enforce rate limit
      └── Route to requested resource
```

**API Key Format:**
```
gvn_live_<64 random chars>    ← production key (shown once on creation)
gvn_test_<64 random chars>    ← sandbox/test key (same logic, flagged as test)
```

The raw key is shown **once** at creation and never stored — only a bcrypt hash is kept. The `key_prefix` (first 12 chars) is stored for display in UI.

#### Layer 2 — Scopes (What Each Key Can Do)

Every API key is issued with an explicit set of scopes. A key with no matching scope for the requested operation gets a `403 Forbidden`.

```
Scope                   What it allows
──────────────────────────────────────────────────────────────────
agents:run              Invoke any published agent
agents:read             List available published agents
workflows:trigger       Trigger a specific workflow by ID
workflows:read          Read workflow run status and output
workflows:list          List triggerable workflows
data:ingest             Send data into Gruveon for indexing
data:query              RAG search query against org knowledge
webhooks:register       Register an outbound webhook callback URL
```

---

### Data Model

```sql
-- API Keys
CREATE TABLE api_keys (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id        TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_by    TEXT NOT NULL REFERENCES users(id),
  name          TEXT NOT NULL,          -- "My Salesforce Integration"
  key_hash      TEXT NOT NULL,          -- bcrypt hash — raw key never stored
  key_prefix    TEXT NOT NULL,          -- "gvn_live_Ab3x..." — shown in UI
  environment   TEXT DEFAULT 'live',    -- 'live' | 'test'
  scopes        TEXT NOT NULL,          -- JSON: ["agents:run", "workflows:trigger"]
  allowed_ips   TEXT,                   -- JSON: ["1.2.3.4"] — null = any IP
  rate_limit    INTEGER DEFAULT 1000,   -- max requests per minute
  last_used_at  TEXT,
  expires_at    TEXT,                   -- null = never expires
  is_active     INTEGER DEFAULT 1,
  created_at    TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_api_keys_org     ON api_keys(org_id);
CREATE INDEX idx_api_keys_prefix  ON api_keys(key_prefix);

-- Per-key usage log (for analytics + billing)
CREATE TABLE api_key_usage_log (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  key_id       TEXT NOT NULL REFERENCES api_keys(id),
  org_id       TEXT NOT NULL,
  endpoint     TEXT NOT NULL,           -- "/v1/external/agents/run"
  method       TEXT NOT NULL,           -- "POST"
  status_code  INTEGER,
  tokens_used  INTEGER DEFAULT 0,
  latency_ms   INTEGER,
  ip_address   TEXT,
  error_code   TEXT,                    -- null on success
  created_at   TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_api_usage_key_time ON api_key_usage_log(key_id, created_at DESC);
CREATE INDEX idx_api_usage_org_time ON api_key_usage_log(org_id, created_at DESC);

-- Outbound webhook registrations (Gruveon calls YOUR system)
CREATE TABLE external_webhooks (
  id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id        TEXT NOT NULL,
  key_id        TEXT REFERENCES api_keys(id),  -- which API key registered it
  name          TEXT NOT NULL,                 -- "Notify My CRM"
  url           TEXT NOT NULL,                 -- "https://your-app.com/gruveon/callback"
  secret        TEXT NOT NULL,                 -- HMAC-SHA256 signing secret
  events        TEXT NOT NULL,                 -- JSON: ["workflow.completed", "agent.run.completed"]
  is_active     INTEGER DEFAULT 1,
  last_called_at TEXT,
  failure_count  INTEGER DEFAULT 0,
  created_at    TEXT DEFAULT (datetime('now'))
);
```

---

### External API Endpoints

All external endpoints live under `/v1/external/*` and require API key auth.

```
Agents
  GET   /v1/external/agents                      List all published agents for org
  POST  /v1/external/agents/{agentId}/run        Invoke an agent, get response
  GET   /v1/external/agents/{agentId}/runs/{id}  Get run result by run ID

Workflows
  GET   /v1/external/workflows                       List triggerable workflows
  POST  /v1/external/workflows/{workflowId}/trigger  Trigger a workflow
  GET   /v1/external/workflows/runs/{runId}          Poll run status + output

Data
  POST  /v1/external/data/ingest    Send text/documents for indexing
  POST  /v1/external/data/query     RAG search against org knowledge

Webhooks
  GET   /v1/external/webhooks       List registered webhook endpoints
  POST  /v1/external/webhooks       Register a new outbound webhook
  DELETE /v1/external/webhooks/{id} Remove webhook registration
```

---

### Request & Response Examples

**Trigger a workflow from an external CRM:**
```bash
curl -X POST https://app.gruveon.com/v1/external/workflows/wf_abc123/trigger \
  -H "Authorization: Bearer gvn_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
    "input": {
      "customer_id": "C-001",
      "event": "contract_signed",
      "contract_value": 45000
    },
    "webhook_url": "https://your-crm.com/gruveon/callback"
  }'
```

**Response (202 Accepted — async):**
```json
{
  "run_id": "run_xyz789",
  "workflow_id": "wf_abc123",
  "status": "queued",
  "webhook_url": "https://your-crm.com/gruveon/callback",
  "poll_url": "https://app.gruveon.com/v1/external/workflows/runs/run_xyz789"
}
```

**Invoke an agent:**
```bash
curl -X POST https://app.gruveon.com/v1/external/agents/agt_support/run \
  -H "Authorization: Bearer gvn_live_xxxx..." \
  -H "Content-Type: application/json" \
  -d '{
    "input": "What is the refund policy for enterprise plans?",
    "context": { "customer_tier": "enterprise", "ticket_id": "T-4421" }
  }'
```

**Response:**
```json
{
  "run_id": "agrun_001",
  "agent_id": "agt_support",
  "status": "completed",
  "output": "Enterprise plan refunds are processed within 5 business days...",
  "tokens_used": 842,
  "duration_ms": 2340
}
```

---

### Outbound Webhook Callbacks

When a workflow or agent run completes, Gruveon calls the registered `webhook_url` with the result. The payload is signed with HMAC-SHA256 using the webhook `secret` so the receiver can verify authenticity.

**Callback payload:**
```json
{
  "event": "workflow.completed",
  "run_id": "run_xyz789",
  "workflow_id": "wf_abc123",
  "org_id": "org_abc",
  "status": "completed",
  "output": { ... },
  "duration_ms": 3820,
  "timestamp": "2026-02-26T10:42:00Z"
}
```

**Signature header sent with every callback:**
```
X-Gruveon-Signature: sha256=<hmac_hex>
X-Gruveon-Timestamp: 1740566520
```

**Verification (receiver side):**
```python
import hmac, hashlib

def verify_gruveon_webhook(payload: bytes, signature: str, secret: str) -> bool:
    expected = hmac.new(secret.encode(), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(f"sha256={expected}", signature)
```

---

### Rate Limiting

Rate limits are enforced per API key using a sliding window counter in Redis.

| Plan | Default Rate Limit | Max Keys |
|---|---|---|
| Starter | 100 req/min | 2 |
| Pro | 500 req/min | 10 |
| Enterprise | 2,000 req/min | Unlimited |

Response headers on every request:
```
X-RateLimit-Limit: 1000
X-RateLimit-Remaining: 847
X-RateLimit-Reset: 1740566580
```

When limit is exceeded:
```json
HTTP 429 Too Many Requests
{ "error": "rate_limit_exceeded", "retry_after_seconds": 23 }
```

---

### API Key Management UI

**Route:** `/settings/api-keys`

```
┌──────────────────────────────────────────────────────────────────┐
│  API Keys                                         [+ New Key]    │
├──────────────────────────────────────────────────────────────────┤
│  Salesforce Integration      gvn_live_Ab3x...   ●  Active       │
│  Scopes: agents:run, workflows:trigger                           │
│  Last used: 2 hours ago  ·  1,240 requests today                │
│                                              [Usage] [Revoke]    │
├──────────────────────────────────────────────────────────────────┤
│  Test Key                    gvn_test_Zq9y...   ●  Active       │
│  Scopes: agents:run, data:query                                  │
│  Last used: Never  ·  0 requests                                 │
│                                              [Usage] [Revoke]    │
└──────────────────────────────────────────────────────────────────┘
```

**Create key dialog:**
1. Enter name (e.g., "My Salesforce Integration")
2. Select environment (Live / Test)
3. Select scopes (checkboxes)
4. Optional: set expiry date, IP allowlist
5. Click Create → show key **once** with copy button
6. Key never shown again — if lost, must revoke and create new

---

### Implementation Phasing

| Phase | What Gets Built |
|---|---|
| **Phase 1** | `api_keys` table + `/settings/api-keys` UI (create, list, revoke) |
| **Phase 2** | API key auth middleware wired into API gateway |
| **Phase 3** | Scope enforcement; rate limiting via Redis; usage logging |
| **Phase 4** | Full `/v1/external/*` endpoint suite; outbound webhook callbacks; `external_webhooks` table |
| **Phase 5** | Developer portal, interactive docs, npm SDK, webhook testing tool |

---

## 13. Agent Memory System

### Overview

Agent memory allows agents to **learn, remember, and accumulate knowledge** across interactions. Without memory every agent run starts blind — it cannot recall what the user said last time, what facts it discovered, or what preferences the org has set. Memory transforms agents from stateless tools into intelligent assistants that improve with use.

```
┌────────────────────────────────────────────────────────────────────┐
│                     AGENT MEMORY LAYERS                            │
├──────────────────────┬──────────────────────┬──────────────────────┤
│   SESSION MEMORY     │  PERSISTENT MEMORY   │    ORG MEMORY        │
│   (one run only)     │  (across all runs)   │  (all agents share)  │
│                      │                      │                      │
│  Redis (ephemeral)   │  SQLite + Qdrant      │  Qdrant namespace    │
│  Auto-expires        │  Permanent until      │  Admin-managed       │
│  after run ends      │  explicitly deleted   │  instructions        │
└──────────────────────┴──────────────────────┴──────────────────────┘
```

---

### Three Memory Tiers

#### Tier 1 — Session Memory (Ephemeral)

**What:** Shared state between steps within a single agent run. When Step 1 searches for documents and Step 3 needs those results — session memory carries them.

**How it works:**
```
Run starts  →  Redis key created: session:{runId}
Step 1 runs →  writes: session:{runId}:search_results = [...]
Step 3 runs →  reads:  session:{runId}:search_results
Run ends    →  Redis key auto-deleted (TTL: 24 hours as safety)
```

**Storage:** Redis (fast, ephemeral, no persistence needed)
**Scope:** Isolated per run ID — two concurrent runs never share session memory

---

#### Tier 2 — Persistent Memory (Long-term, per Agent)

**What:** Facts, preferences, and summaries the agent accumulates across many runs. Survives indefinitely until explicitly deleted.

**Sub-scopes:**
- `user` — personal to one user + one agent (e.g., "this user prefers bullet points")
- `agent` — shared across all users of this agent (e.g., "last Salesforce sync timestamp")

**Storage:** SQLite for structured key-value facts + Qdrant for semantic/fuzzy recall

**Examples:**
```
user scope:
  key: "communication_style"   value: "formal, concise"
  key: "preferred_language"    value: "Spanish"

agent scope:
  key: "last_sync_timestamp"   value: "2026-02-25T14:30:00Z"
  key: "known_customer_ids"    value: ["C-001", "C-002", "C-003"]
```

---

#### Tier 3 — Org Memory (Collective Instructions)

**What:** Standing instructions and shared facts available to ALL agents across the entire org. Think of it as a "company policy layer" injected into every agent automatically.

**Storage:** Qdrant namespace `org_{orgId}_agent_memory` — semantic search so agents auto-retrieve the most relevant memories

**Managed by:** Org admins only (RBAC: `memory:manage` permission)

**Examples:**
```
"Always refer to the company as Gruveon, never Gruve"
"Do not discuss pricing with prospects — route to sales team"
"LATAM customers should receive responses in Spanish by default"
"Contract review requests require legal team approval before proceeding"
"Our enterprise SLA is 4-hour response time"
```

When an agent starts, it automatically retrieves the top-N most relevant org memories for the current query and prepends them to the system prompt.

---

### Data Model

```sql
-- Structured key-value memories (Tier 2 + Tier 3 facts)
CREATE TABLE agent_memories (
  id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
  org_id       TEXT NOT NULL,
  agent_id     TEXT,               -- null = org-level memory
  user_id      TEXT,               -- null = agent/org scoped; set = user-personal
  scope        TEXT NOT NULL,      -- 'session' | 'user' | 'agent' | 'org'
  memory_type  TEXT DEFAULT 'fact',-- 'fact' | 'preference' | 'summary' | 'entity' | 'instruction'
  key          TEXT,               -- for key-value access; null for semantic-only
  value        TEXT NOT NULL,      -- JSON or plain text
  embedding_id TEXT,               -- Qdrant point ID if also stored as vector
  source_run   TEXT,               -- run_id that created this memory
  importance   REAL DEFAULT 0.5,   -- 0.0 to 1.0; used for memory pruning
  access_count INTEGER DEFAULT 0,  -- how many times this memory has been retrieved
  last_accessed TEXT,
  expires_at   TEXT,               -- null = permanent
  created_at   TEXT DEFAULT (datetime('now')),
  updated_at   TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_memories_agent_scope  ON agent_memories(agent_id, scope);
CREATE INDEX idx_memories_user_agent   ON agent_memories(user_id, agent_id);
CREATE INDEX idx_memories_org          ON agent_memories(org_id, scope) WHERE agent_id IS NULL;
CREATE INDEX idx_memories_key          ON agent_memories(agent_id, key) WHERE key IS NOT NULL;
```

**Qdrant namespaces for memory:**
```
org_{orgId}_agent_memory          ← org-level collective memory (Tier 3)
org_{orgId}_orbit_agent_memory    ← agent-specific semantic memories (Tier 2)
```

---

### Memory Resolution at Run Start

When an agent run begins, the execution engine loads memories in this order:

```
1. Create session memory namespace in Redis (Tier 1 ready)

2. Load user-scoped memories for this user + agent
   → SELECT * FROM agent_memories WHERE user_id = ? AND agent_id = ? AND scope = 'user'

3. Load agent-scoped memories
   → SELECT * FROM agent_memories WHERE agent_id = ? AND scope = 'agent'

4. Semantic search org memory relevant to this query
   → Qdrant search: org_{orgId}_agent_memory, query = user's input, top_k = 5

5. Inject all memories into agent system prompt:
   [MEMORY]
   User preferences: formal tone, Spanish language
   Agent context: last sync was 2026-02-25
   Company instructions: route pricing questions to sales
   [END MEMORY]
```

---

### Memory Nodes in Agent Builder

The Agent Builder canvas has three memory node types:

```
┌──────────────────┐    ┌──────────────────┐    ┌──────────────────┐
│  Memory: Read    │    │  Memory: Write   │    │  Memory: Delete  │
│                  │    │                  │    │                  │
│  Scope: [user ▼] │    │  Scope: [user ▼] │    │  Scope: [user ▼] │
│  Lookup: key     │    │  Key: tone_pref  │    │  Key: ________   │
│  Key: tone_pref  │    │  Value: {input}  │    │                  │
│  → output: value │    │  Type: preference│    │  [Confirm delete]│
└──────────────────┘    └──────────────────┘    └──────────────────┘
```

**Memory Read node:**
- Lookup method: `exact_key` (fast, direct lookup) or `semantic` (vector similarity search)
- Scope: `session` | `user` | `agent` | `org`
- Output: stored as variable used in next steps

**Memory Write node:**
- Can write static values or dynamic values from previous step outputs
- `memory_type` tag helps categorize (fact, preference, summary, entity, instruction)
- Optional TTL — e.g., cache a result for 1 hour

**Memory Auto-write (implicit):**
- At end of every run: agent auto-writes a `summary` memory entry with key `last_run_summary_{runId}`
- This lets the next run optionally recall "what happened last time"

---

### Memory Management UI

**Route:** `/orbit/agents/{agentId}/memory` (tab within agent detail page)

```
┌──────────────────────────────────────────────────────────────────────┐
│  Support Bot — Memory                                                │
├──────────────────────────────────────────────────────────────────────┤
│  USER MEMORIES  (personal to each user)                              │
│  user: alice@co.com                                                  │
│    tone_preference     "formal"          fact        3 days ago      │
│    preferred_language  "Spanish"         preference  5 days ago      │
│                                                               [Del]  │
├──────────────────────────────────────────────────────────────────────┤
│  AGENT MEMORIES  (shared across all users)                           │
│    last_sync_timestamp  "2026-02-25..."  fact        2 hours ago     │
│    known_competitors    ["X","Y","Z"]    entity      1 week ago      │
│                                                               [Del]  │
├──────────────────────────────────────────────────────────────────────┤
│  ORG MEMORIES  (injected into all agents — Admin only)               │
│    "Always refer to the company as Gruveon"    instruction  Feb 20   │
│    "Route pricing questions to sales team"     instruction  Feb 18   │
│                                          [+ Add Instruction] [Del]   │
└──────────────────────────────────────────────────────────────────────┘
```

**Org Memory editor** (at `/settings/org-memory`):
- Admins write plain-text instructions
- Each instruction is embedded and stored in Qdrant
- Agents automatically retrieve relevant instructions via semantic search at run start

---

### Memory Service API

```python
# apps/ai-service/app/services/memory.py

class MemoryService:

    async def load_run_context(self, agent_id: str, org_id: str, user_id: str, query: str) -> MemoryContext:
        """Load all memory tiers into a single context object for injection into agent prompt."""
        user_memories  = await self.get_persistent(agent_id, org_id, user_id, scope='user')
        agent_memories = await self.get_persistent(agent_id, org_id, user_id=None, scope='agent')
        org_memories   = await self.search_org_memory(org_id, query, top_k=5)
        return MemoryContext(user=user_memories, agent=agent_memories, org=org_memories)

    async def write(self, agent_id: str, org_id: str, user_id: str | None,
                    scope: str, key: str, value: Any, memory_type: str = 'fact') -> None:
        """Write a memory entry. Also embeds in Qdrant if semantic search needed."""
        ...

    async def read(self, agent_id: str, org_id: str, user_id: str | None,
                   scope: str, key: str) -> Any | None:
        """Exact key lookup from agent_memories table."""
        ...

    async def search(self, agent_id: str, org_id: str, scope: str,
                     query: str, top_k: int = 5) -> list[MemoryEntry]:
        """Semantic search — finds most relevant memories by meaning."""
        ...

    async def write_run_summary(self, run_id: str, agent_id: str, org_id: str,
                                 user_id: str, summary: str) -> None:
        """Auto-called at end of every run to persist a summary."""
        ...

    async def delete(self, memory_id: str, org_id: str) -> None:
        """Remove a memory entry and its Qdrant vector if present."""
        ...
```

---

### Memory + Privacy

| Scope | Who Can Read | Who Can Delete | Retention |
|---|---|---|---|
| Session | Agent only (current run) | Auto-deleted after run | 24h max |
| User | Agent + that user | User or Admin | Until deleted |
| Agent | All users of that agent | Admin only | Until deleted |
| Org | All agents in org | Org Admin only | Until deleted |

**Data isolation:** `org_id` is always enforced. An agent from Org A can never read memory from Org B. User-scoped memories are additionally isolated by `user_id`.

**Memory pruning:** Memories with `importance < 0.2` and `access_count = 0` older than 90 days are auto-pruned by a weekly background job.

---

*Document maintained by the Gruveon Platform Team.*
