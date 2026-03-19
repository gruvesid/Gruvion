# Implementation Roadmap

> Phase-wise plan to build the Enterprise AI Platform.
> Each phase is independently deployable and adds immediate value.

---

## Phase Overview

```
Phase 1: Foundation (Vector + Search)     ← You are here
   ↓
Phase 2: Intelligence (Agents + RAG)
   ↓
Phase 3: Automation (Workflows + Connectors)
   ↓
Phase 4: Enterprise (Security + Scale)
```

---

## Phase 1: Foundation - Vector Operations & Search API

**Goal:** Expose production-ready vector APIs with async indexing, chunking, hybrid search, and re-ranking.

**Duration estimate:** 2-3 weeks

### 1.1 Async Indexing Queue

| Task | Files to Create/Modify | Details |
|------|----------------------|---------|
| Add Redis + BullMQ | `package.json`, `.env` | `npm install bullmq ioredis` |
| Create indexing queue service | `apps/api/src/services/indexing-queue.ts` (NEW) | Queue definition, worker, job types |
| Create indexing routes | `apps/api/src/routes/indexing.ts` (NEW) | POST /ingest, GET /status, GET /jobs |
| Add job status tracking | `apps/api/src/services/database.ts` | Add `indexing_jobs` table |
| Wire queue to existing index logic | `apps/api/scripts/index-to-vector.ts` | Refactor to use queue instead of sync |

**Deliverables:**
- `POST /api/v1/ingest` - enqueue indexing job
- `GET /api/v1/ingest/status/:jobId` - check job progress
- `GET /api/v1/ingest/jobs` - list all jobs
- `DELETE /api/v1/ingest/jobs/:jobId` - cancel job
- Worker processes 3 concurrent jobs with retry + exponential backoff

### 1.2 Document Chunking

| Task | Files | Details |
|------|-------|---------|
| Recursive text splitter | `apps/ai-service/app/services/chunking.py` (NEW) | chunk_size=1000, overlap=200 |
| Header-based splitter | Same file | Split by markdown headers |
| Integrate into index pipeline | `apps/ai-service/app/services/vectorstore.py` | Replace 2000-char truncation with chunking |
| Chunk metadata in payloads | `apps/api/src/services/index-to-qdrant.ts` | Add chunk_index, total_chunks, section_title |

**Deliverables:**
- `ChunkingStrategy` class with `recursive()`, `by_headers()`, `fixed_size()` methods
- Each chunk carries parent document metadata + position info
- Existing Wisdom indexing uses recursive chunking instead of truncation

### 1.3 Multi-Format Parsing

| Task | Files | Details |
|------|-------|---------|
| PDF parser | `apps/ai-service/app/services/parsers.py` (NEW) | PyMuPDF (already partial in documents.py) |
| DOCX parser | Same file | python-docx |
| HTML parser | Same file | BeautifulSoup |
| CSV/XLSX parser | Same file | openpyxl, csv stdlib |
| PPTX parser | Same file | python-pptx |
| Router function | Same file | Route by content_type/extension |

**Deliverables:**
- `DocumentParser.parse(content, filename, content_type) → str`
- Support: PDF, DOCX, PPTX, XLSX, HTML, CSV, Markdown, plain text, code files

### 1.4 Hybrid Search

| Task | Files | Details |
|------|-------|---------|
| Enable sparse vectors on collection creation | `apps/ai-service/app/services/vectorstore.py` | Add `sparse_vectors: {"text-sparse": {"modifier": "idf"}}` |
| Generate sparse embeddings | `apps/ai-service/app/services/sparse_encoder.py` (NEW) | Simple token-frequency approach (or SPLADE model) |
| Implement Qdrant prefetch+fusion query | `apps/ai-service/app/services/vectorstore.py` | Use `POST /collections/{name}/points/query` with RRF |
| Flip hybrid search flag | `apps/ai-service/app/config.py` | `USE_HYBRID = True` |

**Deliverables:**
- Collections created with both dense and sparse vectors
- Hybrid search using Qdrant's native RRF fusion
- Fallback to dense-only if sparse not available

### 1.5 Re-ranking

