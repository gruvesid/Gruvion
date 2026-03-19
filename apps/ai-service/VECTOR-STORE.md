# Vector store: Qdrant vs FAISS

The AI service supports two backends for metadata and Wisdom AI indexing and search.

## Qdrant (default)

- **Use for:** Production, multi-node, or when you want the Qdrant dashboard and REST API.
- **Requires:** Qdrant server (e.g. Docker: `docker compose -f docker/docker-compose.dev.yml up -d qdrant`).
- **Config:** `VECTOR_STORE_BACKEND=qdrant` (default). Set `QDRANT_URL` (e.g. `http://localhost:6333`).
- **Pros:** Scalable, persistent, dashboard at `http://localhost:6333/dashboard`, filtering, cloud option.
- **Cons:** Separate service to run.

## FAISS

- **Use for:** Local dev without Docker, or single-process deployments.
- **Requires:** No server. Uses local files under `faiss_indexes/` (or `FAISS_INDEX_PATH`).
- **Config:** `VECTOR_STORE_BACKEND=faiss`. Optional: `FAISS_INDEX_PATH=/path/to/dir`.
- **Pros:** No Qdrant needed, simple, same app API (index, search, list collections).
- **Cons:** Single process, file-based only; no dashboard. Best for small/medium index sizes.

## Switch backend

In `.env` (repo root):

```bash
# Use Qdrant (default)
VECTOR_STORE_BACKEND=qdrant
QDRANT_URL=http://localhost:6333

# Or use FAISS (no server)
VECTOR_STORE_BACKEND=faiss
# FAISS_INDEX_PATH=   optional; default is apps/ai-service/faiss_indexes
```

Restart the AI service after changing. Index and search behave the same; only the storage backend changes.
