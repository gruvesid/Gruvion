# Phase 6: AI / LLM Enhancements

> Extend AI nodes for agentic and RAG workflows.

## Current State

- **Knowledge Search** (vector_search) ✓
- **LLM Transform** (rag_chat) ✓
- **Agent Step** (agent_run) ✓

## Scope (Prioritized)

| Enhancement | Description | Priority |
|-------------|-------------|----------|
| Embeddings node | Generate embeddings for text | P0 |
| Text Moderation | Content safety pre-check | P1 |
| Model routing | Route to OpenAI / Anthropic / OSS | P1 |
| Chat Completion (standalone) | LLM call without RAG | P1 |
| Pinecone / Qdrant / Chroma | Vector store connectors | P2 (some exist) |

## Implementation

- Embeddings: Call AI service embedding endpoint; output vector.
- Text Moderation: Call OpenAI moderation API or similar.
- Model routing: Config on LLM/Transform node: provider + model selector.

## Implementation Status

- **Embeddings** ✓ — Step type `embeddings`. Config: input (text or JSON array), model (optional), vector_size (optional). Uses _openai_embed_batch.
- **Text Moderation** ✓ — Step type `text_moderation`. Config: input. Uses OpenAI Moderation API. Returns flagged + category_scores.
- **Model routing** — Deferred (transform/agent already support provider/model).
- **Chat Completion standalone** — Transform step already provides this.

## Estimate

**4–6 hours**
