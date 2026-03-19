# Orbit Implementation Roadmap

## Phase Summary

| Phase | Focus | Estimate | Status |
|-------|-------|----------|--------|
| **1** | Core nodes parity (Code, Set, Wait, Switch, Merge, Email, Slack) | 4–6 h | Complete |
| **2** | Triggers (Schedule, Webhook) | 3–4 h | Complete |
| **3** | Data & logic (Edit Fields, Sort, Aggregate, Date & Time, Split In Batches, Function Item) | 6–8 h | Complete |
| **4** | HTTP/API tools (Respond to Webhook, GraphQL) | 4–6 h | Complete |
| **5** | Database connectors (PostgreSQL, MongoDB, Redis) | 8–12 h | Complete |
| **6** | AI enhancements (Embeddings, Moderation, Model routing) | 4–6 h | Complete |
| **7** | OAuth2 for HTTP, parallel execution | 2–4 h | Complete |
| **8** | Error workflow handler (run alternate on failure) | 1–2 h | Complete |
| **Total** | | **31–46 h** | |

## Dependencies

- Phase 1 is prerequisite for Phases 2–6 (establishes node + execution patterns).
- Phase 2 depends on scheduler and webhook route.
- Phases 3–6 can proceed in parallel after Phase 1.

## Implementation Order

1. **Phase 1** — Add 7 nodes to Orbit palette + backend handlers. ✓
2. **Phase 2** — Add trigger config (schedule, webhook) to Orbit workflow definition. ✓
3. **Phase 3** — Add data/logic nodes: Edit Fields, Sort, Rename Keys, Remove Duplicates, Aggregate, Date & Time, Split In Batches, Function Item. ✓
4. **Phase 4** — HTTP Request, Respond to Webhook, GraphQL node. (OAuth2 for HTTP: planned for Phase 7) ✓
5. **Phase 5** — PostgreSQL, MongoDB (pymongo), Redis connectors. ✓
6. **Phase 6** — Embeddings node; Text Moderation; LLM routing. ✓
7. **Phase 7** — OAuth2 for HTTP node (connect any OAuth2 API); parallel execution (framework ready). ✓
8. **Phase 8** — Error workflow handler: run alternate workflow on failure (receives error JSON as input). ✓
