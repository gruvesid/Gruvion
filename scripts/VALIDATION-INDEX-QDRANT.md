# Index-to-Qdrant validation

## What we validate

1. **Qdrant** – Reachable at `QDRANT_URL` (default `http://localhost:6333`) and list collections.
2. **AI service** – Health and `qdrant_reachable`; `GET /qdrant-collections` returns `collections` and `qdrant_url`.
3. **Index endpoint** – `POST /index` with minimal payload returns `success`, `qdrant_url`, and `collections_after` when successful.

## Run validation

From repo root:

```bash
node scripts/validate-index-qdrant.js
```

Requires:

- **Qdrant** on port 6333 (e.g. `docker compose -f docker/docker-compose.dev.yml up -d qdrant`).
- **AI service** from this repo on port 8000: `cd apps/ai-service && uvicorn app.main:app --reload --port 8000`.

If the process on 8000 is a different app (e.g. one that uses ChromaDB), you will see 404 on `/qdrant-collections` and `success: false` with a ChromaDB message. Restart the AI service from `apps/ai-service` so it uses the Qdrant vectorstore.

## Code-only checks (no server)

Naming and response shape:

```bash
cd apps/ai-service && python tests/test_vectorstore_naming.py
```

This checks:

- `_metadata_and_wisdom_names(org_id, "Gruve POC Org")` → `metadata_gruve_poc_org_fffddd33`, `wisdom_gruve_poc_org_fffddd33`.
- `IndexResponse` includes `qdrant_url` and `collections_after`.

## Pass criteria

- **Full validation (script):** All four checks pass (Qdrant, health, qdrant-collections, index response).
- **Code validation:** `test_vectorstore_naming.py` exits 0.
