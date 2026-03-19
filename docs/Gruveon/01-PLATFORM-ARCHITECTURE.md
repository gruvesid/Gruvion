# Platform Architecture - Enterprise AI Search & Knowledge Platform

> Core architecture inspired by Glean's Enterprise Graph, hybrid search, and permission-aware retrieval.

---

## 1. Enterprise Graph (Knowledge Graph)

The Enterprise Graph is the central data structure that models relationships between people, content, activities, and permissions across all connected data sources.

### 1.1 Graph Structure

```
+------------------+     authored      +------------------+
|     PERSON       |----------------->|     DOCUMENT     |
| (employee, user) |<-----------------| (file, page,     |
|                  |    mentioned_in   |  email, ticket)  |
+------------------+                   +------------------+
       |    |                                |    |
       |    |  member_of                     |    | relates_to
       |    |                                |    |
       v    v                                v    v
+------------------+                   +------------------+
|     TEAM         |                   |    TOPIC /       |
| (department,     |                   |    ENTITY        |
|  project group)  |                   | (auto-extracted) |
+------------------+                   +------------------+
       |                                      |
       |  has_access_to                       | tagged_with
       v                                      v
+------------------+                   +------------------+
|   DATA SOURCE    |                   |   COLLECTION     |
| (Salesforce,     |                   | (knowledge base, |
|  Slack, GDrive)  |                   |  saved reports)  |
+------------------+                   +------------------+
```

### 1.2 Entity Types

| Entity | Properties | Source |
|--------|-----------|--------|
| **Person** | id, email, name, role, department, manager_id, avatar | Auth system, HR connector |
| **Document** | id, title, content_hash, source_type, source_id, url, created_at, updated_at | Connectors |
| **Chunk** | id, document_id, text, vector_id, position, section_title | Indexing pipeline |
| **Team** | id, name, members[], parent_team_id | Org connector |
| **Topic** | id, name, description, related_entities[] | NLP extraction |
| **DataSource** | id, type, name, config, sync_status, last_sync | Admin config |
| **Activity** | id, person_id, entity_id, action, timestamp | Activity tracking |
| **Permission** | entity_id, principal_id, principal_type, access_level | Permission sync |

### 1.3 Relationship Types

| Relationship | From | To | Properties |
|-------------|------|-----|-----------|
| `authored` | Person | Document | created_at |
| `edited` | Person | Document | edited_at |
| `viewed` | Person | Document | viewed_at, count |
| `mentioned_in` | Person | Document | - |
| `member_of` | Person | Team | role, joined_at |
| `reports_to` | Person | Person | - |
| `relates_to` | Document | Document | similarity_score |
| `tagged_with` | Document | Topic | confidence |
| `sourced_from` | Document | DataSource | - |
| `has_access` | Person/Team | Document | access_level |

### 1.4 Entity Resolution

When the same person appears across multiple data sources:

```
john.doe@company.com (Gmail) ←─→ John Doe (Confluence) ←─→ jdoe (GitHub)
```

**Resolution strategy:**
1. Primary key: email address (most reliable cross-system identifier)
2. Secondary: name fuzzy matching + organization context
3. Manual override: admin can link/unlink identities
4. Store a canonical `person_id` and map all external identifiers to it

---

## 2. Hybrid Search Architecture

### 2.1 Retrieval Pipeline

```
User Query: "What is our refund policy for enterprise customers?"
     |
     v
[Query Understanding]
  - Intent classification (factual, analytical, navigational)
  - Entity extraction ("refund policy", "enterprise customers")
  - Query expansion (synonyms, related terms)
     |
     +-----------------+-----------------+------------------+
     |                 |                 |                  |
     v                 v                 v                  v
[Dense/Vector]    [Sparse/BM25]    [Graph Boost]     [Metadata]
 Embed query →     Tokenize →      Person context →   Filter by:
 ANN search in     inverted index   Team docs boost    - source type
 Qdrant/Pinecone   search           Recent activity    - date range
 top_k=20          top_k=20         boost              - author
     |                 |                 |                  |
     +-----------------+-----------------+------------------+
                       |
                       v
              [Reciprocal Rank Fusion]
              Merge ranked lists using RRF:
              score(d) = Σ 1/(k + rank_i(d))
                       |
                       v
              [Re-ranking (Cross-Encoder)]
              Joint query-document scoring
              using Cohere rerank or custom model
              top_n = 10
                       |
                       v
              [Permission Filtering]
              Check user ACL against each result
              Remove unauthorized documents
                       |
                       v
              [Final Results with Citations]
```