| Task | Files | Details |
|------|-------|---------|
| Add Cohere rerank integration | `apps/ai-service/app/services/reranker.py` (NEW) | `pip install cohere` |
| Add rerank step to search pipeline | `apps/ai-service/app/services/vectorstore.py` | After retrieval, before returning results |
| Add COHERE_API_KEY to config | `apps/ai-service/app/config.py`, `.env` | Optional - skip rerank if not configured |

**Deliverables:**
- `Reranker.rerank(query, documents, top_n)` using Cohere rerank-english-v3.0
- Optional: skip rerank if API key not set
- Rerank applied to search and RAG context retrieval

### 1.6 Collection Management APIs

| Task | Files | Details |
|------|-------|---------|
| Collection CRUD routes | `apps/api/src/routes/collections.ts` (NEW) | PUT, GET, DELETE /api/v1/collections |
| Enhanced collection creation | `apps/api/src/services/qdrant-index.ts` | Add sparse vectors, quantization, payload indexes |
| Payload index management | Same file | Auto-create indexes for tenant_id, source_type, etc. |

**Deliverables:**
- Full collection CRUD API
- Collections created with hybrid search support by default
- Automatic payload indexes for common filter fields

---

## Phase 2: Intelligence - Agents & Enhanced RAG

**Goal:** Agent builder with Plan-Eval-Adapt-Execute loop, enhanced RAG with citations, knowledge base.

**Duration estimate:** 3-4 weeks

### 2.1 Enhanced RAG with Citations

| Task | Files | Details |
|------|-------|---------|
| Context assembler with dedup + merge | `apps/ai-service/app/services/rag.py` | Merge adjacent chunks, format with source attribution |
| Citation extraction | Same file | Parse `[Source N]` from LLM output, map to source metadata |
| Follow-up question generation | Same file | After answer, generate 2-3 follow-up questions |
| Update streaming with citation events | Same file | Emit `sources`, `citations`, `follow_ups` SSE events |

**Deliverables:**
- RAG answers include `[Source N]` citations
- Streaming responses emit source cards before answer starts
- Follow-up questions suggested after each answer

### 2.2 Agent Engine

| Task | Files | Details |
|------|-------|---------|
| Agent CRUD | `apps/api/src/routes/agents.ts` (NEW) | Create, read, update, delete agents |
| Agent config schema | `apps/api/src/services/agent-config.ts` (NEW) | Validation, defaults |
| Plan step decomposition | `apps/ai-service/app/services/agent_engine.py` (NEW) | LLM-based plan generation |
| Eval/safety check | Same file | Permission check, guardrail evaluation |
| Execute with streaming | Same file | Step-by-step execution with SSE |
| Tool registry | `apps/ai-service/app/services/agent_tools.py` (NEW) | Built-in tools: search, rag, summarize |
| DB tables | `apps/api/src/services/database.ts` | agents, agent_runs tables |

**Deliverables:**
- Agent CRUD API
- Plan-Eval-Adapt-Execute execution loop
- Built-in tools: vector search, RAG chat, summarize
- Streaming execution with step-by-step progress
- Guardrails: topic blockers, action approvals, scope restrictions

### 2.3 Knowledge Base

| Task | Files | Details |
|------|-------|---------|
| KB article CRUD | `apps/api/src/routes/knowledge.ts` (NEW) | Articles with markdown, collections |
| AI article generation | `apps/ai-service/app/services/knowledge_gen.py` (NEW) | Generate articles from search gaps |
| Auto-index KB to vector | `apps/api/src/services/knowledge-index.ts` (NEW) | Index articles into vector DB on create/update |
| Knowledge gap detection | `apps/ai-service/app/services/knowledge_gaps.py` (NEW) | Analyze search queries without good answers |
| DB tables | `apps/api/src/services/database.ts` | knowledge_articles, knowledge_collections |

**Deliverables:**
- Knowledge article CRUD with markdown editor
- AI-generated articles from topics
- Articles auto-indexed into vector DB
- Knowledge gap report (topics people search for without answers)

### 2.4 Permission-Aware Retrieval

