# How to Create and Test Glean Agents & Workflows

This guide walks you through creating and testing **five agentic applications** on the Glean platform, from basic to more complex. No prior experience with the platform is required. Each section includes **what you’ll build**, **step-by-step instructions**, and **how to test** it.

---

## Before You Start

### What you need

1. **Access to Glean**  
   Log in to the app (e.g. `http://localhost:3001` or your deployed URL) and open the **Glean** section.

2. **LLM configured**  
   In the **left sidebar**, click **Connect LLM** (or open **/llm**). Add at least one LLM provider (e.g. OpenAI) with an API key and set it as default. Agents and workflows that use the LLM will not run until this is set.  
   **Where to find it:** Sidebar → **Connect LLM** (brain icon). Not under Settings.

3. **Optional: Salesforce**  
   For **Scenario 3** (Salesforce agent), connect a Salesforce org in the Dashboard (**Connect Salesforce**) and sync data so the agent can query it.

4. **Optional: Data to search**  
   For search-based agents and workflows, add at least one **Data Source** (e.g. **Plain Text** or **URL**) and wait until its status is **Indexed**.

### Where to configure the LLM

LLM is **not** in Settings. Use the main sidebar:

1. In the **left sidebar**, click **Connect LLM** (it has a brain icon).
2. You’ll see the “Connect LLM” page with your existing providers (or “No LLM providers configured”).
3. Click **Add LLM Provider**.
4. Choose a **Provider** (e.g. **OpenAI**), then a **Model** (e.g. **GPT-4o** or **GPT-4o Mini**).
5. Enter your **API Key** (e.g. an OpenAI key starting with `sk-...`).
6. Optionally click **Test Connection** to verify the key.
7. Check **Set as default** if this is your first or main provider.
8. Click **Save**.

After saving, Glean agents and workflows that need an LLM will use this provider. You can add more providers later and change the default from the same page.

---

## Scenario 1: Basic RAG Agent (Knowledge Base Only)

**What it is:** An agent that answers questions using **only** your indexed knowledge base. It does not call external tools; the system runs a search and then the LLM answers from that context.

**Use case:** Internal Q&A over docs, policies, or handbooks.

### Step 1: Add a data source (if you don’t have one)

1. In Glean, go to the **Data Sources** tab.
2. Click **Add Source**.
3. Choose **Plain Text**.
4. Enter a **Name** (e.g. `Company handbook`).
5. Paste some text (e.g. company policy or FAQ).
6. Click **Add & Index**.
7. Wait until the source status is **Indexed** (refresh if needed).

### Step 2: Create the agent

1. Open the **Agents** tab.
2. Click **Create Agent** (or **Add Agent**).
3. Fill in:
   - **Name:** e.g. `Policy Assistant`
   - **Description:** e.g. `Answers questions from company policy`
   - **Instructions:** e.g.  
     `You are a helpful assistant. Answer only using the context provided. Be concise.`
   - **Tools:** leave **empty** or **none** (no Search, HTTP, or Salesforce).
4. Save the agent.

### Step 3: Test the agent

1. In the agent card or detail view, find the **Run** / chat input.
2. Type a question that your indexed text can answer (e.g. *What is the leave policy?*).
3. Send the message.
4. You should get an answer based on your knowledge base. If you see “No LLM configured”, add an LLM in Settings and try again.

**Automated test:** The script `TestApplication/glean-agentic-scenarios.js` includes **Scenario 1** (basic RAG agent). Run it with:

```bash
node TestApplication/glean-agentic-scenarios.js
```

---

## Scenario 2: Agent with Search Tool

**What it is:** An agent that can **call the search tool** when it needs information. The LLM decides when to search and then uses the results to answer.

**Use case:** Broader Q&A where the agent should proactively look up information.

### Step 1: Ensure you have indexed data

Same as Scenario 1: at least one Data Source with status **Indexed**.

### Step 2: Create the agent with Search tool

1. Go to **Agents** → **Create Agent**.
2. Fill in:
   - **Name:** e.g. `Research Assistant`
   - **Description:** e.g. `Searches the knowledge base and answers questions`
   - **Instructions:** e.g.  
     `Use the search tool when you need to find information. Answer concisely and cite sources when possible.`
   - **Tools:** select **Search** (knowledge base).