### 2.2 Dense Retrieval (Vector Search)

**Current implementation** (already working):
- Embedding model: `text-embedding-3-small` (1536 dims)
- Vector DB: Qdrant (primary), Pinecone (cloud)
- Per-org collections: `metadata_{slug}_{id}`, `wisdom_{slug}_{id}`

**Enhancement for platform:**
- Single collection with `tenant_id` payload filtering (better for 100+ tenants)
- Payload indexes on `tenant_id`, `source_type`, `created_at`, `permissions`
- Optional dimension reduction to 512 for 3x storage savings

### 2.3 Sparse Retrieval (BM25/Keyword)

Two options:

**Option A: Qdrant Sparse Vectors (Recommended)**
- Qdrant natively supports sparse vectors alongside dense
- Use SPLADE model (`naver/splade-cocondenser-ensembledistil`) to generate sparse representations
- Enables hybrid search via Qdrant's `prefetch` + `fusion: "rrf"` query API

**Option B: Separate Keyword Index**
- Use a lightweight inverted index (e.g., MeiliSearch, Typesense, or even SQLite FTS5)
- Merge results with vector results using RRF in application code

### 2.4 Re-ranking

Add a re-ranking step after initial retrieval for higher quality results:

```python
# Using Cohere Rerank API
POST https://api.cohere.ai/v1/rerank
{
  "model": "rerank-english-v3.0",
  "query": "refund policy enterprise",
  "documents": ["chunk1 text...", "chunk2 text...", ...],
  "top_n": 10
}

# Alternative: Self-hosted cross-encoder
# Model: cross-encoder/ms-marco-MiniLM-L-6-v2
# Runs on CPU, ~50ms per query for 20 candidates
```

### 2.5 Personalization Signals

| Signal | Weight | Source |
|--------|--------|--------|
| User recently viewed document | +0.3 | Activity log |
| Document authored by user's team | +0.2 | Team membership |
| Document in user's frequent sources | +0.15 | Usage analytics |
| Document recency | +0.1 | Document timestamp |
| Document popularity (view count) | +0.1 | Activity aggregation |
| Click-through on previous searches | +0.15 | Search logs |

---

## 3. Indexing Pipeline

### 3.1 Document Ingestion Flow

```
[Data Source] → [Connector] → [Queue] → [Parse] → [Chunk] → [Embed] → [Upsert] → [Searchable]
```

### 3.2 Multi-Format Parsing

| Format | Parser | Library |
|--------|--------|---------|
| PDF | PyMuPDF | `pip install pymupdf` |
| DOCX | python-docx | `pip install python-docx` |
| PPTX | python-pptx | `pip install python-pptx` |
| XLSX | openpyxl | `pip install openpyxl` |
| HTML | BeautifulSoup | `pip install beautifulsoup4` |
| CSV | stdlib csv | Built-in |
| Markdown | stdlib | Built-in |
| Code files | Language-aware | Built-in (split by function/class) |
| Email (.eml) | email stdlib | Built-in |
| Images (OCR) | Tesseract | `pip install pytesseract` |

### 3.3 Chunking Strategies

| Strategy | Best For | Config |
|----------|---------|--------|
| **Recursive** (default) | General documents | chunk_size=1000, overlap=200 chars |
| **By Headers** | Markdown, docs with sections | Split at `# ## ###` headers |
| **Semantic** | High-value content | Embed each sentence, split at similarity drops |
| **Fixed-size** | Uniform data (logs, records) | chunk_size=512, overlap=50 |
| **Code-aware** | Source code | Split by function/class boundaries |

**Hierarchical chunking** (advanced):
- Parent chunk: 2000 chars (for LLM context)
- Child chunk: 500 chars (for precise retrieval)
- Search returns child chunks; RAG context uses parent chunks

