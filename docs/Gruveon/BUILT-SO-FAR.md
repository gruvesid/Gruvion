# Orbit Enterprise AI Platform — What's Built

> **Last updated:** February 2026
> This document captures everything implemented so far across the Node API, Python AI service, SQLite database, and Next.js frontend.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Database Schema](#2-database-schema)
3. [API Endpoints (Node / Hono)](#3-api-endpoints-node--hono)
4. [AI Service Endpoints (Python / FastAPI)](#4-ai-service-endpoints-python--fastapi)
5. [Frontend Tabs & Features](#5-frontend-tabs--features)
6. [Data Source Connectors](#6-data-source-connectors)
7. [Search & Ask (RAG)](#7-search--ask-rag)
8. [Agents](#8-agents)
9. [Workflows](#9-workflows)
10. [Knowledge Base Articles](#10-knowledge-base-articles)
11. [Analytics Dashboard](#11-analytics-dashboard)
12. [Auto-Sync Scheduler](#12-auto-sync-scheduler)
13. [Key Files Reference](#13-key-files-reference)
14. [Pending & Upcoming Work](#14-pending--upcoming-work)

---

## 1. Architecture Overview

```
Browser (Next.js)
      │
      ▼
Node API  (apps/api — Hono)          ← auth, DB reads/writes, job tracking
      │
      ▼
AI Service (apps/ai-service — FastAPI) ← embeddings, vector search, LLM calls
      │
      ▼
Qdrant Cloud                           ← vector store (one collection per data source)
SQLite (better-sqlite3)                ← relational metadata
```

**Collection naming:** Every data source gets its own Qdrant collection named
`orbit_{source_slug}_{shortId}` (e.g. `orbit_salesforce_data_a1b2c3d4`).
Each source's chunks are isolated in their own collection.

---

## 2. Database Schema

All tables live in the same SQLite database (`apps/api/data/sf2d365.db`).
Migrations run automatically on server boot via `apps/api/src/services/database.ts`.

> **Note:** Internal SQLite table names retain the legacy `glean_` prefix. The product-facing name is **Orbit**.

### `glean_data_sources`
Tracks every connected data source.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | FK → users |
| `name` | TEXT | Display name |
| `source_type` | TEXT | `url` \| `text` \| `file` \| `salesforce` \| `notion` |
| `config` | TEXT | JSON blob — connector-specific credentials/settings (encrypted at rest) |
| `status` | TEXT | `pending` \| `indexing` \| `indexed` \| `error` |
| `document_count` | INTEGER | Number of chunks indexed |
| `error_message` | TEXT | Set when status = error |
| `collection_name` | TEXT | Qdrant collection used |
| `last_synced_at` | TEXT | ISO datetime |
| `sync_schedule` | TEXT | `none` \| `daily` \| `weekly` (added via ALTER) |
| `next_sync_at` | TEXT | ISO datetime of next scheduled sync (added via ALTER) |
| `workspace_id` | TEXT | FK → glean_workspaces (added via ALTER) |
| `created_at` | TEXT | Auto |
| `updated_at` | TEXT | Auto |

### `glean_indexing_jobs`
Async job tracking for each indexing run.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | FK → users |
| `source_id` | TEXT | FK → glean_data_sources |
| `status` | TEXT | `queued` \| `processing` \| `completed` \| `failed` |
| `progress` | INTEGER | 0–100 |
| `total_chunks` | INTEGER | |
| `processed_chunks` | INTEGER | |
| `error_message` | TEXT | |
| `started_at` | TEXT | |
| `completed_at` | TEXT | |
| `created_at` | TEXT | Auto |

### `glean_agents`
User-defined AI agents.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | |
| `name` | TEXT | |
| `description` | TEXT | |
| `instructions` | TEXT | System prompt for the agent |
| `tools` | TEXT | JSON array of enabled tools (added via ALTER) |
| `source_ids` | TEXT | JSON array of allowed source IDs (added via ALTER) |
| `salesforce_org_id` | TEXT | Linked Salesforce org (added via ALTER) |
| `status` | TEXT | `active` \| `draft` |
| `created_at` / `updated_at` | TEXT | |

### `glean_agent_runs`
Execution log for each agent conversation turn.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | |
| `agent_id` | TEXT | FK → glean_agents |
| `input` | TEXT | User message |
| `output` | TEXT | Agent answer |
| `steps` | TEXT | JSON array of reasoning steps |
| `sources_used` | TEXT | JSON array of source IDs |
| `status` | TEXT | `running` \| `completed` \| `failed` |
| `error_message` | TEXT | |
| `started_at` / `completed_at` | TEXT | |
| `created_at` | TEXT | |

### `glean_workflows` (Orbit Workflows)
User-defined multi-step automated workflows.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | |
| `name` | TEXT | |
| `description` | TEXT | |
| `trigger_type` | TEXT | `manual` |
| `steps` | TEXT | JSON array of step configs |
| `status` | TEXT | `active` \| `draft` |
| `webhook_secret` | TEXT | When set, workflow can be triggered via `POST .../webhook` |
| `schedule_type` | TEXT | `none` \| `hourly` \| `daily` \| `weekly` |
| `schedule_time` | TEXT | `HH:mm` for daily/weekly (e.g. `09:00`) |
| `next_run_at` | TEXT | Next scheduled run (SQLite datetime) |
| `created_at` / `updated_at` | TEXT | |

### `glean_workflow_runs`
Execution log per workflow run.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | |
| `workflow_id` | TEXT | FK → glean_workflows |
| `trigger_input` | TEXT | Free-text input to workflow |
| `step_outputs` | TEXT | JSON array of per-step results |
| `status` | TEXT | `running` \| `completed` \| `failed` |
| `error_message` | TEXT | |
| `started_at` / `completed_at` | TEXT | |
| `created_at` | TEXT | |

### `glean_articles`
Knowledge Base articles (manually written or AI-generated).

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | |
| `title` | TEXT | |
| `content` | TEXT | Markdown body |
| `tags` | TEXT | JSON string array |
| `status` | TEXT | `draft` \| `published` |
| `vector_indexed` | INTEGER | 1 = indexed in Qdrant |
| `created_at` / `updated_at` | TEXT | |

### `glean_search_logs`
Fire-and-forget analytics — every search is logged.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | UUID |
| `user_id` | TEXT | |
| `query` | TEXT | |
| `result_count` | INTEGER | |
| `created_at` | TEXT | |

### `glean_workspaces` + `glean_workspace_members`
Multi-user shared knowledge bases.

| Table | Key Columns |
|-------|-------------|
| `glean_workspaces` | `id`, `name`, `owner_id` |
| `glean_workspace_members` | `workspace_id`, `user_id`, `role` (admin/member/viewer) |

### `glean_audit_log`
Compliance — agent runs and workflow runs logged automatically.

| Column | Type | Notes |
|--------|------|-------|
| `id` | TEXT PK | |
| `user_id` | TEXT | |
| `action` | TEXT | e.g. `agent_run`, `workflow_run` |
| `resource_type` / `resource_id` | TEXT | |
| `details` | TEXT | JSON |
| `created_at` | TEXT | |

---

## 3. API Endpoints (Node / Hono)

File: `apps/api/src/routes/orbit.ts`
Registered in: `apps/api/src/index.ts`
All endpoints require `authMiddleware` (JWT session).

### Data Sources

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/orbit/data-sources` | List all sources for current user |
| `POST` | `/api/orbit/data-sources` | Create source + trigger background indexing |
| `PATCH` | `/api/orbit/data-sources/:id` | Update `sync_schedule` (none/daily/weekly) |
| `DELETE` | `/api/orbit/data-sources/:id` | Delete source + its jobs |

**POST body:**
```json
{
  "name": "My Source",
  "source_type": "url | text | file | salesforce | notion",
  "config": { ... }
}
```

**Config shapes per type:**
- `url` → `{ url: "https://..." }`
- `text` → `{ content: "plain text..." }`
- `file` → `{ filename: "doc.pdf", content_base64: "..." }`
- `salesforce` → `{ org_id, objects: JSON.stringify(string[]), field_names_by_object?: { [objectApiName]: string[] } }`
- `notion` → `{ api_key, page_url }` or `{ api_key, database_url }`

### Indexing Jobs

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/orbit/jobs` | List last 50 jobs for user |
| `GET` | `/api/orbit/jobs/:jobId` | Get single job status |

### Search & Ask

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/orbit/search` | Semantic search (returns ranked passages) |
| `POST` | `/api/orbit/ask` | RAG Q&A with multi-turn history + suggestions |

**POST /api/orbit/search body:**
```json
{ "query": "...", "limit": 10 }
```

**POST /api/orbit/ask body:**
```json
{
  "query": "What is our refund policy?",
  "limit": 6,
  "history": [
    { "question": "previous question", "answer": "previous answer" }
  ]
}
```

**POST /api/orbit/ask response:**
```json
{
  "answer": "Based on your data sources...",
  "sources": ["source-id-1", "source-id-2"],
  "chunks": [ { "content": "...", "source_name": "...", "score": 0.87 } ],
  "suggestions": ["What about returns?", "How long does processing take?", "..."]
}
```

### Agents

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/orbit/agents` | List agents |
| `POST` | `/api/orbit/agents` | Create agent |
| `PUT` | `/api/orbit/agents/:id` | Update agent |
| `DELETE` | `/api/orbit/agents/:id` | Delete agent + run history |
| `GET` | `/api/orbit/agents/:id/runs` | Get last 50 runs for agent |
| `POST` | `/api/orbit/agents/:id/run` | Execute agent with message + history |

### Workflows

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/orbit/workflows` | List workflows |
| `POST` | `/api/orbit/workflows` | Create workflow |
| `PUT` | `/api/orbit/workflows/:id` | Update workflow (body may include `schedule_type`, `schedule_time`) |
| `DELETE` | `/api/orbit/workflows/:id` | Delete workflow + run history |
| `GET` | `/api/orbit/workflows/:id/runs` | Get last 20 runs |
| `POST` | `/api/orbit/workflows/:id/run` | Execute workflow with input |
| `POST` | `/api/orbit/workflows/:id/webhook` | **Webhook trigger** — no JWT; auth via `X-Webhook-Secret` header |
| `GET` | `/api/orbit/salesforce-orgs/:orgId/objects/:objectName/fields` | Auto-discover fields for field picker |
| `GET` | `/api/orbit/collections` | List user's Orbit collections + existence |
| `DELETE` | `/api/orbit/collections` | Delete user's Orbit collection (clears all indexed data) |
| `POST` | `/api/orbit/export-dataset` | Export indexed chunks (JSON); body: `{ limit?: number }` |

### Workspaces

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/orbit/workspaces` | Create workspace |
| `GET` | `/api/orbit/workspaces` | List workspaces user is member of |
| `GET` | `/api/orbit/workspaces/:id` | Get workspace + members |
| `POST` | `/api/orbit/workspaces/:id/members` | Add member |
| `DELETE` | `/api/orbit/workspaces/:id/members/:userId` | Remove member |
| `DELETE` | `/api/orbit/workspaces/:id` | Delete workspace (owner only) |

### Knowledge Base Articles

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/orbit/articles` | List articles |
| `POST` | `/api/orbit/articles` | Create article (draft) |
| `PUT` | `/api/orbit/articles/:id` | Update article |
| `DELETE` | `/api/orbit/articles/:id` | Delete article |
| `POST` | `/api/orbit/articles/generate` | AI-generate article from topic |
| `POST` | `/api/orbit/articles/:id/publish` | Publish → index into Qdrant |

### Analytics

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/orbit/analytics` | Aggregated stats (sources, searches, jobs) |

---

## 4. AI Service Endpoints (Python / FastAPI)

File: `apps/ai-service/app/api/orbit_routes.py`
Router prefix: `/orbit`
Registered in: `apps/ai-service/app/main.py`

### `POST /orbit/index`
Index pre-chunked documents into Qdrant.

```json
{
  "collection_name": "orbit_salesforce_data_a1b2c3d4",
  "documents": [
    { "id": "chunk_0", "text": "...", "source_name": "My Doc", "source_id": "uuid", "source_type": "text" }
  ]
}
```
Calls `vector_store.upsert_documents()` — stores text + metadata in Qdrant.

### `POST /orbit/parse-and-index`
Accept a base64-encoded file, extract text, chunk, and index.

Supported file types: `pdf`, `txt`, `md`, `markdown`, `rst`, `csv`, `docx`, `pptx`, `xlsx`, `html`

- PDF: tries `pypdf` first, falls back to `pdfplumber`
- **Chunking**: `ChunkingStrategy` — by_headers for markdown (split by # ## ###), recursive (1000 chars, 200 overlap) for other docs

### `POST /orbit/search`
Dense vector search across a collection.

```json
{ "collection_name": "orbit_salesforce_data_a1b2c3d4", "query": "...", "limit": 10 }
```

Returns:
```json
{ "results": [{ "content": "...", "source_name": "...", "source_id": "...", "source_type": "...", "score": 0.91 }] }
```

- **Hybrid search**: When `QDRANT_HYBRID=true`, collections use dense + sparse vectors; search uses Qdrant Query API (prefetch + RRF fusion). Requires Qdrant 1.10+
- **Reranking**: Optional Cohere reranking — when `COHERE_API_KEY` is set, results are reranked via `rerank-english-v3.0`

### `POST /orbit/ask`
RAG Q&A: retrieves context, builds grounded answer with the user's LLM, generates follow-up suggestions concurrently.

```json
{
  "query": "What is the return policy?",
  "collection_name": "orbit_salesforce_data_a1b2c3d4",
  "limit": 6,
  "history": [{ "question": "...", "answer": "..." }],
  "llm_provider": "openai",
  "llm_api_key": "sk-...",
  "llm_model": "gpt-4o"
}
```

Key implementation details:
- **History** is converted to alternating `user` / `assistant` messages fed to the LLM
- **Suggestions** are generated via a second LLM call running **concurrently** (`asyncio.gather`) — zero added latency
- Deduplicates sources by `source_id`

### `POST /orbit/agent/run`
Agentic RAG: search knowledge base → build grounded answer with agent's custom system prompt.

```json
{
  "message": "Summarise Q3 pipeline",
  "history": [{ "role": "user", "content": "..." }, { "role": "assistant", "content": "..." }],
  "collection_name": "orbit_salesforce_data_a1b2c3d4",
  "agent_instructions": "You are a sales analyst...",
  "llm_provider": "openai",
  "llm_api_key": "sk-...",
  "llm_model": "gpt-4o"
}
```

Returns: `{ "answer": "...", "steps": [...], "sources": [...] }`

### `POST /orbit/workflow/run`
Execute a multi-step workflow. Supports step types:

| Step type | Behaviour |
|-----------|-----------|
| `search` | Query vector store with `{{input}}` or prior step output |
| `transform` | LLM call with configurable prompt template (`{{steps.0.output}}` interpolation) |
| `agent` | Agent run with configurable instructions |
| `webhook` | HTTP POST to external URL with interpolated payload |

### `POST /orbit/article/generate`
AI-generate a structured knowledge article from a topic, optionally grounding it in indexed knowledge.

---

## 5. Frontend Tabs & Features

File: `apps/web/src/app/(app)/orbit/page.tsx`
Canvas: `apps/web/src/app/(app)/orbit/canvas/page.tsx`

The page has **6 tabs**:

| Tab | What's inside |
|-----|---------------|
| Search | Semantic search + Ask (RAG) mode |
| Data Sources | Connector management, status, auto-sync |
| Agents | Create/chat with custom AI agents |
| Workflows | Build and run multi-step pipelines (+ canvas view) |
| Knowledge Base | Write/generate/publish articles |
| Analytics | Usage and indexing stats |

### Shared State
- `useApi()` hook handles auth headers + `apiFetch()` calls
- All lists fetched on tab activation via `useEffect` / tab change
- 3-second polling for jobs in `indexing` state (clears when done)

---

## 6. Data Source Connectors

Managed in `indexSource()` function inside `apps/api/src/routes/orbit.ts`.

### URL
- Config: `{ url: "https://..." }`. Node API queues indexing; orbit-indexer fetches the URL.
- When `FIRECRAWL_API_KEY` is set: uses Firecrawl API for JS-rendered pages (headless).
- Otherwise: simple fetch + HTML strip (static pages only).

### Plain Text
- Content from dialog textarea
- Chunked by AI service `POST /orbit/parse-and-index` with `.txt` filename

### File Upload
- Base64-encoded in browser, sent to `POST /api/orbit/data-sources`
- **Size limit**: 10MB default (env `ORBIT_FILE_MAX_MB`), enforced in API + AI service; returns 413 if exceeded
- Forwarded to AI service `POST /orbit/parse-and-index`
- Supports: PDF, DOCX, PPTX, XLSX, HTML, CSV, TXT, MD

### Salesforce
- Uses existing Salesforce OAuth tokens stored in DB
- **Field picker**: `GET /api/orbit/salesforce-orgs/:orgId/objects/:objectName/fields` returns `{ fields: [{ name, label, type }] }`
- **Add-source dialog**: collapsible "Customize fields (optional)" — per-object "Pick fields" opens a multi-select dialog
- Config: `{ org_id, objects, field_names_by_object?: { [objectApiName]: string[] } }`

### Confluence
- Config: `{ base_url, email, api_token, space_keys?: string[] }` or `{ base_url, email, api_token, cql?: string }`
- Uses Confluence REST API; fetches pages by space keys or CQL, strips HTML from body.storage

### Jira
- Config: `{ base_url, email, api_token, jql?, max_results? }`
- Uses Jira REST API search with JQL; indexes issue key, summary, description, status

### HubSpot
- Config: `{ api_key, object_types?: ["contacts","companies","deals"] }`
- Uses HubSpot CRM API; indexes contacts, companies, deals (private app token)

### Notion
- Requires a Notion Internal Integration token (`secret_xxx`)
- **Page mode** (`page_url`): index single page + child pages recursively
- **Database mode** (`database_url`): index all pages in a database
- Fetches page title via `GET https://api.notion.com/v1/pages/{pageId}`
- Recursively fetches block children up to **depth 4**
- Handles nested `child_page` blocks

### Config Storage
All connector configs (including tokens/credentials) are stored in the `config` column of `glean_data_sources` **encrypted at rest** (AES-256-GCM using `ENCRYPTION_KEY`). Helper: `apps/api/src/utils/orbit-config.ts`.

---

## 7. Search & Ask (RAG)

### Permission-aware retrieval (ACL filtering)
- All Orbit search paths (search, ask, agent, workflow, article generation) accept optional `filter_payload`.
- Format: `{"source_ids": ["id1", "id2"]}` — restricts results to chunks from those source IDs.
- When workspaces exist, the Node API computes `allowed_source_ids` from user/workspace membership.

### Search Mode
- Text input → `POST /api/orbit/search`
- Results rendered as cards: snippet, source name, type icon, relevance score badge

### Ask Mode
- Toggle between "Search" and "Ask" modes with a pill button
- **Multi-turn conversation**: full history passed on each request
- **Follow-up suggestions**: 3 clickable question chips below latest AI answer
- **"New conversation"** button resets history

---

## 8. Agents

### What an Agent is
An agent has a **name**, **description**, and **system instructions** (its custom persona/role).
When you chat with it, it:
1. Searches indexed knowledge base (Qdrant) for relevant context
2. Injects context into its system prompt
3. Generates a grounded answer using the configured LLM
4. Returns the answer, reasoning steps, and source IDs

### UI Flow
- **Agents list view**: cards showing name, description, status badge, run count
- **Create Agent dialog**: name + description + instructions textarea
- **Agent chat view**: click an agent → full chat interface with run history sidebar

---

## 9. Workflows

### What a Workflow is
A workflow is an ordered list of **steps** that execute sequentially.
Each step receives the output of the previous step (or the initial trigger input).

### Step Types

| Type | What it does |
|------|-------------|
| `search` | Vector search in knowledge base (supports `{{input}}` template) |
| `transform` | LLM call with a custom prompt (supports `{{steps.N.output}}` interpolation) |
| `agent` | Runs an agent with a message derived from prior steps |
| `webhook` | HTTP POST to an external URL with a configurable JSON payload |

### UI Flow
- **Workflow list view**: cards with name, status, step count, last run info
- **Workflow editor**: add/remove/reorder steps with step-type selector
- **Canvas view**: visual flow builder at `/orbit/canvas`
- **Run modal**: provide trigger input text → executes → shows per-step output
- **Run history**: last 20 runs per workflow

---

## 10. Knowledge Base Articles

### What it is
A structured store of markdown articles that can be:
- Written manually in the editor
- AI-generated from a topic (optionally grounded in indexed sources)
- Published → automatically indexed into Qdrant so they appear in Search and Ask results

### UI Flow
- **Articles list**: cards with title, tags, status badge (`draft` / `published`), word count
- **Create/Edit dialog**: title + tags + markdown editor + "AI Generate" button
- **Publish button**: sends article content to AI service for indexing

---

## 11. Analytics Dashboard

Tab shows aggregated statistics pulled from `GET /api/orbit/analytics`:

### Sources Panel
- Total sources, breakdown by status (indexed / indexing / error / pending)
- Total chunks indexed across all sources
- Sources by type with chunk counts

### Platform Panel
- Agent count, Workflow count, Article count, Published article count

### Search Activity Panel
- Queries in last 24h / 7d / 30d
- Daily search volume chart (last 30 days)
- Top queries table (query, count, avg results)

### Recent Jobs Panel
- Last 10 indexing jobs with source name, type, status, chunks processed, timing

---

## 12. Auto-Sync Scheduler

File: `apps/api/src/routes/orbit.ts` (exported) + `apps/api/src/index.ts` (called on boot)

```
startOrbitScheduler()
  ├── runs immediately on server boot (catches missed syncs)
  └── repeats every 15 minutes
        └── SELECT sources WHERE sync_schedule != 'none'
                                AND next_sync_at <= NOW()
                                AND status != 'indexing'
              └── for each due source:
                    ├── SET status = 'indexing'
                    ├── INSERT new indexing job
                    └── call indexSource() (fire-and-forget)
```

### Schedule Options
Each data source card has a pill toggle: **Off / Daily / Weekly**

`PATCH /api/orbit/data-sources/:id` with `{ sync_schedule: "none" | "daily" | "weekly" }`:
- `daily` → `next_sync_at = now + 24h`
- `weekly` → `next_sync_at = now + 7 days`
- `none` → `next_sync_at = null`

---

## 13. Key Files Reference

| File | Role |
|------|------|
| `apps/web/src/app/(app)/orbit/page.tsx` | All frontend — 6 tabs, all UI components |
| `apps/web/src/app/(app)/orbit/canvas/page.tsx` | Visual workflow canvas |
| `apps/web/src/components/orbit/WorkflowFlowCanvas.tsx` | Canvas flow component |
| `apps/api/src/routes/orbit.ts` | All Orbit API routes (Hono) |
| `apps/api/src/services/database.ts` | DB migrations for all Orbit tables |
| `apps/api/src/index.ts` | Route registration + `startOrbitScheduler()` + `startOrbitWorkflowScheduler()` calls |
| `apps/api/src/utils/orbit-config.ts` | Encrypt/decrypt connector config at rest |
| `apps/api/src/services/orbit-indexer.ts` | Core indexing logic (runOrbitIndexing) |
| `apps/api/src/services/orbit-indexing-queue.ts` | BullMQ queue + worker for async indexing |
| `apps/ai-service/app/api/orbit_routes.py` | AI service routes (FastAPI) — prefix `/orbit` |
| `apps/ai-service/app/main.py` | Registers orbit router |
| `apps/ai-service/app/services/vectorstore.py` | Qdrant upsert/search (shared) |
| `apps/ai-service/app/services/reranker.py` | Cohere rerank service (optional via `COHERE_API_KEY`) |
| `apps/ai-service/app/services/chunking.py` | ChunkingStrategy: recursive, by_headers, fixed_size |
| `apps/ai-service/app/services/llm_client.py` | LLM client abstraction (shared) |

---

## 14. Pending & Upcoming Work

### Completed ✅
- [x] Connector credentials encryption — `config` encrypted at rest (AES-256-GCM)
- [x] URL connector — optional Firecrawl for JS-rendered pages; falls back to simple fetch
- [x] File upload size limit — configurable via `ORBIT_FILE_MAX_MB`; 413 if exceeded
- [x] Salesforce field picker — returns name/label/type per object
- [x] Notion sub-page discovery — database_url support
- [x] Document chunking — ChunkingStrategy (recursive, by_headers, fixed_size)
- [x] BullMQ async queue — falls back to direct run when Redis unavailable
- [x] Hybrid search — `QDRANT_HYBRID=true` enables dense + sparse with RRF fusion
- [x] Multi-format parsing — DOCX, PPTX, XLSX, HTML
- [x] Collection management APIs — GET/DELETE /api/orbit/collections
- [x] Reranking — Cohere rerank-english-v3.0 (optional)
- [x] Permission-aware retrieval — filter_payload support for source ACL
- [x] Webhook triggers — `POST /api/orbit/workflows/:id/webhook`
- [x] Schedule triggers — workflows run on hourly/daily/weekly
- [x] More connectors — Confluence, Jira, HubSpot
- [x] Workspaces schema — `glean_workspaces`, `glean_workspace_members`
- [x] Workspace APIs — create, list, get, add/remove members
- [x] Audit log — `glean_audit_log`; agent_run and workflow_run logged automatically
- [x] Fine-tuning export — `POST /api/orbit/export-dataset`
- [x] Visual workflow canvas — `/orbit/canvas` with flow builder UI

### Next — Per Gruveon Architecture Roadmap
- [ ] Connectors Hub — unified connector catalog replacing raw `llm_configs`/`vector_configs`
- [ ] API versioning — `/v1/orbit/*` routes alongside existing `/api/orbit/*`
- [ ] Multi-tenancy — `organizations` + `teams` + RBAC tables
- [ ] Event Bus — Redis Streams for cross-app communication
- [ ] Platform-level Agent Registry — agents callable from Shift and Sense
- [ ] Agent Memory System — session, persistent, org-level tiers
- [ ] External API keys — `gvn_live_*` keys for machine-to-machine access

---

*Updated February 2026 — reflects Orbit (formerly Glean) naming and current file structure.*
