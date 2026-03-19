# Vector Database (Qdrant) and Orbit

The **vector database** powers Agent Chat (RAG over Salesforce metadata) and Wisdom AI (natural-language search over synced schema). It is a first-class dependency for full app functionality.

## Run the full stack (enterprise / dev)

1. **Start infrastructure (Postgres, Redis, Qdrant)**  
   From repo root:  
   `pnpm docker:dev`  
   This starts all services in `docker/docker-compose.dev.yml`, including **Qdrant** on port 6333.

2. **Start the app**  
   - API: `pnpm dev:api` (or `pnpm dev` for all)  
   - AI service: `cd apps/ai-service && uvicorn app.main:app --reload --port 8000`  
   - Web: `pnpm dev:web`

3. **Check vector DB status**  
   In the app: **Settings → Vector Database**. You’ll see backend (Qdrant/FAISS), reachable status, collection count, and a link to the Qdrant dashboard.

4. **Populate vectors**  
   On each org: run **Extract Metadata**, then **Sync Database**, then **Index to Qdrant**. After that, Agent Chat and Wisdom AI use the vector store.

---

## When are collections created?

Qdrant is used by the **AI service (Python)**, not by the Node API or web app directly. Collections appear in Qdrant **only after** the AI service has indexed data.

## What Creates Qdrant Collections?

| Action in Orbit | Collection name in Qdrant | Purpose |
|-----------------|---------------------------|---------|
| **Extract Metadata** (on an org) | `org_<org-uuid>` | Chat RAG: search over Salesforce metadata (objects, Apex, flows, etc.) |
| **Sync Database** (on an org) | `wisdom_<org-uuid>` | Wisdom AI: natural-language search over synced object schema (e.g. "contacts by account") |
| (Document upload / knowledge base) | `global_knowledge_base` | Global docs for Chat |

If you have not run **Extract Metadata** or **Sync Database** after the AI service and Qdrant were set up, Qdrant will have **no collections**.

## Checklist: So That Data Appears in Qdrant

1. **Qdrant is running**  
   - e.g. `http://localhost:6333` (and dashboard at `http://localhost:6333/dashboard`).

2. **AI service (Python) is running**  
   - From repo root: `cd apps/ai-service`, then e.g. `pip install -r requirements.txt` and `uvicorn app.main:app --reload --port 8000`.  
   - It must be able to reach Qdrant and OpenAI (see below).

3. **Environment variables for the AI service**  
   - `QDRANT_URL=http://localhost:6333`  
   - `OPENAI_API_KEY=<your-key>` (required for embeddings; without it, indexing can fail or be skipped.)

4. **Orbit (Node API + Web) is running**  
   - So you can trigger Extract Metadata and Sync Database from the UI.

5. **Trigger indexing from the app**  
   - **Extract Metadata** and **Sync Database** (as above), **or**  
   - If you already ran both but Qdrant is still empty (e.g. AI service was down), click **Index to Qdrant** on the org page. It deletes existing org vectors and re-indexes from the current metadata and synced data (full replace).  
   - Use **Qdrant status** on the org page to confirm the AI service is reachable and to see the exact collection names for this org.

After doing the above, refresh the Qdrant dashboard: you should see `org_*` and/or `wisdom_*` collections and their vectors/datasets.

## Quick Test

- **Qdrant:**  
  `curl http://localhost:6333/collections`  
  - Before any indexing: `"collections":[]`.  
  - After step 5: list of collection names.

- **AI service:**  
  `curl http://localhost:8000/health`  
  - Should return healthy if the service is running.

If the AI service is not running or cannot reach Qdrant/OpenAI, the app will not create any vector collections or datasets in Qdrant.

---

## Validation: Time, Where to Look, Collection Names, How to Query

### If "Index to Qdrant" doesn’t work

1. **Check status first**  
   On the org page, click **"Qdrant status"**. It tells you:
   - Whether the AI service is reachable (port 8000).
   - The **exact collection names** for this org (see below).
   - A link to the Qdrant dashboard and how to query.

2. **Ensure services are running**
   - **Qdrant:** `http://localhost:6333` (dashboard: `http://localhost:6333/dashboard`).
   - **AI service:** `cd apps/ai-service && uvicorn app.main:app --reload --port 8000`, with `QDRANT_URL` and `OPENAI_API_KEY` set.

3. **Run in order**  
   Extract Metadata → Sync Database → **Index to Qdrant**. The button deletes existing org vectors and re-indexes (full replace).

### How long indexing takes

- Typically **10–60 seconds** depending on metadata size (objects, Apex classes, flows, etc.) and number of Wisdom objects.
- The UI shows the duration in the success message (e.g. "Done (12.3s)").
- If it returns in &lt;1s with `metadataIndexed: false` and `wisdomIndexed: 0`, either there was no data to index or the AI service failed (check `metadataError` / `wisdomError` in the response or in the alert).

### Where to see collections in Qdrant

1. Open **http://localhost:6333/dashboard**.
2. In the left sidebar, click **Collections**.
3. You should see collections whose names match the **expected collection names** for your org (see below).

### Collection names

Names are derived from the **org ID** (UUID) and are the same in the app and in Qdrant:

| Source        | Collection name in Qdrant   |
|---------------|-----------------------------|
| Metadata      | `org_<safe-org-id>`         |
| Wisdom (sync) | `wisdom_<safe-org-id>`      |

`<safe-org-id>` is the org ID with `-` and spaces replaced by `_`, truncated to 128 chars.  
Example: org ID `a1b2c3d4-e5f6-7890-abcd-ef1234567890` → collections **`org_a1b2c3d4_e5f6_7890_abcd_ef1234567890`** and **`wisdom_a1b2c3d4_e5f6_7890_abcd_ef1234567890`**.

The **"Qdrant status"** button on the org page shows the exact names for your current org. The **Index to Qdrant** response also returns `collectionNames.metadata` and `collectionNames.wisdom`.

### How to query in Qdrant

- **Dashboard → Collections**  
  Click a collection name. You can:
  - **Scroll / browse** points (vectors and payloads).
  - Use **Console** (if available in your Qdrant version) to run requests.

- **REST API (list collections)**  
  `GET http://localhost:6333/collections`  
  Returns all collection names and basic info.

- **REST API (scroll points in a collection)**  
  `POST http://localhost:6333/collections/{collection_name}/points/scroll`  
  Body: `{ "limit": 10, "with_payload": true, "with_vector": false }`  
  Returns points (ids and payloads) so you can confirm data.

- **REST API (vector search)**  
  You need a query vector (1536-dim for OpenAI `text-embedding-3-small`). The Orbit app does this via the AI service (e.g. Chat and Wisdom AI). To test manually you’d call the AI service endpoints (e.g. `/wisdom/search`) or generate an embedding and call Qdrant’s `POST /collections/{name}/points/search`.