### 3.4 Embedding Pipeline

```
[Chunks] → [Batch (100/request)] → [Rate Limit] → [OpenAI API] → [Vectors]
                                         |
                                    [Retry with exponential backoff]
                                    [Fallback to secondary model]
```

**Embedding model recommendations:**

| Use Case | Model | Dimensions | Cost |
|----------|-------|-----------|------|
| Default (general) | text-embedding-3-small | 1536 (or 512 reduced) | $0.02/1M tokens |
| High quality | text-embedding-3-large | 3072 (or 1024 reduced) | $0.13/1M tokens |
| Self-hosted (free) | BAAI/bge-large-en-v1.5 | 1024 | Free |
| Code + text | voyage-3-large | 1024 | $0.18/1M tokens |
| Multi-language | embed-multilingual-v3.0 (Cohere) | 1024 | $0.10/1M tokens |

---

## 4. Permission Model

### 4.1 ACL Structure

Every indexed document carries permission metadata:

```json
{
  "document_id": "doc-123",
  "permissions": {
    "visibility": "restricted",
    "allowed_users": ["user1@company.com", "user2@company.com"],
    "allowed_groups": ["engineering", "sales-team"],
    "allowed_roles": ["admin", "manager"],
    "denied_users": [],
    "owner": "user1@company.com"
  }
}
```

### 4.2 Permission Sync

```
Source System ACL → Permission Mapper → Qdrant Payload Filter
```

- Sync permissions separately from content (permissions change more frequently)
- Expand group memberships at index time for fast query-time filtering
- Store as Qdrant payload field with keyword index for efficient filtering

### 4.3 Query-Time Enforcement

Every search query must include permission filter:

```json
{
  "filter": {
    "should": [
      {"key": "permissions.visibility", "match": {"value": "public"}},
      {"key": "permissions.allowed_users", "match": {"value": "current_user@company.com"}},
      {"key": "permissions.allowed_groups", "match": {"any": ["user_group_1", "user_group_2"]}}
    ]
  }
}
```

---

## 5. Model Hub (Multi-LLM Routing)

### 5.1 Architecture

```
[Application Request]
       |
       v
[Model Router]
  - Analyze task type (search snippet, deep analysis, code, chat)
  - Check cost/latency requirements
  - Check model availability
  - Route to optimal model
       |
       +--→ OpenAI GPT-4o (default, balanced)
       +--→ Claude Sonnet 4.5 (complex reasoning, long context)
       +--→ Claude Haiku 4.5 (fast, simple tasks)
       +--→ Gemini Pro (multi-modal, long docs)
       +--→ Llama 3.x (self-hosted, data-sensitive)
```

### 5.2 Routing Rules

| Task | Recommended Model | Fallback |
|------|------------------|----------|
| Search snippet generation | GPT-4o-mini / Haiku | GPT-4o |
| RAG answer with citations | GPT-4o / Claude Sonnet | Gemini Pro |
| Complex multi-step reasoning | Claude Opus / GPT-4 | Claude Sonnet |
| Code analysis/generation | Claude Sonnet / GPT-4o | Llama 3 Code |
| Simple Q&A / classification | Haiku / GPT-4o-mini | Local model |
| Document summarization | Gemini Pro (long context) | Claude Sonnet |

### 5.3 Implementation

```typescript
interface ModelRoute {
  taskType: 'snippet' | 'rag' | 'reasoning' | 'code' | 'classification' | 'summary';
  models: {
    primary: { provider: string; model: string; maxTokens: number };
    fallback: { provider: string; model: string; maxTokens: number };
  };
  costPerInputToken: number;
  costPerOutputToken: number;
  avgLatencyMs: number;
}
```

---

## 6. Security Architecture

### 6.1 Layers

| Layer | Protection |
|-------|-----------|
| **Network** | TLS 1.3, VPC isolation, API rate limiting |
| **Authentication** | JWT + OAuth2, SSO (SAML/OIDC), MFA |
| **Authorization** | RBAC (admin, user, viewer) + resource-level ACL |
| **Data** | AES-256 at rest, TLS in transit, encrypted credential vault |
| **AI Safety** | Prompt injection detection, output filtering, PII redaction |
| **Audit** | Full query/action logging, retention policies |
| **Agent Guardrails** | Action approval workflows, scope restrictions, topic blockers |

