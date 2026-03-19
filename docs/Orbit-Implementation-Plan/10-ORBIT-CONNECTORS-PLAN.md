# Orbit Connectors Plan — Unified Connector Tab for Data Sources & Agents

## Goal
Add a **Connectors** tab inside Orbit and make connectors reusable across:
- **Data Sources** — sync/index data from external systems
- **Agents** — tool-calling and data actions (query, create, update)

Today, Orbit Data Sources use Salesforce orgs from Shift. The global Connectors page exists but is separate from Orbit. This plan unifies connector management in Orbit and extends support to more systems.

---

## Current State

| Component | Location | What Exists |
|-----------|----------|-------------|
| Connectors | `/connectors` (global) | http, slack, email, salesforce; instances + credentials |
| Orbit Data Sources | `/orbit` → Data Sources | Salesforce Records (via Shift orgs), URL, text, file |
| Orbit Agents | `/orbit` → Agents | tools: search, http, salesforce; source_ids for vector search |
| Connector Services | `apps/api/src/services/connectors/` | salesforce, slack, email, http; jira, github files exist |

---

## Phase 1: Connectors Tab in Orbit ✅ DONE

**Objective:** Surface connectors inside Orbit so users manage connections from one place.

| Task | Estimate | Notes |
|------|----------|-------|
| Add "Connectors" tab to Orbit (alongside Data Sources, Knowledge Base, Analytics) | 1–2 h | ✅ Implemented |
| Route Orbit Connectors to `/orbit?tab=connectors` or `/orbit/connectors` | 0.5 h | Match existing Orbit navigation |
| In Data Sources "Add Source": allow choosing a connector (e.g. Salesforce, Notion) instead of only Shift orgs | 2–3 h | ✅ Jira "Use connector" + GitHub source type using connector |
| In Agent config: allow attaching connector instances as tools | 1–2 h | Agents already use salesforce; extend to other connectors |

**Outcome:** Orbit has a dedicated Connectors tab; Data Sources and Agents can use the same connector instances.

---

## Phase 2: Recommended Connectors (n8n + Workato)

Based on n8n and Workato popularity and agent use cases:

### Tier 1 — Already Present (Wire to Orbit)
| Connector | Status | Use in Orbit |
|-----------|--------|--------------|
| **Salesforce** | ✅ In platform | Data source (sync records), Agent tool (query/create/update) |
| **Slack** | ✅ In platform | Agent tool (send message, create channel) |
| **HTTP** | ✅ In platform | Agent tool (call any API) |
| **Email** | ✅ In platform | Agent tool (send email) |

### Tier 2 — High Value for Agents
| Connector | n8n | Workato | Agent Use Case | Status |
|-----------|-----|---------|----------------|--------|
| **Jira** | ✓ Yes | ✓ Top | Create tickets, update status, query projects | ✅ Implemented |
| **GitHub** | ✓ Yes | ✓ Yes | Issues, PRs, repos — dev/ops agents | ✅ Implemented |
| **Google Sheets** | ✓ Top | ✓ Common | Read/write spreadsheets; sync data for agents | ✅ Implemented (OAuth2 + get_range, append_row; data source from connector) |
| **Notion** | ✓ Popular | ✓ Yes | Knowledge base, docs, databases as data source | Stub in place (definition + actions; OAuth2/API pending) |
| **Gmail** | ✓ Top | ✓ Yes | Read/send email — support and triage agents | Stub in place (definition + actions; OAuth2/API pending) |
| **Zendesk** | ✓ Yes | ✓ Top | Support tickets — customer service agents | Stub in place (definition + actions; API pending) |

### Tier 3 — Data & Analytics
| Connector | Use Case |
|-----------|----------|
| **Google Drive** | Documents as data source |
| **Airtable** | Structured data for agents |
| **Snowflake / PostgreSQL** | Analytics and reporting agents |

---

## Phase 3: Connector → Data Source Flow

**Pattern:** Connector instance → sync action → vector index → Knowledge Search

| Connector | Sync Action | Data Source Type |
|-----------|-------------|------------------|
| Salesforce | Query objects (Account, Contact, Lead…) | `salesforce_records` (existing) |
| Notion | Export pages/databases | `notion` |
| Google Sheets | Export sheet rows | `google_sheets` |
| GitHub | Repo files, issues, README | `github` |
| Jira | Projects, issues, comments | `jira` |
| Gmail | Threads (subject + body) | `gmail` |

**Implementation:** Each connector defines a "sync to vector" action; Orbit Data Sources "Add Source" can pick connector + object/sheet/repo and trigger indexing.

---

## Phase 4: Connector → Agent Tool Flow ✅ DONE

**Pattern:** Connector instance → action (e.g. create_lead, send_message) → Agent tool

| Connector | Example Actions | Agent Example |
|-----------|-----------------|---------------|
| Salesforce | query, create, update, delete | "Create a Lead from this email" |
| Slack | send_message, create_channel | "Post summary to #daily" |
| Jira | create_issue, update_issue, search | "Create Jira ticket from Slack message" |
| GitHub | create_issue, create_pr, list_repos | "Open PR when agent reviews code" |
| Gmail | send, search, get_thread | "Reply to support emails" |
| Google Sheets | append_row, get_range | "Log actions to a sheet" |

**Implementation:** Workflow step type `connector_action` in Orbit canvas; user picks connector instance + action and optional JSON inputs (with variable interpolation). AI service executes via `POST /api/orbit/internal/execute-connector` on the Node API. Connector node is in the Integration palette and supports VarPicker for inputs.

---

## Suggested Implementation Order

1. **Phase 1a** — Add Connectors tab in Orbit; list and create connector instances (reuse `/connectors` API).
2. **Phase 1b** — Data Sources: Add "From Connector" option; support Salesforce (existing) + Notion, Google Sheets.
3. **Phase 2a** — Wire Jira and GitHub into Orbit (connector services exist; register in index; add to Orbit).
4. **Phase 2b** — Add Google Sheets connector (OAuth2; append, read range).
5. **Phase 2c** — Add Notion connector (OAuth2; sync pages/databases to vector).
6. **Phase 3** — Gmail connector for email-based agents.

---

## Agent Examples Enabled

| Agent | Connectors | Flow |
|-------|------------|------|
| **CRM Assistant** | Salesforce, Slack | Search SF + KB → Answer questions → Update SF records |
| **Support Triage** | Zendesk, Gmail, Slack | Read tickets/email → Create/update Zendesk tickets → Notify Slack |
| **DevOps Helper** | GitHub, Jira, Slack | Create GitHub issues/PRs, Jira tickets, post to Slack |
| **Sales Lead Handler** | Salesforce, Gmail | Parse email → Create Lead in SF → Send reply |
| **Data Logger** | Google Sheets, HTTP | Log workflow outputs to a sheet |

---

## Files to Touch

| Area | Files |
|------|-------|
| Orbit UI | `apps/web/src/app/(app)/orbit/page.tsx` — add Connectors tab |
| Connector routing | `apps/web/src/app/(app)/orbit/` — optional `connectors/page.tsx` |
| Data Sources | Orbit page data source modal — add connector-based source types |
| Agent tools | `apps/api/src/services/orbit-agent-run.ts`, `orbit_routes.py` — map connector actions to tools |
| Connector services | `apps/api/src/services/connectors/` — add jira, github to index; new google-sheets, notion |
