# Pinecone setup (Connect Vector)

Use Pinecone as your vector store by adding a **Connect Vector** config in the app (Settings → Connect Vector) with provider **Pinecone**, or by setting env vars for the AI service and tests.

## Index dimension (required)

The app uses an OpenAI embedding model; the dimension must match:

| Model                     | Dimension |
|---------------------------|-----------|
| `text-embedding-3-small`  | 1536      |
| `text-embedding-3-large` | 3072      |

Set `OPENAI_EMBEDDING_MODEL` and `VECTOR_SIZE` in `.env` to match. Your Pinecone index **must** be created with that same dimension. If you see:

```text
Vector dimension 1536 does not match the dimension of the index 512
```

then your current index was created with 512 dimensions. You need to:

1. In [Pinecone Console](https://app.pinecone.io), create a **new index**.
2. Set **Dimension** to match (1536 for small, 3072 for large).
3. Use that index’s **host URL** (e.g. `https://your-index-name.svc.region.pinecone.io`) in Connect Vector or as `PINECONE_HOST`.

You cannot change an existing index’s dimension; create a new index with 1536 and use its host.

## Connect Vector (recommended)

The app uses **Connect Vector** settings programmatically for indexing and embeddings:

- **URL** – Your Pinecone index host (e.g. `https://orbit-xxx.svc.region.pinecone.io`).
- **Embedding model & dimension** – Optional. Set to match your index (e.g. “OpenAI small (1536)” or “OpenAI large (3072)”). If not set, the app uses `.env` defaults (`OPENAI_EMBEDDING_MODEL` and `VECTOR_SIZE`).

When you run Index to Qdrant or the index-to-vector script, the API and AI service use the **default** Connect Vector config’s URL, embedding model, and vector size for that user.

## Env vars (optional)

For the Pinecone validation script and for the AI service when no Connect Vector config is used:

- `PINECONE_API_KEY` – API key from Pinecone Console.
- `PINECONE_HOST` – Index host URL (e.g. `https://my-index.svc.aped-4627-b74a.pinecone.io`).
- `OPENAI_EMBEDDING_MODEL` and `VECTOR_SIZE` – Used when a Connect Vector config does not set embedding model/dimension.

## Test script

From repo root:

```bash
python apps/ai-service/tests/test_pinecone_upsert_validation.py
```

Requires `PINECONE_API_KEY` and `PINECONE_HOST` in `.env` or environment. The index dimension must match `VECTOR_SIZE` (1536 or 3072).
