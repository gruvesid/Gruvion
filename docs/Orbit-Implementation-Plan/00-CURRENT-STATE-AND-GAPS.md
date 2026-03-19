# Current State and Node Gap Analysis

## Workflow (Build) Node Inventory

| Category | Node | Type | Description |
|----------|------|------|-------------|
| **Trigger** | Manual Trigger | trigger_manual | Start manually |
| **Trigger** | Webhook | trigger_webhook | HTTP webhook trigger |
| **Trigger** | Schedule | trigger_schedule | Cron schedule |
| **Action** | HTTP Request | http_request | Make API calls |
| **Action** | Webhook (outgoing) | webhook_out | Send to webhook URL |
| **Action** | Code | code | Run JavaScript |
| **Action** | Set | set | Set variables |
| **Action** | Wait | wait | Delay execution |
| **AI** | Knowledge Search | vector_search | Search vector DB / KB |
| **AI** | LLM Transform | rag_chat | Generate with RAG context |
| **AI** | Agent Step | agent_run | Execute agent |
| **Logic** | Condition (if/else) | if | Branch on condition |
| **Logic** | Switch | switch | Multi-way branch |
| **Logic** | Loop | loop | Iterate items |
| **Logic** | Merge | merge | Combine inputs |
| **Integration** | Run workflow | subworkflow | Execute another workflow |
| **Integration** | Salesforce | salesforce | Query or update Salesforce |
| **Integration** | Send Email | send_email | Send email |
| **Integration** | Send Slack | send_slack | Slack message |

**Total:** 19 nodes

---

## Orbit Node Inventory

| Category | Node | StepType | Description |
|----------|------|----------|-------------|
| **Action** | HTTP Request | http | Make API calls |
| **Action** | Webhook | webhook | Send to webhook URL |
| **Action** | Code | code | Run JavaScript |
| **Action** | Set | set | Set variables |
| **Action** | Wait | wait | Delay execution |
| **AI** | Knowledge Search | search | Search vector DB / KB |
| **AI** | LLM Transform | transform | Generate with LLM |
| **AI** | Agent Step | agent | Execute agent |
| **Logic** | Condition (if/else) | condition | Branch on condition |
| **Logic** | Switch | switch | Multi-way branch |
| **Logic** | Loop | loop | Iterate items |
| **Logic** | Merge | merge | Combine inputs |
| **Logic** | Sort | sort | Sort array by field |
| **Logic** | Rename Keys | rename_keys | Map object keys |
| **Logic** | Remove Duplicates | remove_duplicates | Dedupe by key |
| **Logic** | Aggregate | aggregate | Group by, sum, count |
| **Logic** | Edit Fields | edit_fields | Add/rename/remove fields |
| **Logic** | Date & Time | date_time | Parse, format, add duration |
| **Logic** | Split In Batches | split_in_batches | Process array in batches |
| **Logic** | Function Item | function_item | Expression per array item |
| **Integration** | Run workflow | workflow | Execute another workflow |
| **Integration** | Connector | connector_action | Run any connector action |
| **Integration** | Salesforce | salesforce | Query or update Salesforce |
| **Integration** | Send Email | send_email | Send email |
| **Integration** | Send Slack | send_slack | Slack message |
| **Integration** | GraphQL | graphql | GraphQL query |
| **Integration** | PostgreSQL | postgres | Query or execute SQL |
| **Integration** | Redis | redis | Get, set, delete keys |
| **Integration** | MongoDB | mongodb | Query or update documents |
| **AI** | Embeddings | embeddings | Generate embedding vectors |
| **AI** | Text Moderation | text_moderation | Content safety check |

**Total:** 30+ nodes (no Triggers in palette; Orbit has fixed Start/Trigger). Schedule and webhook triggers are configured at workflow level.

---

## Gap: Workflow has, Orbit Missing

**Status: ✅ Closed (P0 nodes implemented).**

The following nodes were previously listed as missing; they are now in the Orbit canvas and AI service:

| Node | Category | Status |
|------|----------|--------|
| **Code** | Action | ✅ In Orbit |
| **Set** | Action | ✅ In Orbit |
| **Wait** | Action | ✅ In Orbit |
| **Switch** | Logic | ✅ In Orbit |
| **Merge** | Logic | ✅ In Orbit |
| **Send Email** | Integration | ✅ In Orbit |
| **Send Slack** | Integration | ✅ In Orbit |

**Remaining (lower priority):**

| Item | Priority | Notes |
|------|----------|-------|
| Manual Trigger | P1 | Orbit uses fixed Start; optional for palette |
| Schedule Trigger | P1 | Configured at workflow level; cron presets exist |
| Webhook Trigger | P1 | Inbound webhook (Orbit has outbound webhook node) |

---

## n8n / Workato Research Summary

### n8n
- **Node types:** Triggers (Webhook, Polling, Time-based) and Actions
- **Core nodes:** HTTP Request, Webhook, Code, IF, Merge, Schedule, Execute Workflow
- **Integrations:** 400+ connectors (Gmail, Airtable, Slack, etc.)
- **Key pattern:** Action nodes receive data from previous steps via datapills; connections (OAuth, API key) are reusable

### Workato
- **Action types:** Create, Update, Search, Get, Upsert, Delete
- **Connectors:** OAuth, Basic Auth; connections reusable across recipes
- **Recipe Functions:** Call recipes from recipes (equivalent to Run Workflow)

### Prioritized Node Stack (Agentic / ETL / AI)

> Webhook + HTTP Request + Code + IF + Merge + OpenAI + Vector DB + Schedule Trigger

**Phase 1 (node parity) is complete:** Code, Set, Wait, Switch, Merge, Email, and Slack are implemented in Orbit. Connector Action node enables any connector (Jira, GitHub, Slack, etc.) as a workflow step. See Orbit Node Inventory above for the full list.