### 6.2 AI Safety Specifics

- **Prompt injection protection**: Sanitize user inputs before passing to LLM
- **Output filtering**: Scan LLM responses for PII (SSN, credit cards, API keys) before returning
- **No permission escalation through AI**: If doc A (accessible) quotes doc B (restricted), do NOT surface B's content
- **DLP integration**: Optional integration with enterprise DLP systems for content classification

### 6.3 Audit Logging

Every operation is logged:

```json
{
  "timestamp": "2026-02-19T10:30:00Z",
  "user_id": "user-123",
  "action": "search",
  "query": "refund policy",
  "results_count": 10,
  "sources_accessed": ["confluence", "gdrive"],
  "model_used": "gpt-4o",
  "tokens_used": { "input": 2500, "output": 500 },
  "duration_ms": 1200
}
```

---

## 7. Database Schema Extensions

### 7.1 New Tables Needed

```sql
-- Data source connectors
CREATE TABLE data_sources (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,                    -- 'salesforce', 'slack', 'gdrive', etc.
  config_json TEXT,                      -- encrypted connection config
  sync_status TEXT DEFAULT 'pending',    -- pending, syncing, completed, failed
  last_sync_at DATETIME,
  documents_indexed INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES orgs(id)
);

-- Indexing jobs queue (BullMQ state tracking)
CREATE TABLE indexing_jobs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  data_source_id TEXT,
  status TEXT DEFAULT 'queued',          -- queued, active, completed, failed
  total_documents INTEGER DEFAULT 0,
  processed_documents INTEGER DEFAULT 0,
  total_chunks INTEGER DEFAULT 0,
  indexed_chunks INTEGER DEFAULT 0,
  error_message TEXT,
  started_at DATETIME,
  completed_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Knowledge base articles
CREATE TABLE knowledge_articles (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  content_format TEXT DEFAULT 'markdown',
  collection_id TEXT,
  author_id TEXT NOT NULL,
  status TEXT DEFAULT 'draft',           -- draft, published, archived
  is_ai_generated BOOLEAN DEFAULT FALSE,
  is_verified BOOLEAN DEFAULT FALSE,
  verified_by TEXT,
  vector_id TEXT,                        -- reference to vector DB point
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- AI Agents
CREATE TABLE agents (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  system_prompt TEXT,
  tools_config JSON,                     -- which tools/data sources this agent can use
  guardrails_config JSON,                -- topic restrictions, action approvals
  model_config JSON,                     -- preferred model, temperature, etc.
  is_public BOOLEAN DEFAULT FALSE,       -- exposed via API?
  api_key TEXT,                          -- for external access
  created_by TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Workflows (n8n-style)
CREATE TABLE workflows (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  nodes_json JSON,                       -- workflow node graph definition
  connections_json JSON,                 -- edge connections between nodes
  trigger_config JSON,                   -- what triggers this workflow
  is_active BOOLEAN DEFAULT FALSE,
  last_run_at DATETIME,
  run_count INTEGER DEFAULT 0,
  created_by TEXT NOT NULL,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- Workflow execution runs
CREATE TABLE workflow_runs (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  status TEXT DEFAULT 'running',         -- running, completed, failed, cancelled
  trigger_data JSON,
  execution_log JSON,                    -- step-by-step execution log
  error_message TEXT,
  started_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME,
  FOREIGN KEY (workflow_id) REFERENCES workflows(id)
);

-- Document permissions
CREATE TABLE document_permissions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL,             -- external document ID in vector DB
  org_id TEXT NOT NULL,
  visibility TEXT DEFAULT 'restricted',  -- public, restricted, private
  allowed_users JSON,                    -- ["user1@co.com", "user2@co.com"]
  allowed_groups JSON,                   -- ["engineering", "sales"]
  owner_id TEXT,
  synced_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

---

## Next: [02-VECTOR-OPERATIONS-API.md](02-VECTOR-OPERATIONS-API.md) - Complete vector API design
