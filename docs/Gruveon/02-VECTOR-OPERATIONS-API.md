# Vector Operations & API Design

> Complete API specification for all vector database operations: collection management, document ingestion, search, and RAG.

---

## 1. Collection Management

### 1.1 Create Collection

**Endpoint:** `PUT /api/v1/collections`

```typescript
// Request
interface CreateCollectionRequest {
  name: string;                          // e.g., "enterprise_docs"
  vectorSize: number;                    // 1536 (default), 512, 1024, 3072
  distance: 'cosine' | 'euclid' | 'dot'; // cosine (default)
  onDiskPayload?: boolean;               // true for large metadata (saves RAM)
  quantization?: 'int8' | null;          // int8 = 4x memory reduction
  sparseVectors?: boolean;               // enable hybrid search
  payloadIndexes?: {                     // auto-create indexes for fast filtering
    field: string;
    type: 'keyword' | 'integer' | 'float' | 'datetime' | 'text';
  }[];
}

// Response
interface CreateCollectionResponse {
  success: boolean;
  collection: {
    name: string;
    vectorSize: number;
    distance: string;
    pointsCount: number;
    status: 'green' | 'yellow' | 'red';
  };
}
```

**Qdrant full creation body (internal):**

```json
{
  "vectors": {
    "size": 1536,
    "distance": "Cosine",
    "on_disk": true,
    "hnsw_config": {
      "m": 16,
      "ef_construct": 100,
      "full_scan_threshold": 10000
    },
    "quantization_config": {
      "scalar": {
        "type": "int8",
        "quantile": 0.99,
        "always_ram": true
      }
    }
  },
  "sparse_vectors": {
    "text-sparse": {
      "modifier": "idf"
    }
  },
  "optimizers_config": {
    "indexing_threshold": 20000,
    "memmap_threshold": 50000
  },
  "on_disk_payload": true
}
```

**Pinecone equivalent:**

```python
pc.create_index(
    name="enterprise-docs",
    dimension=1536,
    metric="cosine",
    spec=ServerlessSpec(cloud="aws", region="us-east-1"),
)
```

### 1.2 List Collections

**Endpoint:** `GET /api/v1/collections`

```typescript
// Response
interface ListCollectionsResponse {
  collections: {
    name: string;
    vectorSize: number;
    pointsCount: number;
    status: 'green' | 'yellow' | 'red';
    diskSizeBytes: number;
    ramSizeBytes: number;
    createdAt?: string;
  }[];
}
```

### 1.3 Get Collection Info

**Endpoint:** `GET /api/v1/collections/:name`

Returns detailed collection stats including point count, vector config, optimizer status.

### 1.4 Delete Collection

**Endpoint:** `DELETE /api/v1/collections/:name`

Requires confirmation header: `X-Confirm-Delete: true`

### 1.5 Multi-Tenant Strategy

**Recommended: Payload-based partitioning** (single collection, filter by `tenant_id`)

| Approach | Pros | Cons | Best For |
|----------|------|------|----------|
| **Payload partition** | Efficient, unlimited tenants, shared HNSW | Requires filter on every query | 100+ tenants |
| **Collection-per-tenant** (current) | Physical isolation, easy deletion | Resource overhead per collection | < 50 tenants |
| **Pinecone namespaces** | Built-in tenant isolation | One index per project | Pinecone users |

**Required payload indexes for multi-tenant:**

```
PUT /collections/{name}/index
Fields: tenant_id (keyword), source_type (keyword), created_at (datetime), permissions (keyword)
```

---

## 2. Document Ingestion Pipeline

### 2.1 Enqueue Indexing Job

**Endpoint:** `POST /api/v1/ingest`