3. Save.

### Step 3: Test the agent

1. Run the agent with a question that requires a lookup (e.g. *What is the remote work policy?*).
2. The agent should call the search tool (you may see “steps” or tool use in the UI) and then answer from the results.

**Automated test:** **Scenario 2** in `glean-agentic-scenarios.js` creates an agent with `tools: ['search']` and runs it.

---

## Scenario 3: Agent with Salesforce Tool

**What it is:** An agent that can **query (and optionally create/update/delete) Salesforce data** via a tool. Useful for CRM questions and simple operations.

**Use case:** “How many accounts do we have?”, “List recent opportunities”, “Create a task”.

### Step 1: Connect Salesforce

1. In the main app, go to **Dashboard** (or **Orgs** / **Connect**).
2. **Connect Salesforce** and complete OAuth.
3. After connection, run a **data sync** so the app knows your objects and (optionally) has cached data.

### Step 2: Create the agent with Salesforce tool

1. In Glean → **Agents** → **Create Agent**.
2. Fill in:
   - **Name:** e.g. `Salesforce Assistant`
   - **Description:** e.g. `Answers questions about Salesforce data and can run queries`
   - **Instructions:** e.g.  
     `Use the salesforce_query tool to query the user's Salesforce data when asked about accounts, contacts, opportunities, or leads. Use the org_id from the available orgs. For queries use action "query" and provide a SOQL string. Be concise.`
   - **Tools:** select **Salesforce**.
3. Save.

### Step 3: Test the agent

1. Run the agent with a question like:
   - *List 5 Accounts from Salesforce.*
   - *How many Contacts do we have?*
2. The agent should call the Salesforce tool and return data (or an error if SOQL/org is invalid). If you see “No LLM configured” or “Salesforce not connected”, fix LLM or Salesforce connection first.

**Automated test:** **Scenario 3** in `glean-agentic-scenarios.js` creates an agent with `tools: ['salesforce']` and runs it (skipped if no LLM or no Salesforce).

---

## Scenario 4: Workflow — Search Then Summarize

**What it is:** A **workflow** with two steps: (1) **Search** the knowledge base, (2) **Transform** (LLM) to summarize the search results.

**Use case:** “Search for X and give me a one-sentence summary.”

### Step 1: Create the workflow

1. In Glean, go to the **Workflows** tab (or **Canvas** / workflow builder).
2. Create a new workflow.
3. Set **Name** (e.g. `Search and Summarize`) and **Description** (optional).
4. Add two steps:

**Step 1 – Knowledge Search**

- **Type:** Knowledge Search (or “Search”).
- **Label:** e.g. `Search KB`.
- **Query:** `{{input}}` (so the trigger input is used as the search query).
- **Limit:** e.g. `5`.

**Step 2 – LLM Transform**

- **Type:** LLM Transform (or “Transform”).
- **Label:** e.g. `Summarize`.
- **Prompt:** e.g.  
  `Summarize the following in one sentence:\n\n{{steps.0.output}}`  
  (This uses the output of the first step.)

5. Save the workflow.

### Step 2: Test the workflow

1. Run the workflow with **Input** set to a search phrase (e.g. `leave policy`).
2. You should see:
   - Step 1 output: search results from the knowledge base.
   - Step 2 output: a short summary from the LLM.

**Automated test:** **Scenario 4** in `glean-agentic-scenarios.js` creates this workflow (search → transform) and runs it with input `leave policy`.

---

## Scenario 5: Workflow — Condition (If/Else)

**What it is:** A **workflow** that uses a **Condition** step to branch:
- If the trigger input is **not empty** → run one Transform (e.g. “User said: …”).
- If the trigger input is **empty** → run another Transform (e.g. “No input was provided.”).

**Use case:** Different behavior when the user provides input vs when they don’t.

### Step 1: Create the workflow

1. Create a new workflow (e.g. name: `Condition Demo`).
2. Add three steps:

**Step 1 – Condition**

