# Glean App — End-to-End Test Checklist

Use this checklist to manually test the Glean app after changes. Ensure services are running first: Docker (Redis, Qdrant), API, Web, AI service.

---

## 1. Start Services

```bash
# Terminal 0: Docker (Redis + Qdrant)
pnpm docker:dev

# Terminal 1: API (port 4001)
pnpm dev:api

# Terminal 2: Web (port 3001)
pnpm dev:web

# Terminal 3: AI service (port 8001)
pnpm dev:ai
```

Then open **http://localhost:3001/glean** (sign in if required).

---

## 2. Data Sources Tab

- [ ] Add URL source → enter URL → save → shows indexing status
- [ ] Add text source → paste content → save → shows indexing status
- [ ] (Optional) When creating a source, assign to a **workspace** so it appears when searching in that workspace scope
- [ ] Indexing History: expand → see job progress, status
- [ ] Indexed source: click "View indexed" → see chunks
- [ ] Sync / re-index an existing source
- [ ] (Optional) PATCH a source to set or clear **workspace_id** (move to/from workspace)

---

## 3. Search Tab

- [ ] Type query → Search → results appear (with sources)
- [ ] Switch to "Ask" mode → ask a question → AI answer with sources
- [ ] **Scope**: Choose "Personal" or a workspace (if you have workspaces) → search/ask scoped to that context
- [ ] Filter by source (if multiple); when a workspace is selected, only sources in that workspace are listed
- [ ] Source citations appear in the answer (e.g. [1], [2])
- [ ] Follow-up suggestion chips appear below the latest answer (click to ask next question)

---

## 4. Agents Tab

- [ ] Create Agent → name, description, instructions, tools (Search, HTTP, Salesforce) → Create
- [ ] Edit Agent → click pencil on card → change name/instructions/tools → Save
- [ ] Select agent → send message → get response
- [ ] Embed: "Embed on your website" → Create API Key → copy snippet
- [ ] Delete agent (trash icon)

---

## 5. Workflows Tab

- [ ] Create Workflow (dialog) → add steps (search, transform, agent, condition, webhook, http, salesforce) → Create
- [ ] Edit Workflow → click pencil on card → modify steps → Save
- [ ] Run workflow → enter input (optional) → Run → see step outputs
- [ ] Open Canvas → same workflow
- [ ] Delete workflow

---

## 6. Workflow Canvas

- [ ] Add steps from palette (search, transform, agent, condition, webhook, http, salesforce)
- [ ] Configure step (select node → config panel)
- [ ] Drag-and-drop steps to reorder
- [ ] Save workflow
- [ ] Run workflow
- [ ] Trigger: Schedule (none/hourly/daily/weekly), Webhook (Enable → copy URL/secret)

---

## 7. Conditions (if/else)

- [ ] Add Condition step → expression `{{steps.0.output}}`, operator (not_empty, contains, equals)
- [ ] Add next step with Run if: `{{steps.1.output}}` (reference condition output)
- [ ] Run workflow → verify step is skipped when condition is false

---

## 8. Multi-Agent Flow

- [ ] Create Agent A with instructions
- [ ] Add Agent step to workflow → choose Agent A from dropdown
- [ ] Run workflow → agent uses Agent A’s instructions

---

## 9. Agent Tools (search, HTTP, Salesforce)

- [ ] Create agent with Search + HTTP tools → chat → agent uses tools when needed
- [ ] Create agent with Salesforce tool (with connected org) → ask about CRM data → agent queries Salesforce

---

## 10. Knowledge Base Tab

- [ ] Create article → title, content, tags → save
- [ ] Edit article
- [ ] Publish & Index
- [ ] Search/Ask → article content appears in results

---

## 11. Analytics Tab

- [ ] Analytics loads (sources count, agents, workflows, searches)
- [ ] No console errors

---

## Quick Smoke Test (minimal)

1. Open `/glean`
2. Add a text data source
3. Run search on that source
4. Create an agent and send one message
5. Create a workflow (search + transform) and run it
6. Edit a workflow from the card
7. Open Canvas and drag to reorder steps

---

## Common Issues

- **Docker not running**: Indexing and vector search may fail. Start `pnpm docker:dev`.
- **No LLM configured**: Add an LLM provider in Settings; agents and transforms need it.
- **Port in use**: Stop existing processes or use different ports in `.env`.

## Automated smoke (optional)

With API (and optionally AI service) running:

```bash
pnpm run glean:smoke       # checks API /health
pnpm run glean:smoke:full  # checks API + AI service /health
```
