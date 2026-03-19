# Enterprise AI Platform - Technical Overview

> Inspired by Glean (enterprise search), n8n (workflow automation), and Workato (iPaaS).
> Goal: Build a modular platform for vector-powered enterprise search, AI agents, and workflow automation.

---

## Product Vision

An enterprise AI platform that:

1. **Indexes** documents, emails, CRM records, code, and any data source into a vector database
2. **Searches** using hybrid retrieval (vector + keyword + graph signals) with permission-aware filtering
3. **Builds AI Agents** that can reason, plan, and execute multi-step workflows across systems
4. **Automates Workflows** with a visual node-based builder (like n8n/Workato) that connects to 100+ apps
5. **Manages Knowledge** with AI-generated and human-curated knowledge bases

---

## High-Level Architecture

```
+------------------------------------------------------------------+
|  Frontend (Next.js 14 + React)                                    |
|  - Search UI, Chat, Agent Builder, Workflow Canvas, Knowledge Hub |
+------------------------------------------------------------------+
         |                    |                      |
         v                    v                      v
+------------------+  +------------------+  +------------------+
| Search & RAG API |  | Agent Engine API |  | Workflow Engine  |
| (Hono/Node.js)   |  | (Hono/Node.js)   |  | (BullMQ + Node) |
+------------------+  +------------------+  +------------------+
         |                    |                      |
         v                    v                      v
+------------------------------------------------------------------+
|  AI Service (Python FastAPI)                                      |
|  - Embedding, LLM routing, RAG, re-ranking, chunking             |
+------------------------------------------------------------------+
         |                    |                      |
         v                    v                      v
+------------------+  +------------------+  +------------------+
| Vector DB        |  | LLM Providers    |  | Job Queue        |
| Qdrant / Pinecone|  | OpenAI, Claude,  |  | Redis + BullMQ   |
|                  |  | Gemini, Llama    |  |                  |
+------------------+  +------------------+  +------------------+
         |
         v
+------------------------------------------------------------------+
|  Data Layer                                                       |
|  SQLite/PostgreSQL (metadata, users, orgs, configs)               |
|  Encrypted credential vault (vector configs, API keys)            |
+------------------------------------------------------------------+
```

---

## Technology Stack

| Layer | Technology | Why |
|-------|-----------|-----|
| **Frontend** | Next.js 14, React, TailwindCSS, Recharts | Already in codebase; SSR, fast iteration |
| **API Gateway** | Hono (Node.js/Bun) | Already in codebase; lightweight, fast, TypeScript-native |
| **AI Service** | Python FastAPI | Already in codebase; best ML/AI ecosystem |
| **Vector DB** | Qdrant (primary), Pinecone (cloud option) | Already integrated; Qdrant for hybrid search, Pinecone for managed |
| **Relational DB** | SQLite (dev) / PostgreSQL (prod) | Already in codebase; simple to scale |
| **Job Queue** | Redis + BullMQ | Industry standard for async job processing |
| **LLM Providers** | OpenAI, Anthropic Claude, Google Gemini | Model Hub pattern; route by task/cost/latency |
| **Embedding Models** | OpenAI text-embedding-3-small (default), BAAI/bge (self-hosted option) | Already integrated |
| **Authentication** | JWT + OAuth2 | Already in codebase |
| **Workflow Engine** | Custom (BullMQ-based, n8n-inspired node graph) | Flexible, no vendor lock-in |

---

## Existing Codebase (What We Have)

| Component | Files | Status |
|-----------|-------|--------|
| Qdrant integration | `vectorstore.py`, `qdrant-index.ts` | Working |
| Pinecone integration | `vectorstore_pinecone.py` | Working |
| Embedding (OpenAI) | `vectorstore.py:54-71` | Working |
| RAG chat + streaming | `rag.py` | Working |
| Wisdom AI (NL query) | `wisdom.ts`, `wisdom-llm.ts` | Working |
| Vector config CRUD | `vector-config.ts` | Working |
| Metadata indexing | `index-to-qdrant.ts`, `ai.ts` | Working |
| Wisdom indexing | `index-to-qdrant.ts` | Working |
| Auth middleware | `auth.ts` | Working |
| Data sync (Salesforce) | `data-sync.ts` | Working |
| Web UI (Connect Vector) | `vector/page.tsx` | Working |

---

## What We Need to Build (Gaps)