```typescript
// Request
interface IngestRequest {
  tenantId: string;
  dataSourceId: string;
  dataSourceType: string;                // 'email' | 'slack' | 'gdrive' | 'salesforce' | 'custom'
  documents: {
    externalId: string;                  // Unique ID from source system
    title: string;
    content: string;                     // Raw text or base64 for binary
    contentType?: string;                // 'text/plain' | 'application/pdf' | etc.
    url?: string;
    author?: string;
    authorEmail?: string;
    createdAt?: string;                  // ISO datetime
    updatedAt?: string;
    permissions?: {
      visibility: 'public' | 'restricted' | 'private';
      allowedUsers?: string[];
      allowedGroups?: string[];
    };
    metadata?: Record<string, unknown>;
  }[];
  options?: {
    chunkStrategy?: 'recursive' | 'fixed' | 'semantic' | 'headers';
    chunkSize?: number;                  // chars, default 1000
    chunkOverlap?: number;               // chars, default 200
    embeddingModel?: string;
    vectorSize?: number;
  };
}

// Response (202 Accepted)
interface IngestResponse {
  jobId: string;
  status: 'queued';
  estimatedDocuments: number;
  estimatedChunks: number;
}
```

### 2.2 Check Job Status

**Endpoint:** `GET /api/v1/ingest/status/:jobId`

```typescript
interface JobStatusResponse {
  jobId: string;
  status: 'queued' | 'active' | 'completed' | 'failed' | 'delayed';
  progress: {
    phase: 'parsing' | 'chunking' | 'embedding' | 'upserting' | 'completed';
    processed: number;
    total: number;
    chunksGenerated?: number;
  };
  result?: {
    documentsProcessed: number;
    chunksIndexed: number;
    collection: string;
    durationMs: number;
  };
  failedReason?: string;
  createdAt: string;
  completedAt?: string;
}
```

### 2.3 List Indexing Jobs

**Endpoint:** `GET /api/v1/ingest/jobs`

Returns jobs grouped by status: waiting, active, completed, failed.

### 2.4 Cancel Job

**Endpoint:** `DELETE /api/v1/ingest/jobs/:jobId`

### 2.5 Queue Architecture (BullMQ)

```
[POST /ingest] → [Redis Queue] → [Worker Pool (3 concurrent)]
                                        |
                                  [Phase 1: Parse]
                                        |
                                  [Phase 2: Chunk]
                                        |
                                  [Phase 3: Embed (batch 100)]
                                        |
                                  [Phase 4: Upsert (batch 50)]
                                        |
                                  [Completed → callback]
```

**Job options:**
- Max retries: 3 with exponential backoff (5s, 10s, 20s)
- Keep completed jobs: 24 hours or 1000 jobs
- Keep failed jobs: 7 days
- Priority: emails (1) > docs (3) > bulk imports (5)
- Rate limit: 10 jobs per minute

### 2.6 Chunking Implementation

**Recursive text splitting (default):**

```
Input: 5000-char document

Step 1: Split by "\n\n" (paragraphs)
  → [para1: 800, para2: 1200, para3: 3000]

Step 2: para3 too large → split by "\n" (lines)
  → [para1: 800, para2: 1200, lines: 500, 600, 900, 1000]

Step 3: All under chunk_size=1000 ✓

Step 4: Add 200-char overlap between consecutive chunks

Result: 5 chunks with context continuity
```

**Chunk metadata (stored with each vector):**

```json
{
  "tenant_id": "org_abc123",
  "data_source_id": "salesforce-prod",
  "data_source_type": "salesforce",
  "source_id": "doc-external-123",
  "title": "Account: Acme Corp",
  "author": "John Doe",
  "author_email": "john@company.com",
  "source_url": "https://company.salesforce.com/...",
  "created_at": "2026-01-15T10:30:00Z",
  "content_type": "text",
  "chunk_index": 2,
  "total_chunks": 5,
  "section_title": "Revenue Details",
  "text": "The actual chunk text content goes here...",
  "permissions": ["team:sales", "role:manager"]
}
```

---

## 3. Upsert Points

### 3.1 Direct Upsert

**Endpoint:** `PUT /api/v1/collections/:name/points`

```typescript
interface UpsertRequest {
  points: {
    id: string;                          // UUID (deterministic from content hash)
    vector: number[];                    // Dense embedding
    sparseVector?: {                     // For hybrid search
      indices: number[];
      values: number[];
    };
    payload: Record<string, unknown>;
  }[];
  wait?: boolean;                        // Wait for indexing (default: true)
}

interface UpsertResponse {
  success: boolean;
  upsertedCount: number;
  operationId: string;
}
```

### 3.2 Batch Sizes