- **Type:** Condition (if/else).
- **Label:** e.g. `Has input?`
- **Expression:** `{{input}}`
- **Operator:** `Not empty` (or “not_empty”).

**Step 2 – Transform (when true)**

- **Type:** LLM Transform.
- **Label:** e.g. `When true`.
- **Prompt:** e.g. `User said: {{input}}`
- **Run if:** `{{steps.0.output}}`  
- **Run when:** **True** (so this runs only when the condition output is “true”).

**Step 3 – Transform (when false)**

- **Type:** LLM Transform.
- **Label:** e.g. `When false`.
- **Prompt:** e.g. `No input was provided.`
- **Run if:** `{{steps.0.output}}`
- **Run when:** **False**.

3. Save the workflow.

### Step 2: Test the workflow

1. **Test with input:** Run with Input = `Hello`. You should see the “When true” branch (e.g. “User said: Hello”).
2. **Test without input:** Run with Input empty. You should see the “When false” branch (e.g. “No input was provided.”).

**Automated test:** **Scenario 5** in `glean-agentic-scenarios.js` creates this condition workflow and runs it with input `Hello`.

---

## Quick Reference: Agent Tools vs Workflow Steps

| Feature | Agents | Workflows |
|--------|--------|-----------|
| **Tools** | **Search** (knowledge base), **HTTP** (external APIs), **Salesforce** (query/create/update/delete) | N/A (workflows use steps instead) |
| **Steps** | N/A | **Search**, **Transform** (LLM), **Agent** (call another agent), **Condition**, **Loop**, **Workflow** (subflow), **Webhook**, **HTTP**, **Salesforce** |
| **When to use** | Conversational Q&A; agent decides when to use tools | Fixed pipelines (search → summarize, if/else, etc.) |

---

## How to Run the Automated Tests

From the **repository root**:

```bash
# Full E2E (sources, search, ask, agents, workflows, embed)
node TestApplication/glean-e2e.js

# Only the 5 agentic scenarios (setup + 5 patterns)
node TestApplication/glean-agentic-scenarios.js
```

**Requirements:**

- API and AI service running.
- Test user (e.g. seeded `demo@gruve.ai` / `TestPass123`).
- **LLM configured** so scenarios that call the LLM are not skipped.

If you see `[SKIP] No LLM configured`, add an LLM in Settings and run again. For Scenario 3, connect Salesforce if you want the Salesforce agent test to run instead of being skipped.

---

## Troubleshooting

| Issue | What to do |
|-------|------------|
| “No LLM configured” | In the **left sidebar**, open **Connect LLM** (not Settings). Add an LLM provider (e.g. OpenAI), enter your API key, optionally test the connection, then save. Set one config as **Default** so Glean uses it for agents and workflows. |
| “Workspace not found or access denied” (Search/Ask) | When running Search or Ask, either select a **Workspace** that contains your sources or pass **source_ids** so the API knows which sources to use. |
| Agent/Workflow does nothing or errors | Check that the agent has the right **Tools** (e.g. Search or Salesforce) and that **Instructions** are clear. For workflows, check that **Run if** / **Run when** are set correctly on steps after a Condition. |
| Salesforce tool “not configured” or “no org” | Connect Salesforce in the Dashboard and ensure the same user has access. For agents, the Salesforce tool uses the **current user’s** connected orgs. |
| Indexing stuck or failed | Check **Data Sources** → status and **Jobs**. Fix any errors (e.g. invalid URL, auth for Outlook/SharePoint) and re-sync. |

---

## Summary

You now have:

1. **Basic RAG Agent** – answers from your knowledge base only.  
2. **Agent with Search** – decides when to search and answers from results.  
3. **Agent with Salesforce** – answers and performs actions using your CRM data.  
4. **Workflow: Search → Summarize** – pipeline that searches then summarizes with the LLM.  
5. **Workflow: Condition** – if/else branching based on input.

You can build and run all of these on the Glean platform without errors as long as LLM (and, for Scenario 3, Salesforce) is configured and data sources are indexed where needed. Use the step-by-step sections above to create each pattern in the UI and the test script to verify them end-to-end.