| Gap | Priority | Complexity | Phase |
|-----|----------|-----------|-------|
| Async indexing queue (BullMQ) | HIGH | Medium | 1 |
| Document chunking (recursive, semantic) | HIGH | Medium | 1 |
| Multi-format parsing (PDF, DOCX, HTML, CSV, PPTX) | HIGH | Medium | 1 |
| Hybrid search (vector + BM25/sparse) | HIGH | High | 1 |
| Re-ranking (Cohere or cross-encoder) | MEDIUM | Low | 1 |
| Permission-aware retrieval (ACL filtering) | HIGH | High | 2 |
| Citation extraction in RAG | MEDIUM | Low | 2 |
| Agent builder (Plan-Eval-Adapt-Execute) | HIGH | High | 2 |
| Knowledge base CRUD + AI generation | MEDIUM | Medium | 2 |
| Workflow engine (node-based execution) | HIGH | High | 3 |
| Visual workflow canvas (React Flow) | HIGH | High | 3 |
| Connector framework (OAuth2, webhooks) | MEDIUM | High | 3 |
| Model Hub (multi-LLM routing) | MEDIUM | Medium | 3 |
| Enterprise Graph (entity resolution) | LOW | Very High | 4 |
| DLP / PII detection | LOW | Medium | 4 |
| MCP server (expose as tool) | LOW | Medium | 4 |

---

## Document Index

### Core Architecture Documents

| # | Document | Contents |
|---|----------|----------|
| 00 | **This file** | Overview, tech stack, gap analysis |
| 01 | [Platform Architecture](01-PLATFORM-ARCHITECTURE.md) | Core architecture: Enterprise Graph, search, indexing, security |
| 02 | [Vector Operations & API](02-VECTOR-OPERATIONS-API.md) | Complete vector API design, collection management, ingestion pipeline |
| 03 | [Agent & Workflow Engine](03-AGENT-WORKFLOW-ENGINE.md) | Agent builder, workflow engine, connectors (Glean + n8n + Workato) |
| 04 | [Implementation Roadmap](04-IMPLEMENTATION-ROADMAP.md) | Phase-wise implementation plan with milestones |
| 05 | [Pending Features Plan](05-PENDING-FEATURES-PLAN.md) | Status of all pending features |

### Implementation & Testing Documents

| # | Document | Contents |
|---|----------|----------|
| 06 | [Implementation Details](06-IMPLEMENTATION-DETAILS.md) | **NEW** - What was implemented, how it works, Solar System model |
| 07 | [Practical Testing Guide](07-PRACTICAL-TESTING-GUIDE.md) | **NEW** - Step-by-step testing with 20 scenarios |
| 08 | [Capability Assessment](08-CAPABILITY-ASSESSMENT.md) | **NEW** - Gap analysis and resolution plan |

### Reference Documents

| Document | Contents |
|----------|----------|
| [E2E Test Checklist](E2E-TEST-CHECKLIST.md) | End-to-end test scenarios |
| [How to Create Agents](HOW-TO-CREATE-AND-TEST-AGENTS.md) | Agent development guide |
| [Multi-Agent Best Practices](multi-agent-best-practices.md) | Multi-agent patterns |
| [Future Enhancements](FUTURE-ENHANCEMENTS.md) | Roadmap for future features |
| [Built So Far](BUILT-SO-FAR.md) | Summary of completed work |

---

## Solar System Model (Platform Architecture)

Gruveon follows a **Solar System** architecture where components have gravitational relationships:

```
                              ☀️ GRUVEON (The Sun)
                              ┌─────────────────┐
                              │ Auth · Nav · UI │
                              └────────┬────────┘
                                       │
          ┌────────────────────────────┼────────────────────────────┐
          │                     ⚡ ENERGY CORE                       │
          │   LLM Hub · Vector DB · Event Bus · Job Queue          │
          └────────────────────────────┼────────────────────────────┘
                                       │
    ┌──────────────┬───────────────────┼───────────────┬──────────────┐
    │              │                   │               │              │
    ▼              ▼                   ▼               ▼              ▼
🌍 ORBIT      🔄 SHIFT           📊 SENSE       🔌 CONNECT     🌟 FUTURE
Search        Migration          Analytics      Integrations   Your Apps
RAG           Transform          Reports        CRM/Cloud
Workflows     Mapping            Costs

                              🛰️ AGENTS (Satellites)
                         Orbit all planets, carry data
```

| Component | Role | Status |
|-----------|------|--------|
| **Sun** | Central app shell (auth, navigation) | ✅ Complete |
| **Energy** | LLM + Vector DB + Queues | ✅ 90% Complete |
| **Orbit** | Vector search, RAG, workflows | ✅ 95% Complete |
| **Shift** | Data migration | ⚠️ 50% Complete |
| **Sense** | Analytics, wisdom reports | ⚠️ 75% Complete |
| **Connect** | External integrations | ⚠️ 55% Complete |
| **Agents** | AI satellites | ⚠️ 70% Complete |

See [06-IMPLEMENTATION-DETAILS.md](06-IMPLEMENTATION-DETAILS.md) for complete Solar System documentation.