| Operation | Batch Size | Reason |
|-----------|-----------|--------|
| Qdrant upsert | 50 points/request | 32MB body limit on Qdrant Cloud |
| Pinecone upsert | 100 vectors/request | API limit |
| OpenAI embed | 2048 inputs/request | API limit |
| OpenAI embed (practical) | 100 inputs/request | Stay under token limits |

### 3.3 Deterministic Point IDs

```typescript
// From qdrant-index.ts - already in codebase
function pointIdFromString(logicalId: string): string {
  const h = createHash('sha256').update(logicalId).digest();
  const hex = h.toString('hex').slice(0, 32);
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20,32)}`;
}

// Usage: pointIdFromString(`${tenantId}_${sourceId}_chunk_${chunkIndex}`)
```

---

## 4. Search API

### 4.1 Unified Search

**Endpoint:** `POST /api/v1/search`

```typescript
interface SearchRequest {
  query: string;                         // Natural language query
  tenantId: string;
  filters?: {
    sourceTypes?: string[];              // ['email', 'slack', 'gdrive']
    dateRange?: {
      from?: string;                     // ISO datetime
      to?: string;
    };
    authors?: string[];
    tags?: string[];
    custom?: Record<string, unknown>;    // Arbitrary metadata filters
  };
  topK?: number;                         // Default 10, max 100
  offset?: number;                       // For pagination
  scoreThreshold?: number;               // Min similarity (0-1)
  rerank?: boolean;                      // Apply re-ranking (default: true)
  hybrid?: boolean;                      // Use hybrid search (default: false)
  includeMetadata?: boolean;             // Return full metadata (default: true)
  includeVectors?: boolean;              // Return vectors (default: false)
  collections?: string[];               // Specific collections (null = all)
}

interface SearchResponse {
  results: {
    id: string;
    score: number;
    rerankScore?: number;
    title: string;
    content: string;                     // Chunk text
    sourceUrl?: string;
    sourceType: string;
    author?: string;
    createdAt?: string;
    metadata: Record<string, unknown>;
    highlights?: string[];               // Keyword-highlighted snippets
    collection: string;
  }[];
  totalFound: number;
  searchTimeMs: number;
}
```

### 4.2 Hybrid Search (Vector + BM25)

**Qdrant Query API (Qdrant 1.7+):**

```json
POST /collections/{name}/points/query
{
  "prefetch": [
    {
      "query": [0.01, -0.02, ...],
      "using": "dense",
      "limit": 20
    },
    {
      "query": {
        "indices": [103, 2094, 9832],
        "values": [1.2, 0.8, 0.5]
      },
      "using": "text-sparse",
      "limit": 20
    }
  ],
  "query": {
    "fusion": "rrf"
  },
  "limit": 10,
  "filter": {
    "must": [
      {"key": "tenant_id", "match": {"value": "org_abc"}}
    ]
  }
}
```

### 4.3 Federated Search (Multi-Collection)

**Endpoint:** `POST /api/v1/search/federated`

Searches across multiple collections in parallel and merges results with RRF:

```typescript
interface FederatedSearchRequest extends SearchRequest {
  collections: string[];                 // ["emails", "documents", "slack"]
}

// Implementation: search all collections in parallel → merge with RRF → rerank
```

### 4.4 Scroll (Paginated Browse)

**Endpoint:** `POST /api/v1/collections/:name/points/scroll`

```typescript
interface ScrollRequest {
  filter?: Record<string, unknown>;      // Qdrant filter syntax
  limit: number;                         // Points per page (max 100)
  offset?: string;                       // Scroll cursor from previous response
  withPayload?: boolean;
  withVector?: boolean;
}
```

### 4.5 Delete Points

**Endpoint:** `DELETE /api/v1/collections/:name/points`

```typescript
interface DeletePointsRequest {
  // Option A: By IDs
  ids?: string[];
  // Option B: By filter (delete all matching)
  filter?: Record<string, unknown>;
}
```

---

## 5. RAG (Retrieval-Augmented Generation)

### 5.1 Chat API

**Endpoint:** `POST /api/v1/chat`

```typescript
interface ChatRequest {
  query: string;
  tenantId: string;
  agentId?: string;                      // Use specific agent config
  history?: { role: 'user' | 'assistant'; content: string }[];
  retrievalOptions?: {
    topK?: number;
    rerank?: boolean;
    hybrid?: boolean;
    collections?: string[];
    filters?: Record<string, unknown>;
  };
  modelOptions?: {
    provider?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
  };
}