| Task | Files | Details |
|------|-------|---------|
| Permission model | `apps/api/src/services/permissions.ts` (NEW) | ACL structure, group expansion |
| Permission sync | Same file | Sync from data source ACLs to vector payloads |
| Query-time filtering | `apps/ai-service/app/services/vectorstore.py` | Add permission filter to all search queries |
| DB tables | `apps/api/src/services/database.ts` | document_permissions |

**Deliverables:**
- Every document has permission metadata in vector payload
- Search queries automatically filter by user's ACL
- No permission escalation through RAG

---

## Phase 3: Automation - Workflows & Connectors

**Goal:** Visual workflow builder (n8n-style) and connector framework for external integrations.

**Duration estimate:** 4-6 weeks

### 3.1 Workflow Engine Backend

| Task | Files | Details |
|------|-------|---------|
| Workflow CRUD | `apps/api/src/routes/workflows.ts` (NEW) | Create, read, update, delete workflows |
| Workflow executor | `apps/api/src/services/workflow-executor.ts` (NEW) | Topological sort, execute nodes, expression resolution |
| Node handler registry | `apps/api/src/services/workflow-nodes/` (NEW dir) | One file per node type |
| Expression engine | `apps/api/src/services/workflow-expressions.ts` (NEW) | `={{$node['x'].json.field}}` resolution |
| Webhook trigger handler | `apps/api/src/routes/webhooks.ts` (NEW) | Incoming webhook → trigger workflow |
| Schedule trigger (cron) | `apps/api/src/services/workflow-scheduler.ts` (NEW) | node-cron or BullMQ repeatable jobs |
| DB tables | `apps/api/src/services/database.ts` | workflows, workflow_runs |

**Deliverables:**
- Workflow definition as JSON graph (nodes + connections)
- Execute workflows manually or via triggers
- Built-in nodes: webhook, HTTP, slack, email, vector search, RAG, IF/switch, loop
- Expression engine for data references between nodes
- Execution history with step-by-step logs

### 3.2 Workflow Canvas (Frontend)

| Task | Files | Details |
|------|-------|---------|
| Canvas component | `apps/web/src/app/(app)/workflows/page.tsx` (NEW) | React Flow based canvas |
| Node palette | `apps/web/src/components/workflow/NodePalette.tsx` (NEW) | Draggable node types |
| Node properties panel | `apps/web/src/components/workflow/NodeProperties.tsx` (NEW) | Config form per node type |
| Connection handling | React Flow built-in | Drag to connect nodes |
| Execution viewer | `apps/web/src/components/workflow/ExecutionViewer.tsx` (NEW) | View run logs, step status |

**Deliverables:**
- Drag-and-drop workflow builder
- Node palette with all available node types
- Properties panel for node configuration
- Live execution viewer showing step-by-step progress

### 3.3 Connector Framework

| Task | Files | Details |
|------|-------|---------|
| Connector definition schema | `apps/api/src/services/connectors/types.ts` (NEW) | ConnectorDefinition interface |
| Credential vault | `apps/api/src/services/connectors/credentials.ts` (NEW) | Encrypted credential storage |
| OAuth2 flow handler | `apps/api/src/services/connectors/oauth2.ts` (NEW) | Generic OAuth2 auth flow |
| Connector: HTTP/Webhook | `apps/api/src/services/connectors/http.ts` (NEW) | Generic HTTP connector |
| Connector: Slack | `apps/api/src/services/connectors/slack.ts` (NEW) | Slack Web API |
| Connector: Email | `apps/api/src/services/connectors/email.ts` (NEW) | SMTP/IMAP |
| Connector: Salesforce | `apps/api/src/services/connectors/salesforce.ts` (NEW) | SOQL, REST API |
| Custom connector builder | `apps/api/src/routes/connectors.ts` (NEW) | Define custom connectors via API |

**Deliverables:**
- Connector framework with auth, triggers, and actions
- Pre-built: HTTP, Slack, Email, Salesforce
- Custom connector builder
- Encrypted credential vault

---

## Phase 4: Enterprise - Security, Scale, & Polish

**Goal:** Enterprise-grade security, multi-tenant scaling, analytics, and MCP server.

**Duration estimate:** 4-6 weeks

### 4.1 Enterprise Security

