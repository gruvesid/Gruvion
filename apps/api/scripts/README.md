# API scripts

## index-to-vector.ts

Reads **metadata** and **synced data** from the SQLite database and pushes them to the vector store (Qdrant) for indexing.

**Prerequisites:**

- API database has at least one org with **Extract Metadata** completed.
- User has a **Connect Vector** config (Qdrant/Pinecone) set as default or first.
- **AI service** running (e.g. `pnpm dev:ai` from repo root).

**Direct Qdrant path (avoids 500):** When your **Connect Vector** is Qdrant with a **URL** set, both the UI "Index to Qdrant" and this script use **direct HTTP** to Qdrant (no Python qdrant_client), so you avoid the "sparse_vectors - Extra inputs are not permitted" error. Ensure Connect Vector has provider `qdrant` and URL filled (e.g. your Qdrant Cloud URL).

**If you still see "sparse_vectors - Extra inputs are not permitted" (500):**

1. **Validate raw HTTP** (from repo root; uses `QDRANT_URL` and `QDRANT_API_KEY` from `.env`):
   ```bash
   python -m apps.ai-service.scripts.test_qdrant_http
   ```
   If this prints **OK**, the request format is correct. Then ensure your **Connect Vector** in the app has the same URL and provider **qdrant** so the script/UI use the direct path.
2. If you use the AI service path (Pinecone or no Qdrant URL): restart the AI service and run the script again.

**Run from repo root:**

```bash
# Dry run (list orgs and what would be indexed; no AI calls)
pnpm --filter api script:index-to-vector:dry

# Index first org
pnpm --filter api script:index-to-vector

# Index a specific org
pnpm --filter api script:index-to-vector -- --orgId=<salesforce_orgs.id>

# Index all orgs that have metadata
pnpm --filter api script:index-to-vector -- --all
```

**Run from apps/api:**

```bash
cd apps/api
pnpm script:index-to-vector:dry
pnpm script:index-to-vector
pnpm script:index-to-vector -- --orgId=<uuid> --dry-run
```

**Options:**

| Option        | Description                                      |
|---------------|--------------------------------------------------|
| `--orgId=<uuid>` | Index only this org (salesforce_orgs.id).     |
| `--userId=<uuid>` | Use this user's vector config (default: org's user). |
| `--all`       | Index all orgs that have metadata.               |
| `--dry-run`   | Only list orgs and counts; do not call AI service. |

**Test:** Run with `--dry-run` first to confirm DB connection and org list, then run without it to push to vector.
