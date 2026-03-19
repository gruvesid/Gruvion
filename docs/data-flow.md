# Data flow: Extract → Database → Index → Qdrant & notification

This document explains where extracted data goes, which actions write to the database vs. the vector store, when indexing runs, and when the notification email is sent.

## High-level flow (diagram)

```mermaid
flowchart LR
  subgraph User actions
    A[Extract Metadata]
    B[Sync Database]
    C[Index to Qdrant]
  end

  subgraph Storage
    DB[(App database)]
    Q[(Qdrant vector store)]
  end

  A --> DB
  B --> DB
  C --> Q
  DB -.-> C

  subgraph After Index to Qdrant
    N[Notification email]
  end
  C --> N
```

## Step-by-step

| Step | Action | Where data goes | What is created/updated |
|------|--------|------------------|--------------------------|
| 1 | **Extract Metadata** | **App database only** | Tables: `org_metadata`, objects, apex classes, triggers, flows, LWC, Aura. No Qdrant yet. |
| 2 | **Sync Database** | **App database only** | Synced Salesforce table data (labels, relationships, object list). Optionally triggers Wisdom index (see below). |
| 3 | **Index to Qdrant** | **Qdrant (vector store)** | Reads from DB and AI service: (1) deletes existing org collections, (2) indexes **metadata** → collection `metadata_<slug>_<id>`, (3) indexes **Wisdom** schema → collection `wisdom_<slug>_<id>`. |
| 4 | **After Index to Qdrant succeeds** | — | **Notification email** is sent to the user (if SMTP is configured and user has email). |

## When is data extracted?

- **Extract Metadata**: User clicks “Extract Metadata” on an org. The app calls Salesforce APIs and writes results into the **app database** (Postgres). Nothing is sent to Qdrant at this step.

## Where does extracted data go?

- **Extract Metadata** → **App database** (e.g. `org_metadata`, object/apex/trigger/flow/LWC/Aura tables).
- **Sync Database** → **App database** (synced object data, labels, relationships). Used later by Index to Qdrant and by Wisdom/charts.

## When does indexing happen?

- **Index to Qdrant** (user clicks “Index to Qdrant”):
  - **When Connect Vector is Qdrant with URL set:** API uses direct HTTP to Qdrant (embeddings from AI service; upsert via raw PUT with only id, vector, payload). This avoids the "sparse_vectors - Extra inputs are not permitted" error.
  - **Otherwise:** API calls AI service for delete, metadata index, and wisdom index. If you see Metadata: yes, Wisdom objects: 0 with a 500 error, ensure Connect Vector has Qdrant selected and the URL field filled so the direct path is used.

- **After Sync Database** (optional): The API can also call **Wisdom index** once after sync completes, so Wisdom search works even before the user runs “Index to Qdrant”. That still writes to **Qdrant** (wisdom collection only).

## When do you get the notification email?

- The **notification email** (“Index to Qdrant completed”) is sent **only after** the user runs **Index to Qdrant** and at least one of these succeeds: metadata indexed or wisdom indexed.
- Conditions: SMTP configured in env, user has an email address, and indexing reported success.
- You do **not** get an email after “Extract Metadata” or “Sync Database” alone.

## Flow summary (text)

1. **Extract Metadata** → Data goes to **database** only.
2. **Sync Database** → Data goes to **database** only (and optionally Wisdom → Qdrant).
3. **Index to Qdrant** → App reads from **database**, sends to **AI service**, which writes to **Qdrant** (metadata + wisdom collections). When this finishes successfully, the **notification email** is sent.

**If Wisdom index returns 500 "sparse_vectors - Extra inputs are not permitted":**  
Run the raw-HTTP validation script (same Qdrant URL as Connect Vector / `.env`):  
`cd apps/ai-service && python scripts/test_qdrant_http.py`  
If it prints **OK**, restart the AI service fully (stop all services, then start from this repo) so it loads the latest code, then run Index to Qdrant again. See [apps/api/scripts/README.md](../apps/api/scripts/README.md).

If Wisdom index returns 500 (sparse_vectors / Extra inputs): run `cd apps/ai-service && python scripts/test_qdrant_http.py`. If it prints OK, restart the AI service and run Index to Qdrant again. See apps/api/scripts/README.md.

For more on Qdrant setup and collection types (e.g. Simple Hybrid Search), see [QDRANT-SETUP.md](./QDRANT-SETUP.md).

## CLI: Index DB → Vector (script)

You can run indexing from the command line (DB metadata + synced data → vector store) without using the UI:

```bash
# From repo root — dry run (no AI calls)
pnpm --filter api script:index-to-vector:dry

# Index first org
pnpm --filter api script:index-to-vector

# Index specific org or all orgs
pnpm --filter api script:index-to-vector -- --orgId=<uuid>
pnpm --filter api script:index-to-vector -- --all
```

See `apps/api/scripts/README.md` for options. Requires AI service running and a Connect Vector config.