interface ChatResponse {
  answer: string;
  citations: {
    sourceIndex: number;
    sourceTitle: string;
    sourceUrl: string;
    sourceType: string;
    excerpt: string;
  }[];
  sources: {
    index: number;
    title: string;
    url: string;
    type: string;
    score: number;
  }[];
  followUpQuestions?: string[];
  usage: {
    inputTokens: number;
    outputTokens: number;
    model: string;
    durationMs: number;
  };
}
```

### 5.2 Streaming Chat API

**Endpoint:** `POST /api/v1/chat/stream`

Returns Server-Sent Events (SSE):

```
data: {"type": "sources", "sources": [...]}
data: {"type": "chunk", "content": "Based on "}
data: {"type": "chunk", "content": "the refund policy "}
data: {"type": "chunk", "content": "[Source 1], "}
...
data: {"type": "citations", "citations": [...]}
data: {"type": "follow_ups", "questions": ["...", "..."]}
data: {"type": "done"}
```

### 5.3 Context Assembly

```
Search Results (top 10) → Deduplicate → Merge Adjacent Chunks → Format with Source Attribution → Truncate to Token Limit

Each source formatted as:
[Source 1] email: Q4 Revenue Report
URL: https://...
Relevance: 0.92

The quarterly revenue for enterprise customers showed a 15% increase...
```

### 5.4 RAG System Prompt

```
You are an enterprise AI assistant. Answer using ONLY the provided context.

Rules:
1. Base answers ONLY on provided sources. Say "I don't know" if context lacks the answer.
2. ALWAYS cite sources using [Source N] notation.
3. Synthesize multiple sources when relevant.
4. Be concise. Use markdown for formatting.
5. Never fabricate information beyond the context.

Context Sources:
{assembled_context}
```

### 5.5 Citation Extraction

After LLM generates answer, extract `[Source N]` references and map to actual source metadata:

```python
import re
pattern = r'\[Source\s+(\d+)\]'
matches = re.findall(pattern, answer)
citations = [sources[int(m)-1] for m in matches if int(m)-1 < len(sources)]
```

---

## 6. Embedding API

### 6.1 Get Embeddings

**Endpoint:** `POST /api/v1/embed`

```typescript
interface EmbedRequest {
  texts: string[];                       // Max 100 per request
  model?: string;                        // Default: text-embedding-3-small
  dimensions?: number;                   // Optional dim reduction (512, 1024)
}

interface EmbedResponse {
  embeddings: number[][];
  model: string;
  dimensions: number;
  usage: { totalTokens: number };
}
```

---

## 7. Rate Limits & Quotas

| Operation | Limit | Per |
|-----------|-------|-----|
| Search | 100 requests | per second |
| Chat | 30 requests | per minute per user |
| Ingest (enqueue) | 10 jobs | per minute |
| Embed | 3000 requests | per minute (OpenAI tier 3) |
| Upsert | No hard limit | 50 points/batch recommended |
| Collection create | 10 | per hour |

---

## 8. Existing Codebase Mapping

| API Endpoint | Existing Code | Status |
|-------------|--------------|--------|
| PUT /collections | `qdrant-index.ts:16-39` | Needs enhancement (add sparse, quantization) |
| PUT /points | `qdrant-index.ts:51-78` | Working (batch=50) |
| DELETE /collections | `qdrant-index.ts:80-93` | Working |
| POST /embed | `vectorstore.py:54-71` | Working |
| POST /index (metadata) | `routes.py` + `vectorstore.py:300-400` | Working |
| POST /index (wisdom) | `routes.py` + `vectorstore.py:400-500` | Working |
| POST /search | `vectorstore.py:430-500` | Needs hybrid + rerank |
| POST /chat | `rag.py:100-160` | Working (needs citations) |
| POST /chat/stream | `rag.py:160-238` | Working (needs citations) |
| POST /ingest (queue) | **NEW** | Not built yet |
| GET /ingest/status | **NEW** | Not built yet |
| POST /search/federated | **NEW** | Not built yet |

---

## Next: [03-AGENT-WORKFLOW-ENGINE.md](03-AGENT-WORKFLOW-ENGINE.md) - Agent builder and workflow automation