| Task | Details |
|------|---------|
| Prompt injection detection | Sanitize inputs before LLM; detect adversarial patterns |
| Output PII filtering | Scan LLM responses for SSN, credit cards, API keys |
| Audit logging | Log every search, chat, agent action with full attribution |
| DLP integration | Optional classification of indexed content |
| Agent guardrails v2 | Sensitive topic detection with ML classifier |
| Rate limiting | Per-user, per-agent, per-org rate limits |

### 4.2 Multi-Tenant Scaling

| Task | Details |
|------|---------|
| Migrate to payload-based partitioning | Single collection with tenant_id filter instead of collection-per-org |
| Connection pooling | Optimize DB connections for high concurrency |
| Horizontal worker scaling | Multiple BullMQ workers across processes |
| Caching layer | Redis cache for frequent searches, embeddings |
| CDN for static assets | CloudFront/Vercel Edge for frontend |

### 4.3 Model Hub

| Task | Details |
|------|---------|
| Multi-provider LLM routing | Route to OpenAI/Claude/Gemini based on task type |
| Cost tracking per org | Track token usage and cost per organization |
| Fallback chains | Auto-fallback if primary model is down |
| Self-hosted model support | Optional Llama/Mistral via vLLM or Ollama |

### 4.4 MCP Server

| Task | Details |
|------|---------|
| MCP server implementation | Expose search, chat, get_person as MCP tools |
| Authentication | API key auth for external agents |
| Rate limiting | Per-key rate limits |
| Documentation | MCP tool definitions for external consumption |

### 4.5 Analytics Dashboard

| Task | Details |
|------|---------|
| Search analytics | Query volume, popular queries, zero-result queries |
| Agent analytics | Execution count, success rate, avg duration |
| Token cost tracking | Cost per org, per model, per feature |
| Knowledge gaps | Topics with searches but no good answers |

---

## Technology Dependencies

### Phase 1 - New Dependencies

```bash
# API (Node.js)
npm install bullmq ioredis

# AI Service (Python)
pip install pymupdf python-docx python-pptx openpyxl beautifulsoup4 cohere
```

### Phase 2 - New Dependencies

```bash
# No new major dependencies - uses existing LLM + vector infrastructure
```

### Phase 3 - New Dependencies

```bash
# API (Node.js)
npm install @xyflow/react node-cron          # workflow canvas + scheduling

# Frontend
npm install @xyflow/react @tiptap/react       # canvas + rich text editor
```

### Phase 4 - New Dependencies

```bash
# Various based on specific features chosen
npm install @anthropic-ai/sdk                 # Claude API for Model Hub
pip install presidio-analyzer                 # PII detection
```

---

## Quick Start: Phase 1 First Steps

1. **Install Redis** (for BullMQ queue):
   ```bash
   # Docker (easiest)
   docker run -d --name redis -p 6379:6379 redis:7-alpine

   # Or add to docker-compose.dev.yml
   ```

2. **Install dependencies**:
   ```bash
   cd apps/api && npm install bullmq ioredis
   cd apps/ai-service && pip install pymupdf python-docx cohere
   ```

3. **Create indexing queue** (`apps/api/src/services/indexing-queue.ts`):
   - Define queue with BullMQ
   - Create worker with 3 phases: parse → embed → upsert
   - Add job status tracking

4. **Add chunking** (`apps/ai-service/app/services/chunking.py`):
   - Implement recursive text splitter
   - Integrate into vectorstore.py index pipeline

5. **Enable hybrid search** (`apps/ai-service/app/services/vectorstore.py`):
   - Add sparse vectors to collection creation
   - Implement Qdrant prefetch + fusion query

---

## Summary

| Phase | Key Features | Dependencies |
|-------|-------------|-------------|
| **1: Foundation** | Async queue, chunking, hybrid search, re-ranking, collection APIs | Redis, BullMQ, Cohere |
| **2: Intelligence** | Agent engine, enhanced RAG with citations, knowledge base, ACL | Existing + agent engine code |
| **3: Automation** | Workflow builder, React Flow canvas, connectors (Slack, SF) | React Flow, node-cron |
| **4: Enterprise** | Security, multi-tenant, model hub, MCP server, analytics | Various |

Each phase builds on the previous one. Phase 1 is the foundation - everything else depends on solid vector operations, indexing, and search.
