# Orbit Vector Operations API

> Vector database operations for semantic search and embeddings.

## Overview

Orbit is Gruveon's vector operations layer that provides:

- **Collections** - Manage vector collections
- **Indexing** - Add documents to vector store
- **Search** - Semantic similarity search
- **Scroll** - Paginated collection browsing
- **Federated Search** - Search across multiple collections

## Base URL

```
http://localhost:4000/api
```

## AI Service (Python)

The Orbit API runs on the AI service (port 4000).

---

## Collections

### Create Collection

```http
POST /api/collections/create
```

**Request Body:**
```json
{
  "name": "engineering-docs",
  "dimension": 1536,
  "distance_metric": "cosine"
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `name` | string | required | Collection identifier |
| `dimension` | number | 1536 | Vector dimension |
| `distance_metric` | string | `cosine` | `cosine`, `euclidean`, `dot` |

**Response:**
```json
{
  "success": true,
  "collection": {
    "name": "engineering-docs",
    "dimension": 1536,
    "count": 0
  }
}
```

### List Collections

```http
GET /api/collections
```

**Response:**
```json
{
  "collections": [
    {
      "name": "engineering-docs",
      "count": 1250,
      "dimension": 1536
    },
    {
      "name": "hr-policies",
      "count": 340,
      "dimension": 1536
    }
  ]
}
```

### Delete Collection

```http
DELETE /api/collections/{name}
```

---

## Indexing

### Index Document

```http
POST /api/index
```

**Request Body:**
```json
{
  "collection": "engineering-docs",
  "documents": [
    {
      "id": "doc-123",
      "content": "This is the document text content...",
      "metadata": {
        "title": "Deployment Guide",
        "source": "confluence",
        "url": "https://wiki.example.com/deploy"
      }
    }
  ],
  "chunking_strategy": "auto"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `collection` | string | Target collection |
| `documents` | array | Documents to index |
| `chunking_strategy` | string | `auto`, `recursive`, `by_headers`, `semantic`, `code_aware`, `hierarchical` |

**Response:**
```json
{
  "success": true,
  "indexed": 1,
  "chunks_created": 5,
  "duration_ms": 1250
}
```

### Batch Index

```http
POST /api/index/batch
```

For indexing large document sets with progress tracking.

**Request Body:**
```json
{
  "collection": "engineering-docs",
  "source_type": "confluence",
  "source_id": "space-123",
  "documents": [...],
  "webhook_url": "https://your-app.com/indexing-complete"
}
```

---

## Search

### Semantic Search

```http
POST /api/search
```

**Request Body:**
```json
{
  "collection": "engineering-docs",
  "query": "How do I deploy to production?",
  "limit": 10,
  "filters": {
    "source": "confluence"
  },
  "rerank": true
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `collection` | string | required | Collection to search |
| `query` | string | required | Search query |
| `limit` | number | 10 | Max results |
| `filters` | object | {} | Metadata filters |
| `rerank` | boolean | false | Apply reranking model |
| `hybrid` | boolean | false | Combine with keyword search |

**Response:**
```json
{
  "results": [
    {
      "id": "doc-123",
      "score": 0.92,
      "content": "To deploy to production, first...",
      "metadata": {
        "title": "Deployment Guide",
        "source": "confluence",
        "url": "https://wiki.example.com/deploy"
      },
      "chunk_index": 2
    }
  ],
  "query_embedding_time_ms": 45,
  "search_time_ms": 12,
  "total_results": 1
}
```

---

## Scroll API

### Paginated Browse

```http
POST /api/collections/scroll
```

Browse collection contents with pagination (no query required).

**Request Body:**
```json
{
  "collection": "engineering-docs",
  "limit": 100,
  "offset": 0,
  "filters": {
    "source": "confluence"
  },
  "include_vectors": false
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `collection` | string | required | Collection to browse |
| `limit` | number | 100 | Results per page (max 1000) |
| `offset` | number | 0 | Starting position |
| `filters` | object | {} | Metadata filters |
| `include_vectors` | boolean | false | Include raw vectors |

**Response:**
```json
{
  "points": [
    {
      "id": "doc-123-chunk-0",
      "payload": {
        "content": "Document content...",
        "title": "Deployment Guide",
        "source": "confluence"
      }
    }
  ],
  "total": 1250,
  "has_more": true,
  "next_offset": 100
}
```

---

## Federated Search

### Search Multiple Collections

```http
POST /api/search/federated
```

Search across multiple collections and merge results using Reciprocal Rank Fusion (RRF).

**Request Body:**
```json
{
  "collections": ["engineering-docs", "hr-policies", "product-specs"],
  "query": "vacation policy",
  "limit": 20,
  "filters": {},
  "rerank": true,
  "rrf_k": 60
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `collections` | array | required | Collections to search |
| `query` | string | required | Search query |
| `limit` | number | 10 | Total results after merging |
| `filters` | object | {} | Global filters |
| `rerank` | boolean | false | Apply reranking to merged results |
| `rrf_k` | number | 60 | RRF constant (higher = more weight to lower ranks) |

**Response:**
```json
{
  "results": [
    {
      "id": "hr-doc-45",
      "score": 0.95,
      "rrf_score": 0.0164,
      "collection": "hr-policies",
      "content": "Vacation policy details...",
      "metadata": {
        "title": "Time Off Policy",
        "source": "notion"
      }
    },
    {
      "id": "eng-doc-123",
      "score": 0.78,
      "rrf_score": 0.0123,
      "collection": "engineering-docs",
      "content": "Engineering team vacation...",
      "metadata": {
        "title": "Team Calendar"
      }
    }
  ],
  "collection_stats": {
    "hr-policies": { "searched": true, "results": 8 },
    "engineering-docs": { "searched": true, "results": 5 },
    "product-specs": { "searched": true, "results": 2 }
  },
  "total_results": 15,
  "search_time_ms": 156
}
```

### RRF Algorithm

Reciprocal Rank Fusion combines rankings from multiple collections:

```
RRF_score(doc) = Σ 1 / (k + rank(doc, collection))
```

Where `k=60` by default. Documents appearing in multiple collections get higher scores.

---

## Chunking Strategies

### Available Strategies

| Strategy | Best For | Description |
|----------|----------|-------------|
| `auto` | General | Auto-selects based on content |
| `recursive` | Long docs | Recursive text splitting |
| `by_headers` | Markdown | Split on headers |
| `fixed_size` | Uniform | Fixed character chunks |
| `semantic` | Quality | Sentence-boundary aware |
| `code_aware` | Code | Respects code blocks |
| `hierarchical` | Complex | Parent-child relationships |

### Configure Chunking

```http
POST /api/index
```

```json
{
  "collection": "codebase",
  "documents": [...],
  "chunking_strategy": "code_aware",
  "chunking_config": {
    "chunk_size": 1500,
    "chunk_overlap": 200,
    "language": "typescript"
  }
}
```

---

## Export/Import

### Export Collection

```http
POST /api/collections/export
```

**Request Body:**
```json
{
  "collection": "engineering-docs",
  "format": "jsonl",
  "include_vectors": true
}
```

### Import Collection

```http
POST /api/collections/import
```

**Request Body:** Multipart form with JSONL file

---

## Examples

### Index a Confluence Page

```bash
curl -X POST http://localhost:4000/api/index \
  -H "Content-Type: application/json" \
  -d '{
    "collection": "engineering-docs",
    "documents": [{
      "id": "confluence-page-123",
      "content": "Page content here...",
      "metadata": {
        "title": "Deployment Guide",
        "source": "confluence",
        "space": "ENG",
        "url": "https://wiki.example.com/page/123"
      }
    }],
    "chunking_strategy": "by_headers"
  }'
```

### Federated Search Across All Docs

```bash
curl -X POST http://localhost:4000/api/search/federated \
  -H "Content-Type: application/json" \
  -d '{
    "collections": ["engineering-docs", "hr-policies", "product-specs"],
    "query": "onboarding process",
    "limit": 20,
    "rerank": true
  }'
```

### Browse Collection Contents

```bash
curl -X POST http://localhost:4000/api/collections/scroll \
  -H "Content-Type: application/json" \
  -d '{
    "collection": "engineering-docs",
    "limit": 50,
    "filters": {"source": "notion"}
  }'
```
