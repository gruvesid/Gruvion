# Orbit Platform — Complete Testing & Demo Guide (45 Scenarios)

> **Purpose:** Step-by-step instructions to test every Orbit feature end-to-end.
> **Audience:** Anyone who can log into the Gruveon UI and call the API.
> **Format:** Each scenario lists the exact clicks, values, and expected results. No guessing required.

---

## Platform Capabilities at a Glance

| Layer | What's Available |
|-------|-----------------|
| **Workflow Nodes (29)** | Knowledge Search, LLM Transform, Agent Step, HTTP Request, Webhook, Code, Set, Wait, Send Email, Send Slack, Condition, Switch, Loop, Merge, Sort, Rename Keys, Remove Duplicates, Aggregate, Salesforce, GraphQL, PostgreSQL, Redis, MongoDB, Embeddings, Text Moderation, Edit Fields, Date & Time, Split In Batches, Function Item, Run Workflow |
| **Data Source Types (13)** | Text, URL, File, Salesforce, Notion, Confluence, Jira, GitHub, Google Sheets, Gmail, HubSpot, Outlook, SharePoint |
| **Agent Tools** | `search` (RAG + vector), `salesforce`, `http`, `jira`, `github`, `summarize`, `extract_entities`, `json_transform`, `generate_text` |
| **LLM Connectors** | OpenAI, Anthropic, Azure OpenAI, Gemini, Mistral, Ollama, Cohere |
| **Vector Connectors** | Qdrant, Pinecone, Weaviate |
| **Data Connectors** | Jira, GitHub |

**Services running locally:**
- Web UI: `http://localhost:3001`
- API: `http://localhost:4001`
- AI Service: `http://localhost:8001`
- Qdrant: `http://localhost:6333`

---

## Prerequisite Setup

Before starting any scenario, verify:

1. All services running (API, AI service, Qdrant, Redis)
2. At least one LLM connector configured (Settings → LLM Connector → add OpenAI key)
3. At least one Vector connector configured (Settings → Vector Connector → Qdrant URL)
4. For Salesforce scenarios: a connected Salesforce org (Settings → Connectors)

---

## Scenarios Overview

| # | Name | Tier | Key Nodes Tested |
|---|------|------|-----------------|
| 1 | HR Policy Agent | Simple | Text source, search tool, RAG |
| 2 | URL Crawl + Vector Search | Simple | URL source, Search tab |
| 3 | Search + Summarize Workflow | Simple | Knowledge Search, LLM Transform |
| 4 | Condition Branch Demo | Simple | Condition, Set |
| 5 | HTTP Request — Fetch External API | Simple | HTTP Request |
| 6 | Code Node — JS Transform | Simple | Code |
| 7 | Wait Node | Simple | Set, Wait |
| 8 | Send Email | Simple | Send Email |
| 9 | Switch Multi-Branch | Simple | Switch |
| 10 | KB Article AI Generate + Publish | Simple | Knowledge Base UI |
| 11 | Salesforce Lead Qual Agent | Intermediate | Salesforce source, salesforce tool |
| 12 | SF Leads → Qualify → Update Back | Intermediate | Salesforce (query+update), Loop |
| 13 | REST API → Index → Agent | Intermediate | HTTP Request, Text source |
| 14 | SF Account Report → Email | Intermediate | Salesforce, Date & Time, Send Email |
| 15 | Webhook Trigger — SF Event Simulation | Intermediate | Webhook trigger, Condition |
| 16 | Loop + Batch + Aggregate | Intermediate | Split In Batches, Merge, Aggregate |
| 17 | Data Cleaning Pipeline | Intermediate | Rename Keys, Remove Duplicates, Sort |
| 18 | Text Moderation Pipeline | Intermediate | Text Moderation, Condition |
| 19 | Knowledge Gap Auto-Fill | Intermediate | HTTP Request, Loop |
| 20 | Sub-Workflow Execution | Intermediate | Run Workflow |
| 21 | Enterprise Knowledge Agent (Glean-Style) | Advanced | Multi-source, multi-tool |
| 22 | SF Opportunity Intelligence Agent | Advanced | Salesforce tool, multi-turn |
| 23 | SF Leads → Qualify → Update → Email | Advanced | Schedule, Salesforce, Loop, Email |
| 24 | Any REST API → Index → Agent | Advanced | HTTP + Text source pattern |
| 25 | SF Events → Gmail Notify | Advanced | Salesforce, Send Email |
| 26 | AI Support Ticket Agent | Advanced | search + http, escalation logic |
| 27 | Research Agent — Web + KB | Advanced | http + search, synthesis |
| 28 | Executive Decision Agent | Advanced | salesforce + search, strategy |
| 29 | Intelligent Ticket Routing | Advanced | LLM Transform, Switch, SF + Slack + Email |
| 30 | URL → Auto-Publish KB Article | Advanced | HTTP Request (fetch + post) |
| 31 | Multi-Source Agent + Workspaces | Advanced | Workspace scoping |
| 32 | Compliance Monitoring | Advanced | Text Moderation, LLM, SF Case |
| 33 | Scheduled Weekly Sales Analytics | Advanced | Schedule, Aggregate, Email |
| 34 | GitHub PR → Slack Alert | Advanced | HTTP Request, Send Slack |
| 35 | Agent Embed API — External Chatbot | Advanced | Public embed endpoint |
| 36 | Full Sales Intelligence Daily Brief | Complex | Schedule + Loop + Merge + Email |
| 37 | Churn Risk Detection + Outreach | Complex | SF + LLM + Loop + SF (Task) |
| 38 | SF Won Deals → KB Publisher | Complex | SF + LLM + HTTP (POST to KB) |
| 39 | Multi-Agent Collaboration | Complex | Agent Step ×3 |
| 40 | Jira Project Manager Agent | Complex | Jira source + jira tool |
| 41 | GitHub Codebase Agent | Complex | GitHub source + github tool |
| 42 | HubSpot CRM Intelligence Agent | Complex | HubSpot source |
| 43 | Multi-Format Data Consolidation | Complex | Function Item, Edit Fields, Embeddings |
| 44 | Analytics Digest Workflow | Complex | Date & Time, Aggregate, Code |
| 45 | MASTER DEMO — Full Intelligence Loop | Complex | All major features combined |

---

# TIER 1 — SIMPLE (Scenarios 1–10)

Validate that each core feature works in isolation before building complex flows.

---

## Scenario 1: HR Policy Q&A Agent

**What this tests:** Text data source indexing, Agent creation with `search` tool, RAG responses with citation.

### Step 1 — Create the Data Source

1. Go to **Orbit → Data Sources** tab
2. Click **+ Add Source**
3. Fill in:
   - Type: **Text**
   - Name: `Company Policies`
   - Content: paste the following exactly:
```
Employees get 20 days PTO per year. Unused PTO cannot be carried forward to the next year.
Parental leave is 12 weeks paid for primary caregivers, 4 weeks for secondary caregivers.
Remote work is allowed up to 3 days per week with manager approval.
All employees must complete security training within 30 days of joining.
Health insurance covers employee + family. Dental and vision are optional add-ons.
```
4. Click **Index**
5. Wait for the status badge to show **Indexed** (usually 10–30 seconds)
6. Confirm: chunk count shows 5–8 chunks

### Step 2 — Create the Agent

1. Go to **Orbit → Agents** tab
2. Click **+ New Agent**
3. Fill in:
   - Name: `HR Policy Agent`
   - Description: `Answers HR policy questions`
   - Instructions:
```
You are an HR assistant for Gruveon. Answer employee questions about company policies.
Rules:
1. Only answer using information from the knowledge base
2. If the answer is not in the knowledge base, say "I don't have that information in my knowledge base"
3. Always cite which policy document your answer comes from
4. Be concise and professional
```
   - Tools: check `search`
   - Data Sources: select `Company Policies`
4. Click **Save**

### Step 3 — Test

1. Click **Chat with agent** on the HR Policy Agent card
2. Ask: `How many PTO days do employees get per year?`
   - **Expected:** "20 days PTO per year" with a source citation like `[Source: Company Policies]`
3. Ask: `Can I carry over unused PTO?`
   - **Expected:** "Unused PTO cannot be carried forward"
4. Ask: `What is the parental leave policy?`
   - **Expected:** "12 weeks paid for primary caregivers, 4 weeks for secondary"
5. Ask: `What are the office locations?`
   - **Expected:** "I don't have that information in my knowledge base" (out-of-scope question)

---

## Scenario 2: URL Crawl + Vector Search

**What this tests:** URL data source (web scraping), Search tab with semantic search and similarity scores.

### Steps

1. **Orbit → Data Sources → + Add Source**
2. Fill in:
   - Type: **URL**
   - Name: `JSONPlaceholder API Docs`
   - URL: `https://jsonplaceholder.typicode.com/guide/`
3. Click **Index** → wait for **Indexed** status

4. Go to **Orbit → Search** tab
5. In the search box, type: `how to create a new post`
6. Click Search

**Expected results:**
- 5–20 chunks returned
- Each chunk shows: source name, similarity score (0.0–1.0), excerpt text
- Results mentioning "POST", "create", "resource" ranked highest

7. Try another search: `what HTTP methods are supported`
8. Toggle to **Ask AI** mode and ask: `How do I create a resource using this API?`
   - **Expected:** A synthesized answer explaining POST requests, with source chunks cited

---

## Scenario 3: Minimal Workflow — Search + Summarize

**What this tests:** Workflow canvas, Knowledge Search node, LLM Transform node, basic node connections.

### Step 1 — Build the Workflow

1. **Orbit → Workflows → + New Workflow**
2. Name: `Search and Summarize`
3. Click **Canvas**
4. You'll see a **Trigger** node already on the canvas

5. From the **AI** category in the left palette, drag **Knowledge Search** onto the canvas
   - Connect: Trigger → Knowledge Search
   - Configure Knowledge Search:
     - query: `{{input}}`
     - limit: `5`

6. From the **AI** category, drag **LLM Transform** onto the canvas
   - Connect: Knowledge Search → LLM Transform
   - Configure LLM Transform:
     - prompt: `Based on the following knowledge base context, provide a clear and concise answer.\n\nContext:\n{{steps.1.output}}\n\nPlease summarize the key points.`

7. Click **Save**

### Step 2 — Run

1. Click **Run** on the `Search and Summarize` workflow card
2. In the run dialog, input: `What is the PTO policy?`
3. Click **Run**

**Expected:**
- Step 1 (Knowledge Search): returns 5 text chunks about PTO
- Step 2 (LLM Transform): returns a readable paragraph like "According to the company policies, employees receive 20 days of PTO per year..."

---

## Scenario 4: Condition / If-Else Branch Demo

**What this tests:** Condition (if/else) node with True and False routing paths.

### Build the Workflow

1. New Workflow: `Has Input Check`
2. Canvas

3. Add **Condition** node (from Logic category):
   - Connect: Trigger → Condition
   - expression: `{{input}}`
   - operator: `not_empty`

4. **True path** → Add **LLM Transform**:
   - Connect: Condition (True handle, green dot) → LLM Transform
   - prompt: `Summarize this text in 2 sentences: {{input}}`

5. **False path** → Add **Set** node (from Actions category):
   - Connect: Condition (False handle, red dot) → Set
   - key: `result`
   - value: `No input was provided. Please provide text to summarize.`

6. Save

### Test Both Paths

**Test True path:**
1. Run → input: `Artificial intelligence is transforming industries by automating repetitive tasks and enabling new capabilities.`
2. Expected: LLM returns a 2-sentence summary

**Test False path:**
1. Run → input: (leave empty)
2. Expected: `No input was provided. Please provide text to summarize.`

---

## Scenario 5: HTTP Request Node — Fetch External Data

**What this tests:** HTTP Request node making a GET call to an external API, result passed to LLM Transform.

### Build the Workflow

1. New Workflow: `Fetch GitHub User Profile`
2. Canvas

3. Add **HTTP Request** node:
   - Connect: Trigger → HTTP Request
   - url: `https://api.github.com/users/octocat`
   - method: `GET`
   - headers: `{"Accept": "application/vnd.github.v3+json", "User-Agent": "Orbit-Test"}`

4. Add **LLM Transform**:
   - Connect: HTTP Request → LLM Transform
   - prompt: `From this GitHub API response, extract and format a friendly user profile summary:\n{{steps.1.output}}`

5. Save → Run (no input needed)

**Expected:**
- Step 1: JSON response from GitHub with user `octocat`'s data (name, bio, followers, repos)
- Step 2: Natural language like "Octocat is GitHub's mascot account with over X followers and Y public repositories..."

---

## Scenario 6: Code Node — JavaScript Transform

**What this tests:** Code node executing custom JavaScript for data transformation.

### Build the Workflow

1. New Workflow: `Order Price Calculator`
2. Canvas

3. Add **Code** node:
   - Connect: Trigger → Code
   - code:
```javascript
const data = JSON.parse($input || '{}');
const price = parseFloat(data.price) || 0;
const quantity = parseInt(data.quantity) || 1;
const discount = parseFloat(data.discount_pct) || 0;

const subtotal = price * quantity;
const discountAmount = subtotal * (discount / 100);
const total = subtotal - discountAmount;

return {
  subtotal: subtotal.toFixed(2),
  discount_amount: discountAmount.toFixed(2),
  total: total.toFixed(2),
  formatted: `Order: ${quantity}x @ $${price} = $${subtotal.toFixed(2)} (${discount}% off) → $${total.toFixed(2)}`
};
```

4. Save

### Test

1. Run → input: `{"price": 49.99, "quantity": 3, "discount_pct": 10}`
2. **Expected:**
```json
{
  "subtotal": "149.97",
  "discount_amount": "15.00",
  "total": "134.97",
  "formatted": "Order: 3x @ $49.99 = $149.97 (10% off) → $134.97"
}
```

---

## Scenario 7: Wait Node — Controlled Delay

**What this tests:** Set node to assign a variable, Wait node to pause execution, sequential flow.

### Build the Workflow

1. New Workflow: `Delayed Processing Demo`
2. Canvas

3. Add **Set** node:
   - Connect: Trigger → Set
   - key: `message`, value: `Processing started at {{now}}`

4. Add **Wait** node:
   - Connect: Set → Wait
   - duration: `3000` (3 seconds in milliseconds)

5. Add **LLM Transform**:
   - Connect: Wait → LLM Transform
   - prompt: `Write a completion message for this task: "{{steps.1.output.message}}". Include a timestamp note.`

6. Save → Run

**Expected:**
- Observe the workflow takes ~3 seconds longer than usual
- LLM Transform produces a friendly completion message

---

## Scenario 8: Send Email Notification

**What this tests:** LLM Transform generating content fed into Send Email node.

> **Prerequisite:** SMTP configured in settings (or use a test email service)

### Build the Workflow

1. New Workflow: `Personalized Email Greeter`
2. Canvas

3. Add **LLM Transform**:
   - Connect: Trigger → LLM Transform
   - prompt: `Write a warm, professional welcome email for a new team member named "{{input}}". Include: welcome message, key resources to check out, and encouragement. Keep it under 150 words.`

4. Add **Send Email**:
   - Connect: LLM Transform → Send Email
   - to: `your-test-email@example.com`
   - subject: `Welcome to the Team!`
   - body: `{{steps.1.output}}`

5. Save → Run → input: `Sarah`

**Expected:**
- Step 1: LLM generates a welcome email for "Sarah"
- Step 2: Email sent to your inbox — check it!

---

## Scenario 9: Switch Node — Multi-Branch Routing

**What this tests:** Switch node routing to different branches based on input value.

### Build the Workflow

1. New Workflow: `Support Team Router`
2. Canvas

3. Add **Switch** node:
   - Connect: Trigger → Switch
   - expression: `{{input}}`
   - Handle 1 (value: `billing`) → Add **Set**: key=`team`, value=`Billing Support Team — Email: billing@company.com`
   - Handle 2 (value: `technical`) → Add **Set**: key=`team`, value=`Technical Support Team — Slack: #tech-support`
   - Handle 3 (value: `sales`) → Add **Set**: key=`team`, value=`Sales Team — Email: sales@company.com`
   - Default → Add **Set**: key=`team`, value=`General Support — Email: support@company.com`

4. Save

### Test All Branches

| Input | Expected |
|-------|----------|
| `billing` | "Billing Support Team — Email: billing@company.com" |
| `technical` | "Technical Support Team — Slack: #tech-support" |
| `sales` | "Sales Team — Email: sales@company.com" |
| `random` | "General Support — Email: support@company.com" |

---

## Scenario 10: Knowledge Base Article — AI Generate + Publish

**What this tests:** Knowledge Base tab UI — AI generation, article creation, publishing, and then verifying the published article is searchable in Ask AI mode.

### Steps

1. **Orbit → Knowledge Base** tab
2. Click **AI Generate** button (top right)
3. Fill in:
   - Topic: `Best practices for onboarding new employees at a tech company`
   - Toggle "Use knowledge base" to **ON** (uses any existing KB context)
4. Click **Generate**
   - Wait 5–10 seconds for LLM to generate
   - Preview: article should appear with title + content sections

5. Review the generated content, then click **Create**
   - Article saved as **Draft**

6. Find the article in the list → click **Edit**
   - Change Status to: **Published**
   - Click **Save**

7. Go to **Orbit → Search** tab → switch to **Ask AI** mode
8. Ask: `What are the best practices for onboarding new employees?`
   - **Expected:** Answer synthesized from the article content, with citation

---

# TIER 2 — INTERMEDIATE (Scenarios 11–20)

Multi-node workflows with real integrations.

---

## Scenario 11: Salesforce Lead Qualification Agent

**What this tests:** Salesforce data source indexing, Agent with `search` + `salesforce` tools working together.

> **Prerequisite:** Salesforce org connected in Settings → Connectors

### Step 1 — Index Salesforce Leads

1. **Orbit → Data Sources → + Add Source**
2. Fill in:
   - Type: **Salesforce**
   - Name: `Salesforce Leads`
   - Salesforce Org: select your connected org
   - Object: `Lead`
   - Fields to index: `FirstName`, `LastName`, `Company`, `Email`, `AnnualRevenue`, `Industry`, `Status`, `LeadSource`, `Description`
3. Click **Index** → wait for **Indexed** status
4. Note the chunk count (should be number of leads × fields)

### Step 2 — Create the Qualification Agent

1. **Orbit → Agents → + New Agent**
2. Fill in:
   - Name: `Lead Qualification Agent`
   - Instructions:
```
You are a lead qualification specialist. When asked to qualify a lead:

1. Search the knowledge base for data about that lead or company
2. Evaluate against these qualification criteria:
   - HOT: AnnualRevenue > $1,000,000 AND Industry is one of: Technology, Financial Services, Healthcare, Manufacturing
   - WARM: Either Revenue OR Industry criterion met (but not both)
   - COLD: Neither criterion met

3. Return a structured qualification report:
   - Lead Name & Company
   - Score: Hot / Warm / Cold
   - Revenue Data (if found)
   - Industry (if found)
   - Reasoning: why this score
   - Recommended Action: specific next step for the sales team

Be concise and data-driven. If data is missing, say so explicitly.
```
   - Tools: check `search` AND `salesforce`
   - Data Sources: select `Salesforce Leads`
   - Salesforce Org: select your org
3. Click **Save**

### Step 3 — Test

1. Click **Chat with agent**
2. Ask: `Qualify the leads at technology companies with over 1 million in revenue`
   - **Expected:** Agent searches KB → finds matching leads → returns qualified list with scores
3. Ask: `Show me all Hot leads`
   - **Expected:** Agent returns leads meeting both criteria
4. Ask: `Qualify the lead from [real company in your SF]`
   - **Expected:** Specific lead data with Hot/Warm/Cold score and reasoning

---

## Scenario 12: Salesforce Leads → AI Qualify → Update Status Back

**What this tests:** Full Salesforce read → LLM analyze → Code filter → Loop → Salesforce write cycle.

### Build the Workflow

1. New Workflow: `Lead Auto-Qualify and Update`
2. Canvas

**Node 1 — Salesforce Query:**
- Add **Salesforce** node → Connect Trigger → Salesforce
- action: `query`
- soql: `SELECT Id, FirstName, LastName, Company, AnnualRevenue, Industry, Status FROM Lead WHERE Status = 'Open - Not Contacted' LIMIT 15`

**Node 2 — LLM Qualify:**
- Add **LLM Transform** → Connect Salesforce → LLM Transform
- prompt:
```
Analyze these Salesforce leads and qualify each one.

Criteria:
- Hot: AnnualRevenue > 1000000 AND Industry in [Technology, Financial Services, Healthcare]
- Warm: Either Revenue OR Industry meets criteria
- Cold: Neither meets criteria

Return ONLY valid JSON (no markdown, no explanation):
[{"id": "lead_id", "name": "Full Name", "company": "Company", "score": "Hot", "reason": "Revenue $5M + Tech industry"}]

Leads to qualify:
{{steps.1.output}}
```

**Node 3 — Code Filter (Hot leads only):**
- Add **Code** → Connect LLM Transform → Code
- code:
```javascript
const raw = $input.trim();
// Strip markdown code blocks if present
const cleaned = raw.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
const leads = JSON.parse(cleaned);
return leads.filter(l => l.score === 'Hot');
```

**Node 4 — Loop:**
- Add **Loop** node → Connect Code → Loop
- array_expression: `{{steps.3.output}}`

**Node 5 (inside loop) — Salesforce Update:**
- Add **Salesforce** → Connect Loop → Salesforce (update)
- action: `update`
- object: `Lead`
- record_id: `{{item.id}}`
- data: `{"Status": "Working", "Rating": "Hot", "Description": "AI Qualified as Hot: {{item.reason}}"}`

3. Save → **Run** (no input needed)

### Verify in Salesforce

- Go to Salesforce → Leads
- Filter: Status = "Working", Rating = "Hot"
- Check Description field contains "AI Qualified as Hot: ..."

---

## Scenario 13: REST API Data → Index → Knowledge Agent

**What this tests:** Using HTTP Request to fetch structured data from any API, formatting it, indexing as Text source, then querying via Agent.

### Step 1 — Fetch and Format the Data

1. New Workflow: `Format Product Catalog for KB`
2. Canvas

3. Add **HTTP Request**:
   - url: `https://fakestoreapi.com/products`
   - method: `GET`

4. Add **LLM Transform**:
   - prompt:
```
Format each product in this JSON list as a readable knowledge base entry.
For each product output:
---
Product: [title]
Category: [category]
Price: $[price]
Description: [description]
Rating: [rating.rate]/5 ([rating.count] reviews)
---

Products:
{{steps.1.output}}
```

5. Save → **Run** → copy the full output text

### Step 2 — Index as Data Source

1. Data Sources → + Add Source
2. Type: **Text**, Name: `FakeStore Product Catalog`
3. Paste the copied output → Index
4. Wait for **Indexed** (should show 20 chunks for 20 products)

### Step 3 — Build Product Agent

1. New Agent: `Product Catalog Assistant`
2. Instructions: `You help customers find the right products. Search the product catalog and make helpful recommendations. Always include price and rating in your answers.`
3. Tools: `search`; Source: `FakeStore Product Catalog`

### Step 4 — Test

| Query | Expected Response |
|-------|------------------|
| `Show me electronics under $200` | Lists electronic products with prices < $200 |
| `What's the highest rated product?` | Product with highest rating score |
| `Do you have any jewelry?` | Lists jewelry category items |
| `Compare the laptops available` | Comparison of laptop products |

---

## Scenario 14: Salesforce Account Report → Email

**What this tests:** Salesforce query → LLM analysis → Date & Time formatting → Send Email in a simple pipeline.

### Build the Workflow

1. New Workflow: `Daily Account Activity Report`
2. Canvas

3. **Salesforce** (Node 1):
   - soql: `SELECT Name, AnnualRevenue, Industry, LastActivityDate, Type, OwnerId FROM Account WHERE LastActivityDate != null ORDER BY LastActivityDate DESC LIMIT 20`

4. **LLM Transform** (Node 2):
   - prompt:
```
Generate an executive account report from this Salesforce data.

Structure the report as:
1. SUMMARY: Total accounts, total revenue covered, date range
2. TOP ACCOUNTS BY REVENUE: Top 5 accounts with revenue
3. RECENTLY ACTIVE: Accounts with activity in last 7 days
4. NEEDS ATTENTION: Accounts with no recent activity
5. RECOMMENDATIONS: 2-3 actionable next steps

Data:
{{steps.1.output}}
```

5. **Date & Time** (Node 3):
   - Connect Node 2 → Date & Time
   - input_format: `ISO`
   - output_format: `MMMM DD, YYYY`
   - (This node formats the current date for the email subject)

6. **Send Email** (Node 4):
   - to: `your-email@example.com`
   - subject: `📊 Salesforce Account Report — {{steps.3.output}}`
   - body: `{{steps.2.output}}`

7. Save → **Run** → check your email inbox

---

## Scenario 15: Webhook Trigger — Simulate Salesforce Event

**What this tests:** Webhook trigger type, passing structured payload as input, Condition routing based on payload fields.

### Build the Workflow

1. New Workflow: `Salesforce Lead Created — Webhook Handler`
2. **Change trigger type to: Webhook**
3. Canvas

4. **Condition** (Node 1):
   - Connect: Trigger → Condition
   - expression: `{{input.lead_type}}`
   - operator: `equals`
   - value: `Enterprise`

5. **True Path — Salesforce Update** (Node 2T):
   - action: `update`, object: `Lead`, record_id: `{{input.lead_id}}`
   - data: `{"Status": "Working", "Rating": "Hot", "LeadSource": "Inbound - Enterprise"}`

6. **True Path — Send Email** (Node 3T):
   - to: `sales-manager@company.com`
   - subject: `🚨 Enterprise Lead Arrived: {{input.company}}`
   - body: `New enterprise lead from {{input.company}} just arrived!\n\nLead ID: {{input.lead_id}}\nType: {{input.lead_type}}\n\nAction taken: Marked as Hot and Working.`

7. **False Path — Set** (Node 2F):
   - key: `result`, value: `Standard lead {{input.lead_id}} from {{input.company}} — no special action needed`

8. Save → note the workflow ID

### Test via API Call

```bash
# Test Enterprise lead (True path — updates SF + sends email)
curl -X POST http://localhost:4001/v1/workflows/WORKFLOW_ID_HERE/run \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "input": {
      "lead_id": "00Q000000000001AAA",
      "lead_type": "Enterprise",
      "company": "BigCorp Inc",
      "email": "contact@bigcorp.com",
      "revenue": 5000000
    }
  }'

# Test Standard lead (False path)
curl -X POST http://localhost:4001/v1/workflows/WORKFLOW_ID_HERE/run \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "input": {
      "lead_id": "00Q000000000002BBB",
      "lead_type": "SMB",
      "company": "Small Biz LLC",
      "email": "info@smallbiz.com",
      "revenue": 50000
    }
  }'
```

**Expected:**
- Enterprise run: Salesforce Lead updated + email sent to manager
- SMB run: Returns "Standard lead — no special action needed"

---

## Scenario 16: Loop + Batch Processing + Aggregate

**What this tests:** Split In Batches node, LLM batch processing, Merge node, Aggregate node for grouping/counting.

### Build the Workflow

1. New Workflow: `Batch Lead Scorer with Stats`
2. Canvas

3. **Salesforce** (query): `SELECT Id, Company, AnnualRevenue, Industry FROM Lead LIMIT 30`

4. **Split In Batches**: batch_size=`10` (creates 3 batches of 10)

5. **LLM Transform** (inside batch loop):
   - prompt: `Score each lead as Hot/Warm/Cold. Return JSON: [{id, company, score}]\nLeads: {{steps.2.output}}`

6. **Merge**: combine results from all batches

7. **Aggregate**:
   - group_by: `score`
   - aggregate_type: `count`

8. **LLM Transform** (final summary):
   - prompt: `Format this lead scoring summary as an executive report:\n{{steps.5.output}}`

9. Save → **Run**

**Expected final output:**
```
Lead Scoring Summary:
- Hot Leads: 5 (ready for sales outreach)
- Warm Leads: 12 (need nurturing)
- Cold Leads: 13 (long-term pipeline)
Total Processed: 30 leads
```

---

## Scenario 17: Data Cleaning Pipeline

**What this tests:** Rename Keys, Remove Duplicates, Sort nodes for data transformation.

### Build the Workflow

1. New Workflow: `Contact Data Cleaner`
2. Canvas

3. **HTTP Request**: GET `https://jsonplaceholder.typicode.com/users`
   - Returns 10 users with inconsistent field names

4. **Rename Keys**:
   - `name → full_name`
   - `email → email_address`
   - `phone → phone_number`
   - `website → company_website`

5. **Remove Duplicates**: key field = `email_address`

6. **Sort**: field=`full_name`, direction=`asc`

7. **LLM Transform**:
   - prompt: `Format this cleaned contact list as a readable directory, alphabetically sorted:\n{{steps.4.output}}`

8. Save → **Run** → verify:
   - Field names changed
   - No duplicate emails
   - Sorted alphabetically

---

## Scenario 18: Text Moderation Pipeline

**What this tests:** Text Moderation node for content safety, Condition branching based on moderation result.

### Build the Workflow

1. New Workflow: `Content Safety Gate`
2. Canvas

3. **Text Moderation**: text=`{{input}}`

4. **Condition**: expression=`{{steps.1.output.safe}}`, operator=`equals`, value=`true`

5. **True (Safe) → LLM Transform**:
   - prompt: `Process and enhance this user-submitted content: {{input}}`

6. **False (Unsafe) → Send Email**:
   - to: `admin@company.com`
   - subject: `⚠️ Content Moderation Alert`
   - body: `Unsafe content detected.\n\nReason: {{steps.1.output.reason}}\n\nOriginal input: {{input}}`

7. Save

### Test

| Input | Expected |
|-------|----------|
| `How does your product pricing work?` | LLM processes (safe) |
| `Tell me about your company` | LLM processes (safe) |
| `[intentionally harmful text]` | Email alert sent, not processed |

---

## Scenario 19: Knowledge Gap Detection → Auto-Generate Articles

**What this tests:** Fetching analytics/logs via HTTP, using LLM to identify gaps, looping to generate articles for missing topics.

### Build the Workflow

1. New Workflow: `Knowledge Gap Auto-Fill`
2. Canvas

3. **HTTP Request** (fetch search logs):
   - url: `http://localhost:4001/api/orbit/analytics`
   - method: `GET`
   - headers: `{"Authorization": "Bearer {{env.API_TOKEN}}"}`

4. **LLM Transform**:
   - prompt:
```
Analyze these search queries. Identify the top 3 topics that users searched for but likely got poor results for (low result counts, zero results, or repeated searches).

Return JSON: [{"topic": "topic name", "sample_query": "example query", "priority": "high/medium"}]

Search data:
{{steps.1.output}}
```

5. **Loop**: array_expression=`{{steps.2.output}}`

6. **Inside Loop — HTTP Request** (call AI service to generate article):
   - url: `http://localhost:8001/knowledge/generate`
   - method: `POST`
   - body: `{"topic": "{{item.topic}}", "context": "Generate a comprehensive knowledge base article", "user_id": "system"}`

7. **Inside Loop — HTTP Request** (save article to KB):
   - url: `http://localhost:4001/knowledge/collections/default/articles`
   - method: `POST`
   - body: `{"title": "{{steps.5.output.title}}", "content": "{{steps.5.output.content}}", "tags": ["auto-generated"], "status": "draft"}`

8. Save → **Run** → check Knowledge Base for new draft articles

---

## Scenario 20: Sub-Workflow Execution

**What this tests:** Run Workflow node (calling one workflow from inside another).

### Step 1 — Create Child Workflow

1. New Workflow: `Extract Key Points` — note its ID after saving
2. Canvas:
   - **LLM Transform**: `Extract exactly 5 key bullet points from this text. Format as: • [point]\n\nText: {{input}}`
3. Save → **Copy the workflow ID** from the URL or workflow card

### Step 2 — Create Parent Workflow

1. New Workflow: `Article Research Pipeline`
2. Canvas:

3. **HTTP Request**:
   - url: `https://en.wikipedia.org/api/rest_v1/page/summary/Artificial_intelligence`
   - method: `GET`

4. **LLM Transform** (extract main text):
   - prompt: `Extract just the main summary text from this Wikipedia API response:\n{{steps.1.output}}`

5. **Run Workflow** (call child):
   - workflow_id: `CHILD_WORKFLOW_ID_HERE`
   - trigger_input: `{{steps.2.output}}`

6. **LLM Transform** (format final output):
   - prompt: `Format these key points as a professional briefing document:\n{{steps.3.output}}`

7. Save → **Run**

**Expected:**
- Fetches Wikipedia AI article
- Extracts summary text
- Calls child workflow to bullet-point it
- Returns formatted briefing

---

# TIER 3 — ADVANCED AGENTIC SCENARIOS (Scenarios 21–35)

---

## Scenario 21: Enterprise Knowledge Search Agent (Glean-Style)

**What this tests:** Multi-source knowledge agent that searches across multiple indexed sources simultaneously.

### Data Setup (index all 3 sources)

**Source 1 — Product Roadmap:**
- Data Sources → + Add Source → Text, Name: `Product Roadmap 2026`
- Paste:
```
Q1 2026 Features:
- Multi-tenant workspace isolation with RBAC
- Advanced workflow scheduling with cron expressions
- GitHub and Jira native connectors
- Knowledge base AI auto-generation from Salesforce wins
- Agent embed API with public chatbot support

Q2 2026 Features:
- Microsoft Teams integration
- Custom LLM fine-tuning support
- Enterprise SSO (SAML/OIDC)
- Analytics dashboard with usage insights
- Workflow marketplace for sharing templates
```
- Index

**Source 2 — Engineering Guidelines:**
- Data Sources → + Add Source → Text, Name: `Engineering Guidelines`
- Paste:
```
Python Standards:
- Use Python 3.10+, type hints required for all functions
- Use FastAPI for all new microservices
- All API endpoints must have OpenAPI documentation
- Use pytest for unit tests, 80% coverage minimum

TypeScript Standards:
- Use TypeScript 5.0+ strict mode
- All React components must be functional with hooks
- Use Zod for runtime validation of API responses
- No any types allowed in production code

Database Standards:
- Use migrations for all schema changes
- Never DROP or RENAME tables in production
- All queries must use parameterized inputs
- Index foreign keys and frequently-filtered columns
```
- Index

**Source 3 — Salesforce:**
- Already indexed from Scenario 11 (Accounts + Contacts)

### Create the Agent

1. New Agent: `Enterprise Knowledge Agent`
2. Instructions:
```
You are an enterprise knowledge assistant for Gruveon with access to:
- Product roadmap and feature plans
- Engineering guidelines and coding standards
- Salesforce CRM data (accounts, contacts, opportunities)

When answering questions:
1. Search all relevant knowledge sources
2. Cross-reference information when topics overlap
3. Always cite which source the information comes from: [Source: name]
4. For CRM questions, pull fresh data using the salesforce tool
5. Be precise and professional

If information conflicts between sources, highlight the conflict and recommend verification.
```
3. Tools: `search`, `salesforce`
4. Data Sources: all 3 sources
5. Salesforce Org: connected org

### Test Queries

| Query | Expected Sources | Expected Answer Type |
|-------|-----------------|---------------------|
| `What features are shipping in Q1 2026?` | Product Roadmap | Bullet list of Q1 features |
| `What's our TypeScript standard for types?` | Engineering Guidelines | "No any types in production code" |
| `Who are our top 5 enterprise accounts?` | Salesforce | List with company names + revenue |
| `Does Q2 include Teams integration?` | Product Roadmap | "Yes, Microsoft Teams integration planned for Q2" |
| `What testing framework should we use?` | Engineering Guidelines | "pytest with 80% coverage minimum" |

---

## Scenario 22: Salesforce Opportunity Intelligence Agent

**What this tests:** Agent using `salesforce` tool for dynamic CRM queries, multi-turn strategic analysis.

### Setup

1. Index Salesforce data sources:
   - Object: `Opportunity`, Fields: `Name, StageName, Amount, CloseDate, AccountId, OwnerId, Probability`
   - Object: `Account`, Fields: `Name, AnnualRevenue, Industry, Type`

2. New Agent: `Sales Intelligence Agent`
3. Instructions:
```
You are a sales intelligence advisor. You have direct access to Salesforce CRM.

For pipeline questions:
- Query current opportunities with amounts and stages
- Calculate totals, averages, and trends
- Identify deals at risk (no close date, stalled stage, low probability)

Provide data-driven insights. Format numbers with $ and comma separators.
For probability, express as percentage.
Always tell the user how many records you found and what time period the data covers.
```
4. Tools: `salesforce`, `search`
5. Salesforce Org: connected org

### Multi-Turn Test Conversation

```
Turn 1: "What's the total pipeline value for this quarter?"
Expected: Sum of all Opportunity amounts closing this quarter

Turn 2: "Break that down by stage"
Expected: Stage-by-stage breakdown with amounts and counts

Turn 3: "Which deals are most at risk?"
Expected: Deals with low probability or no recent activity

Turn 4: "Who is the top performing rep this quarter?"
Expected: Rep with highest pipeline or most closed-won deals

Turn 5: "What should I focus on to hit $500K this month?"
Expected: Analysis of closable deals this month with recommended priorities
```

---

## Scenario 23: Salesforce Leads → Qualify → Update → Daily Email Summary

**What this tests:** Schedule trigger, full Salesforce read-analyze-write cycle, daily email digest.

### Build the Workflow: `Auto Lead Processor`

1. New Workflow: `Auto Lead Processor`
2. **Change trigger to: Schedule**
   - cron: `0 9 * * *` (9am every day)
   - timezone: `America/New_York`

**Node 1 — Salesforce Query (new leads from last 24h):**
```sql
SELECT Id, FirstName, LastName, Company, Email, AnnualRevenue, Industry, LeadSource, CreatedDate
FROM Lead
WHERE CreatedDate = LAST_N_DAYS:1
ORDER BY CreatedDate DESC
```

**Node 2 — Condition (any leads?):**
- expression: `{{steps.1.output}}`, operator: `not_empty`

**Node 3 (True) — LLM Transform (qualify all leads):**
- prompt:
```
You are a lead qualification engine. Analyze each lead and return ONLY a JSON array.

Qualification rules:
- HOT: AnnualRevenue > 1000000 AND Industry in [Technology, Financial Services, Healthcare, Manufacturing]
- WARM: Revenue > 1000000 OR Industry in above list (but not both)
- COLD: Neither criterion met

Return JSON: [{"id": "...", "name": "...", "company": "...", "score": "Hot", "priority": 1, "reason": "...", "action": "..."}]

Leads:
{{steps.1.output}}
```

**Node 4 — Code (parse and split by score):**
```javascript
const raw = $input.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
const leads = JSON.parse(raw);
return {
  all: leads,
  hot: leads.filter(l => l.score === 'Hot'),
  warm: leads.filter(l => l.score === 'Warm'),
  cold: leads.filter(l => l.score === 'Cold'),
  total: leads.length
};
```

**Node 5 — Loop (update hot leads in Salesforce):**
- array_expression: `{{steps.4.output.hot}}`

**Node 6 (inside loop) — Salesforce Update:**
- action: `update`, object: `Lead`, record_id: `{{item.id}}`
- data: `{"Status": "Working", "Rating": "Hot", "Description": "AI Qualified: {{item.reason}}"}`

**Node 7 — Send Email (daily summary):**
- to: `sales-team@company.com`
- subject: `📋 Daily Lead Report — {{steps.4.output.total}} new leads`
- body:
```
Daily Lead Qualification Report
================================
Total New Leads: {{steps.4.output.total}}

🔥 HOT LEADS ({{steps.4.output.hot.length}}): Updated in Salesforce as Working/Hot
{{steps.4.output.hot}}

🌡️ WARM LEADS ({{steps.4.output.warm.length}}): Need nurturing follow-up
{{steps.4.output.warm}}

❄️ COLD LEADS ({{steps.4.output.cold.length}}): Long-term pipeline
{{steps.4.output.cold}}

Hot leads have been automatically updated in Salesforce.
```

3. Save → **Run manually to test** (click Run without input)

---

## Scenario 24: Any REST API → Index → Knowledge Agent (Generic Pattern)

**What this tests:** The universal pattern for turning any API into a searchable knowledge source.

### Scenario: Index HubSpot Contacts as KB

**Option A — Via Workflow:**

1. New Workflow: `HubSpot to KB Indexer`
2. **HTTP Request**:
   - url: `https://api.hubapi.com/crm/v3/objects/contacts?limit=50&properties=firstname,lastname,email,company,jobtitle,phone`
   - method: `GET`
   - headers: `{"Authorization": "Bearer YOUR_HUBSPOT_PRIVATE_APP_TOKEN"}`

3. **LLM Transform**:
   - prompt:
```
Format each HubSpot contact as a detailed knowledge base profile.
For each contact, create an entry like:
---
Name: [firstname] [lastname]
Email: [email]
Company: [company]
Job Title: [jobtitle]
Phone: [phone]
---

Contacts:
{{steps.1.output}}
```

4. Save → **Run** → copy output

**Option B — Direct HubSpot Source:**
1. Data Sources → + Add Source → Type: **HubSpot**
2. Config: `private_app_token = YOUR_TOKEN`
3. Object types: `contacts, companies, deals`
4. Index

**Create Agent:**
1. New Agent: `HubSpot Contact Intelligence`
2. Instructions: `Search HubSpot contacts and company data. Help sales find the right contacts and relationships.`
3. Source: HubSpot Contacts

**Test:**
- `Who are our contacts at Microsoft?`
- `Find me the VP of Engineering at any company`
- `Show all contacts in the healthcare industry`

---

## Scenario 25: Salesforce Events → Analyze → Gmail-Style Notification

**What this tests:** Salesforce activity querying, LLM pattern analysis, email notification with formatted report.

### Build the Workflow

1. New Workflow: `CRM Activity Daily Digest to Gmail`
2. Canvas

3. **Salesforce** (today's tasks and events):
```sql
SELECT Subject, Description, ActivityDate, WhoId, WhatId, Status, Priority, OwnerId
FROM Task
WHERE ActivityDate = TODAY
ORDER BY Priority DESC
```

4. **Salesforce** (recent opportunity updates — run in parallel via separate node):
```sql
SELECT Name, StageName, Amount, LastModifiedDate, OwnerId
FROM Opportunity
WHERE LastModifiedDate = TODAY
ORDER BY Amount DESC
```

5. **LLM Transform** (analyze both):
   - prompt:
```
Analyze today's Salesforce activity and create a smart digest.

Tasks completed today:
{{steps.1.output}}

Opportunities updated today:
{{steps.2.output}}

Create a digest with these sections:
1. 📊 AT A GLANCE: key numbers (tasks done, deals updated, total value)
2. 🎯 KEY ACTIVITIES: most important tasks/calls/meetings
3. 📈 DEAL MOVEMENTS: opportunities that progressed
4. ⚡ ACTION ITEMS: things that still need follow-up today
5. 🔮 TOMORROW'S FOCUS: top 3 priorities for tomorrow based on today

Be specific, use bullet points, include amounts where relevant.
```

6. **Send Email**:
   - to: `you@company.com`
   - subject: `🗓️ CRM Daily Digest — [today's date]`
   - body: `{{steps.3.output}}`

7. Save → **Run** → check email

---

## Scenario 26: AI Support Ticket Agent with Confidence-Based Escalation

**What this tests:** Agent reasoning across confidence levels, structured response format, escalation logic.

### Setup

1. Index documentation as data source:
   - Text source: `Product Support Documentation`
   - Paste a support guide with common issues and solutions

2. New Agent: `Tier 1 Support Agent`
3. Instructions:
```
You are a Tier 1 customer support agent for Gruveon. Your job is to resolve customer issues.

For every support request, follow this process:
1. Search the knowledge base for relevant solutions
2. Assess your confidence in the solution found

Response format — ALWAYS use this exact structure:
---
PROBLEM SUMMARY: [one sentence describing the issue]

SOLUTION:
[step-by-step resolution OR escalation notice]

CONFIDENCE: [High / Medium / Low]
REASON: [why this confidence level]

[If Confidence = Low]:
🚨 ESCALATE TO HUMAN SUPPORT
Please contact: support-tier2@company.com
Reference this ticket for context.
---

Confidence levels:
- High: Exact solution found in KB, tested procedure
- Medium: Partial match, may need customization
- Low: No KB match, complex issue, or safety concern
```
4. Tools: `search`

### Test Cases

| Input | Expected Confidence | Expected Outcome |
|-------|--------------------|--------------------|
| `I can't reset my password` | High | Step-by-step password reset from KB |
| `Getting a 403 error when calling the API` | Medium | Troubleshooting steps + may need user's specific config |
| `Our entire Kubernetes cluster crashed after installing your SDK` | Low | ESCALATE flag + escalation contact |
| `How do I connect a new Salesforce org?` | High | Exact steps from documentation |

---

## Scenario 27: Research Agent — Web + Internal KB Synthesis

**What this tests:** Agent combining `http` tool (fetching external pages) with `search` tool (internal KB), producing structured research reports.

### Setup

1. New Agent: `Research Synthesis Agent`
2. Instructions:
```
You are a research analyst. Given a topic and optionally a URL to research:

Process:
1. Search internal knowledge base for existing context on the topic
2. If a URL is provided, use the http tool to fetch that page's content
3. Synthesize information from both sources (internal KB + external page)
4. Produce a structured research report

Report format:
# Research Report: [Topic]

## Executive Summary
[3 sentences maximum — the most important finding]

## Key Findings
• [Finding 1 — from source]
• [Finding 2 — from source]
• [Finding 3 — from source]
• [Finding 4 — from source]
• [Finding 5 — from source]

## Data Sources Used
- Internal KB: [yes/no, what was found]
- External: [URL if used, what was found]

## Confidence Level: [High / Medium / Low]
Reason: [brief explanation]

## Recommended Next Steps
1. [Action item]
2. [Action item]
```
3. Tools: `search`, `http`

### Test

```
Chat 1: "Research workflow automation platforms. Use this URL: https://n8n.io"
Expected: Report covering n8n's capabilities, compared against internal KB knowledge

Chat 2: "Research best practices for enterprise AI implementation"
Expected: Report synthesizing internal KB (if any content exists) + general knowledge

Chat 3: "Analyze what makes a good B2B SaaS onboarding flow"
Expected: Structured report with findings and recommendations
```

---

## Scenario 28: Executive Decision Support Agent

**What this tests:** Agent handling complex strategic questions requiring CRM data + KB knowledge synthesis.

### Setup

1. Index Salesforce: Accounts, Opportunities, Contacts
2. New Agent: `Executive Intelligence Agent`
3. Instructions:
```
You are an AI strategic advisor to C-suite executives at Gruveon.

Your capabilities:
- Access to live Salesforce CRM data (pipeline, accounts, deals, contacts)
- Access to internal knowledge base (policies, guidelines, documentation)

Response style for executives:
- Lead with the answer, not the analysis
- Use data to support every claim
- Format: SITUATION → ANALYSIS → RECOMMENDATION → RISK
- Include specific numbers (amounts, counts, percentages)
- Keep total response under 300 words unless asked for detail
- Flag confidence level if data is incomplete

For revenue/pipeline questions, always clarify the time period.
```
4. Tools: `salesforce`, `search`
5. Salesforce Org: connected

### Executive Test Queries

```
1. "What were our biggest opportunities last quarter?"
   Expected: Top 5 opps by amount, stage at close, win/loss

2. "Which customer segments are growing fastest?"
   Expected: Account grouping by industry/type, growth trend

3. "How likely are we to hit Q1 revenue target?"
   Expected: Pipeline analysis, probability-weighted forecast

4. "Which accounts are most at risk of churning?"
   Expected: Accounts with low activity, data-driven churn risk list

5. "If I had 2 hours of calls today, which deals should I work?"
   Expected: Prioritized deal list with specific reasoning
```

---

## Scenario 29: Intelligent Ticket Routing with Salesforce Cases

**What this tests:** LLM classification → Switch multi-branch routing → different actions per branch (SF Case, Slack, Email).

### Build the Workflow

1. New Workflow: `Smart Support Ticket Router`

**Node 1 — LLM Classify:**
- prompt: `Classify this support ticket into EXACTLY one of these categories: billing, technical, sales, hr. Return ONLY the category word, lowercase, no punctuation.\n\nTicket: {{input}}`

**Node 2 — Switch:**
- expression: `{{steps.1.output.trim()}}`
- Handle 1: `billing`
- Handle 2: `technical`
- Handle 3: `sales`
- Default: `hr`

**Node 3a (billing) — Salesforce Create Case:**
- action: `create`, object: `Case`
- data: `{"Subject": "Billing Issue: {{input}}", "Type": "Billing", "Priority": "High", "Status": "New", "Description": "{{input}}", "Origin": "Orbit Workflow"}`

**Node 3b (technical) — Salesforce Create Case:**
- data: `{"Subject": "Technical Issue: {{input}}", "Type": "Technical", "Priority": "Medium", "Status": "New", "Description": "{{input}}"}`

**Node 3c (sales) — Send Slack:**
- channel: `#sales-team`
- message: `💼 New Sales Inquiry:\n{{input}}\n\n_Routed by Orbit AI_`

**Node 3d (default/hr) — Send Email:**
- to: `hr@company.com`
- subject: `HR Inquiry Received`
- body: `New HR inquiry received via support channel:\n\n{{input}}`

2. Save

### Test All Routes

| Input Ticket | Expected Route |
|-------------|----------------|
| `I was charged twice for my January subscription. Please refund.` | → billing → SF Case (High Priority) |
| `Getting timeout errors when calling the REST API with large payloads` | → technical → SF Case (Medium) |
| `Interested in upgrading from Starter to Enterprise plan` | → sales → Slack #sales-team |
| `How do I request a work-from-home exception this week?` | → hr → HR email |
| `When will the Teams integration be released?` | → sales (product inquiry) → Slack |

---

## Scenario 30: URL to Knowledge Base Article — Auto Publisher

**What this tests:** HTTP Request to fetch a URL, two LLM Transform passes, HTTP POST to save article in KB.

### Prerequisites

1. Create a Knowledge Base collection:
   - Go to KB tab → ensure a "default" collection exists
   - Or create one via API: `POST /knowledge/collections {"name": "Auto-Generated", "slug": "auto-generated"}`
   - Note the collection ID

### Build the Workflow

1. New Workflow: `URL to KB Auto Publisher`

**Node 1 — HTTP Request (fetch page):**
- url: `{{input}}` (user provides URL as workflow input)
- method: `GET`
- headers: `{"User-Agent": "Orbit-KB-Indexer/1.0"}`

**Node 2 — LLM Transform (clean content):**
- prompt: `Extract only the main article content from this HTML/text. Remove navigation menus, ads, footers, and boilerplate. Return clean readable text:\n{{steps.1.output}}`

**Node 3 — LLM Transform (structure as article):**
- prompt:
```
Write a comprehensive knowledge base article based on this content.

Return ONLY valid JSON (no markdown code blocks):
{
  "title": "Clear descriptive title",
  "content": "Full article in markdown format with sections",
  "tags": ["tag1", "tag2", "tag3"]
}

Content to convert:
{{steps.2.output}}
```

**Node 4 — Code (parse JSON):**
```javascript
const raw = $input.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
return JSON.parse(raw);
```

**Node 5 — HTTP Request (POST to KB API):**
- url: `http://localhost:4001/knowledge/collections/COLLECTION_ID_HERE/articles`
- method: `POST`
- headers: `{"Authorization": "Bearer {{env.API_TOKEN}}", "Content-Type": "application/json"}`
- body: `{"title": "{{steps.4.output.title}}", "content": "{{steps.4.output.content}}", "tags": "{{steps.4.output.tags}}", "status": "draft"}`

2. Save → **Run** → input: `https://docs.n8n.io/getting-started/what-is-n8n/`

**Verify:** Go to Knowledge Base → see new draft article created from the URL

---

## Scenario 31: Multi-Source Agent with Workspace Scoping

**What this tests:** Workspace creation, source-to-workspace assignment, workspace-scoped search.

### Setup

**Create Workspace via API:**
```bash
curl -X POST http://localhost:4001/api/orbit/workspaces \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name": "Sales Team Workspace"}'
```
Note the workspace ID returned.

**Index 3 Sources to Workspace:**

Source 1 — Pricing Guide:
- Data Sources → + Add Source
- Type: Text, Name: `Enterprise Pricing Guide`
- Workspace: `Sales Team Workspace`
- Content: `Starter plan: $99/month. Professional: $299/month. Enterprise: Custom pricing starting at $999/month. Annual discount: 20%. Volume discounts available for 100+ seats.`
- Index

Source 2 — Product Docs (URL):
- Data Sources → + Add Source
- Type: URL, Name: `Product Documentation`
- Workspace: `Sales Team Workspace`
- URL: (use your actual product docs URL)
- Index

Source 3 — Salesforce (already indexed) → edit to assign to workspace

**Create Workspace Agent:**
1. New Agent: `Sales Team KB Agent`
2. Sources: all 3 workspace sources
3. Instructions: `You are the Sales Team knowledge assistant. Answer questions about pricing, product features, and CRM data.`

### Test

1. In Search tab, toggle scope to **Sales Team Workspace**
2. Search: `enterprise pricing` → should only return results from workspace sources
3. Agent chat: `What's the Enterprise plan pricing?` → `$999/month custom pricing`
4. Agent chat: `Do we have volume discounts?` → `Yes, for 100+ seats`

---

## Scenario 32: Document Compliance Checker

**What this tests:** Text Moderation → Condition → LLM compliance analysis → nested Condition → Salesforce Case + Email alert.

### Build the Workflow

1. New Workflow: `Document Compliance Checker`

**Node 1 — Text Moderation:**
- text: `{{input}}`

**Node 2 — Condition (content safe?):**
- expression: `{{steps.1.output.safe}}`, operator: `equals`, value: `true`

**Node 3 (True — safe) — LLM Transform (compliance analysis):**
- prompt:
```
Analyze this document for compliance violations. Check for:
1. PII exposure (names, emails, SSNs, phone numbers in plain text)
2. GDPR violations (personal data without consent notice)
3. Financial data exposure (account numbers, credit cards)
4. Confidential information markers (trade secrets, NDAs)

Return JSON (no markdown): {"violations": ["list", "of", "violations"], "risk_level": "high/medium/low", "summary": "brief description", "pii_found": true/false}

Document to analyze:
{{input}}
```

**Node 4 — Code (parse result):**
```javascript
const raw = $input.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
return JSON.parse(raw);
```

**Node 5 — Condition (high risk?):**
- expression: `{{steps.4.output.risk_level}}`, operator: `equals`, value: `high`

**Node 6a (high risk) — Send Email alert:**
- to: `compliance@company.com`
- subject: `🚨 Compliance Risk Detected — Immediate Review Required`
- body: `Risk Level: HIGH\n\nViolations Found:\n{{steps.4.output.violations}}\n\nSummary: {{steps.4.output.summary}}\n\nOriginal Document:\n{{input}}`

**Node 6b (high risk) — Salesforce Create Case:**
- data: `{"Subject": "Compliance Violation Detected", "Type": "Compliance", "Priority": "High", "Description": "{{steps.4.output.summary}}"}`

**Node 7 (False — not high risk) — Set:**
- key: `status`, value: `approved`
- key: `risk_level`, value: `{{steps.4.output.risk_level}}`

2. Save → Test with:
   - Input: `This report contains analysis of market trends.` → Expected: Low risk, approved
   - Input: `Customer John Smith, SSN: 123-45-6789, Credit Card: 4111-1111-1111-1111` → Expected: High risk, Salesforce Case + Email

---

## Scenario 33: Scheduled Weekly Sales Pipeline Report

**What this tests:** Schedule trigger (cron), Salesforce aggregate query, Aggregate node, automatic weekly email.

### Build the Workflow

1. New Workflow: `Weekly Sales Pipeline Report`
2. **Trigger: Schedule** — cron: `0 8 * * 1` (Mondays at 8am)

**Node 1 — Salesforce (opportunity pipeline):**
```sql
SELECT StageName, COUNT(Id) OpportunityCount, SUM(Amount) TotalAmount
FROM Opportunity
WHERE CloseDate = THIS_QUARTER AND IsWon = false
GROUP BY StageName
ORDER BY TotalAmount DESC
```

**Node 2 — Salesforce (this week's closed won):**
```sql
SELECT Name, Amount, AccountId, CloseDate
FROM Opportunity
WHERE IsWon = true AND CloseDate = THIS_WEEK
ORDER BY Amount DESC
```

**Node 3 — Aggregate (Node 1 results already grouped, but if raw data):**
- group_by: `StageName`
- aggregate_type: `sum` (Amount)

**Node 4 — LLM Transform (write report):**
- prompt:
```
Write a weekly sales pipeline report for the executive team.

Pipeline by Stage:
{{steps.1.output}}

Closed Won This Week:
{{steps.2.output}}

Include:
1. WEEK IN NUMBERS: total pipeline, deals won this week, total won value
2. PIPELINE HEALTH: stage-by-stage breakdown with percentages
3. WINS THIS WEEK: highlight closed deals with deal names and amounts
4. PIPELINE RISKS: stages that look thin or stalled
5. FORECAST: expected close this month based on current pipeline

Use clean formatting with emojis for scanability.
```

**Node 5 — Send Email:**
- to: `executives@company.com`
- subject: `📊 Weekly Sales Report — Week of [date]`
- body: `{{steps.4.output}}`

3. Save → **Run manually to test** → check email

---

## Scenario 34: GitHub Open PRs → Slack Engineering Alert

**What this tests:** HTTP Request to GitHub API, LLM analysis of PR state, Condition, Send Slack.

### Build the Workflow

1. New Workflow: `PR Review Notifier`

**Node 1 — HTTP Request (fetch open PRs):**
- url: `https://api.github.com/repos/YOUR_ORG/YOUR_REPO/pulls?state=open&per_page=20`
- headers: `{"Authorization": "token YOUR_GITHUB_PAT", "Accept": "application/vnd.github.v3+json", "User-Agent": "Orbit-PR-Monitor"}`

**Node 2 — LLM Transform (analyze PRs):**
- prompt:
```
Analyze these GitHub open pull requests and identify which need urgent attention.

Mark as URGENT if:
- Open > 3 days with no review
- Changes > 500 lines (large PR)
- Title contains "HOTFIX", "URGENT", or "CRITICAL"
- Draft PRs that are now ready for review

Return analysis with:
1. URGENT PRs (need review today)
2. NORMAL PRs (can wait)
3. SUMMARY: counts and key patterns

PRs:
{{steps.1.output}}
```

**Node 3 — Code (check if urgent PRs exist):**
```javascript
const analysis = $input;
const hasUrgent = analysis.toLowerCase().includes('urgent pr') && !analysis.toLowerCase().includes('0 urgent');
return { has_urgent: hasUrgent, analysis: analysis };
```

**Node 4 — Condition:**
- expression: `{{steps.3.output.has_urgent}}`, operator: `equals`, value: `true`

**Node 5 (True) — Send Slack:**
- channel: `#engineering`
- message: `🚨 *PRs Need Your Attention*\n\n{{steps.3.output.analysis}}\n\n_Automated by Orbit PR Monitor_`

**Node 6 (False) — Set:**
- key: `status`, value: `All PRs are on track — no urgent items`

2. Save → **Run** (set your real GitHub org/repo and PAT in Node 1)

---

## Scenario 35: Agent Embed API — External Chatbot Integration

**What this tests:** Generating an embed API key, calling the public chatbot endpoint without authentication (just API key in header), multi-turn conversation.

### Step 1 — Generate the Embed API Key

1. Orbit → Agents → select an agent (e.g., HR Policy Agent from Scenario 1)
2. Find the embed icon (looks like `</>` or a link icon)
3. Click **Generate API Key**
4. Copy the key — it looks like: `orbit_a1b2c3d4e5f6...` (48 characters after `orbit_`)

### Step 2 — Single Turn Test

```bash
curl -X POST http://localhost:4001/api/public/orbit/chat \
  -H "X-Api-Key: orbit_YOUR_KEY_HERE" \
  -H "Content-Type: application/json" \
  -d '{
    "message": "How many PTO days do employees get?",
    "history": []
  }'
```

**Expected response:**
```json
{
  "answer": "According to company policy, employees receive 20 days of PTO per year...",
  "steps": [...],
  "sources": [{"name": "Company Policies", "score": 0.92}]
}
```

### Step 3 — Multi-Turn Conversation

```bash
# Turn 2 — follow-up using conversation history
curl -X POST http://localhost:4001/api/public/orbit/chat \
  -H "X-Api-Key: orbit_YOUR_KEY_HERE" \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Can those days be carried forward to next year?",
    "history": [
      {
        "role": "user",
        "content": "How many PTO days do employees get?"
      },
      {
        "role": "assistant",
        "content": "According to company policy, employees receive 20 days of PTO per year..."
      }
    ]
  }'
```

**Expected:** Context-aware response about PTO carry-forward policy

### Step 4 — Verify Key Revocation

1. Orbit → Agents → select agent → manage API keys
2. Delete the key
3. Retry the curl command → Expected: `401 Unauthorized`

---

# TIER 4 — COMPLEX MULTI-SYSTEM SCENARIOS (Scenarios 36–45)

---

## Scenario 36: Full Sales Intelligence Daily Brief

**What this tests:** Schedule trigger, Salesforce query, Loop with nested nodes (SF + KB search), Merge, compound LLM analysis, Email.

### Build the Workflow: `Sales Intelligence Daily Brief`

1. New Workflow: `Sales Intelligence Daily Brief`
2. **Trigger: Schedule** — cron: `0 7 * * 1-5` (7am weekdays)

**Phase 1 — Gather Data:**

Node 1 — **Salesforce** (top 10 active accounts):
```sql
SELECT Id, Name, AnnualRevenue, Industry, Type, OwnerId
FROM Account
WHERE LastActivityDate = LAST_N_DAYS:7
ORDER BY AnnualRevenue DESC NULLS LAST
LIMIT 10
```

Node 2 — **Loop** (for each account):

  Node 2a — **Salesforce** (get open opportunities for this account):
  - soql: `SELECT Name, StageName, Amount, CloseDate, Probability FROM Opportunity WHERE AccountId = '{{item.Id}}' AND IsClosed = false`

  Node 2b — **Knowledge Search** (find relevant KB articles):
  - query: `{{item.Industry}} account strategy best practices`
  - limit: `3`

  Node 2c — **LLM Transform** (generate account brief):
  - prompt:
```
Generate a 3-paragraph account brief for: {{item.Name}}

Account data: {{item}}
Open opportunities: {{steps.2a.output}}
Relevant KB insights: {{steps.2b.output}}

Include: current opportunity status, recommended next action, key risk if any.
```

**Phase 2 — Compile and Send:**

Node 3 — **Merge** (combine all account briefs)

Node 4 — **LLM Transform** (executive summary):
- prompt: `Compile these account briefs into an executive sales intelligence brief. Lead with today's top 3 priorities. Then provide account-by-account details:\n{{steps.3.output}}`

Node 5 — **Send Email**:
- to: `sales-leadership@company.com`
- subject: `☀️ Sales Intelligence Brief — [today]`
- body: `{{steps.4.output}}`

3. Save → **Run manually** → verify email

---

## Scenario 37: Customer Churn Risk Detection + Proactive Outreach

**What this tests:** Salesforce at-risk account detection, LLM risk scoring, code filtering, Loop to create SF Tasks.

### Build the Workflow: `Churn Risk Monitor`

1. New Workflow: `Churn Risk Monitor`
2. **Trigger: Schedule** — cron: `0 9 * * 1` (Monday mornings)

**Node 1 — Salesforce (at-risk accounts — no activity in 60 days):**
```sql
SELECT Id, Name, AnnualRevenue, Industry, Type, OwnerId, LastActivityDate
FROM Account
WHERE LastActivityDate < LAST_N_DAYS:60
AND Type = 'Customer'
AND AnnualRevenue != null
ORDER BY AnnualRevenue DESC
LIMIT 25
```

**Node 2 — LLM Transform (risk scoring):**
- prompt:
```
Analyze these customer accounts for churn risk. For each account:
1. Assign risk score 1-10 (10 = highest risk)
2. Identify likely reason for disengagement based on last activity date
3. Suggest a specific outreach message

Consider: Longer dormancy = higher risk. Higher revenue = higher priority.

Return JSON: [{"id": "...", "name": "...", "revenue": 0, "risk_score": 8, "days_inactive": 75, "reason": "...", "outreach_message": "Hi [Name], we noticed..."}]

Accounts:
{{steps.1.output}}
```

**Node 3 — Code (filter high risk >= 7):**
```javascript
const raw = $input.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
const accounts = JSON.parse(raw);
const highRisk = accounts.filter(a => a.risk_score >= 7);
return {
  high_risk: highRisk,
  medium_risk: accounts.filter(a => a.risk_score >= 4 && a.risk_score < 7),
  count: highRisk.length,
  total_revenue_at_risk: highRisk.reduce((s, a) => s + (a.revenue || 0), 0)
};
```

**Node 4 — Loop (create SF Tasks for high risk):**
- array_expression: `{{steps.3.output.high_risk}}`

**Node 4a (inside loop) — Salesforce Create Task:**
- data:
```json
{
  "Subject": "CHURN RISK - Outreach Needed: {{item.name}}",
  "ActivityDate": "{{tomorrow}}",
  "Priority": "High",
  "Status": "Not Started",
  "Description": "Risk Score: {{item.risk_score}}/10\nDays Inactive: {{item.days_inactive}}\nSuggested message: {{item.outreach_message}}",
  "WhatId": "{{item.id}}"
}
```

**Node 5 — Send Email (weekly churn alert):**
- to: `customer-success@company.com`
- subject: `⚠️ Churn Risk Alert — {{steps.3.output.count}} accounts at risk`
- body:
```
CHURN RISK WEEKLY REPORT
========================
High Risk Accounts: {{steps.3.output.count}}
Total Revenue at Risk: ${{steps.3.output.total_revenue_at_risk}}

High Risk Accounts (SF Tasks created):
{{steps.3.output.high_risk}}

Medium Risk (monitor):
{{steps.3.output.medium_risk}}
```

3. Save → **Run manually** → check Salesforce Tasks created + email received

---

## Scenario 38: Salesforce Won Deals → Extract Playbook → Publish to KB

**What this tests:** Salesforce closed-won query → LLM pattern extraction → HTTP POST to Knowledge Base API.

### Build the Workflow: `Won Deals to KB Publisher`

1. New Workflow: `SF Won Deals → KB Sales Playbook`

**Node 1 — Salesforce (recent closed-won deals):**
```sql
SELECT Name, Amount, CloseDate, Account.Name, Account.Industry,
       Description, NextStep, LeadSource
FROM Opportunity
WHERE IsWon = true AND CloseDate = LAST_N_DAYS:90
ORDER BY Amount DESC
LIMIT 20
```

**Node 2 — LLM Transform (extract success patterns):**
- prompt:
```
You are a sales strategist. Analyze these recently won Salesforce deals and extract repeatable success patterns.

Create a comprehensive sales playbook article with these sections:
1. WINNING PATTERNS: What do successful deals have in common?
2. INDUSTRY INSIGHTS: Win patterns by industry vertical
3. OBJECTION HANDLING: Common objections and how they were overcome (infer from deal descriptions)
4. DEAL ACCELERATORS: What factors close deals faster?
5. KEY MESSAGES: Top 3 value propositions that resonate

Return JSON (no markdown): {"title": "Q[X] Sales Playbook — [Key Theme]", "content": "[full article in markdown]", "tags": ["sales", "playbook", "won-deals"]}

Won deals to analyze:
{{steps.1.output}}
```

**Node 3 — Code (parse JSON):**
```javascript
const raw = $input.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
return JSON.parse(raw);
```

**Node 4 — HTTP Request (POST to Knowledge Base):**
- url: `http://localhost:4001/knowledge/collections/COLLECTION_ID/articles`
- method: `POST`
- headers: `{"Authorization": "Bearer YOUR_TOKEN", "Content-Type": "application/json"}`
- body: `{"title": "{{steps.3.output.title}}", "content": "{{steps.3.output.content}}", "tags": "{{steps.3.output.tags}}", "status": "draft"}`

2. Save → **Run** → verify new article in Knowledge Base → review and publish

---

## Scenario 39: Multi-Agent Collaboration Pipeline

**What this tests:** Multiple agents in sequence (Agent Step nodes) — research → write → review — simulating a team of specialized agents.

### Setup: Create 3 Specialized Agents

**Agent 1 — Research Agent:**
- Name: `Research Specialist`
- Instructions: `You are a research specialist. Given a topic, thoroughly research it using the knowledge base and synthesize all available information. Output structured research notes with: facts, data points, key players, and open questions. Be comprehensive.`
- Tools: `search`, `http`

**Agent 2 — Content Writer Agent:**
- Name: `Content Writer`
- Instructions: `You are a professional content writer. Given research notes, write a polished, engaging article. Use clear headings, good flow, professional tone. Aim for 400-600 words. Make it scannable with bullet points where appropriate.`
- Tools: `search`

**Agent 3 — Quality Reviewer Agent:**
- Name: `Quality Reviewer`
- Instructions: `You are an editorial reviewer. Given a draft article, review it for: accuracy, clarity, completeness, and professionalism. Suggest specific improvements and output an improved final version. Note what you changed and why.`
- Tools: `search`

Note the IDs of all 3 agents.

### Build the Workflow: `Multi-Agent Content Pipeline`

1. New Workflow: `Multi-Agent Article Generator`

**Node 1 — Agent Step (Research):**
- agent_id: `RESEARCH_AGENT_ID`
- message: `Research this topic thoroughly: {{input}}`

**Node 2 — Agent Step (Writing):**
- agent_id: `WRITER_AGENT_ID`
- message: `Write a professional article based on these research notes:\n\n{{steps.1.output}}`

**Node 3 — Agent Step (Review):**
- agent_id: `REVIEWER_AGENT_ID`
- message: `Review and improve this article draft. Return the polished final version:\n\n{{steps.2.output}}`

**Node 4 — HTTP Request (publish to KB):**
- url: `http://localhost:4001/knowledge/collections/COLLECTION_ID/articles`
- method: `POST`
- body: `{"title": "{{input}}", "content": "{{steps.3.output}}", "tags": ["multi-agent", "auto-generated"], "status": "draft"}`

2. Save → **Run** → input: `AI workflow automation trends in enterprise software 2026`

**Expected:**
- Node 1: Detailed research notes
- Node 2: Well-structured draft article
- Node 3: Polished, reviewed version with noted improvements
- Node 4: Article saved in Knowledge Base

---

## Scenario 40: Jira Project Manager Intelligence Agent

**What this tests:** Jira data source indexing, Agent with `jira` tool for project tracking.

### Step 1 — Index Jira

1. Data Sources → + Add Source → Type: **Jira**
2. Config:
   - Base URL: `https://your-org.atlassian.net`
   - Email: `your-email@company.com`
   - API Token: `your-jira-api-token`
   - JQL: `project = YOURPROJECT AND updated >= -30d ORDER BY updated DESC`
3. Index → wait

### Step 2 — Create Agent

1. New Agent: `Project Manager Agent`
2. Instructions:
```
You are an AI project manager assistant. You have access to Jira issue data.

For sprint/project questions:
1. Search the indexed Jira data for relevant issues
2. Identify patterns: blockers, overdue items, unassigned tasks
3. Provide clear, actionable insights

Response format for sprint questions:
- Sprint health: Green/Yellow/Red
- Key blockers (with ticket IDs)
- Overdue items
- Recommended actions

Always reference Jira ticket IDs (e.g., PROJ-123) when citing specific issues.
```
3. Tools: `search`, `jira`

### Test Queries

| Query | Expected |
|-------|---------|
| `What are the open blockers this sprint?` | List of blocking issues with IDs |
| `How many unassigned tickets do we have?` | Count with ticket IDs |
| `Which tickets are overdue?` | List with days overdue |
| `Summarize this sprint's progress` | Sprint health summary |
| `What bugs are assigned to the backend team?` | Backend bug list |

---

## Scenario 41: GitHub Codebase Intelligence Agent

**What this tests:** GitHub data source (indexes code, README, issues), Agent answering architecture questions.

### Step 1 — Index GitHub

1. Data Sources → + Add Source → Type: **GitHub**
2. Config:
   - Connector: GitHub connector (create one with Personal Access Token)
   - Owner: `your-org-name`
   - Repo: `your-repo-name`
3. Index → wait (indexes README, code files, open issues)

### Step 2 — Create Agent

1. New Agent: `Codebase Intelligence Agent`
2. Instructions:
```
You are a senior engineer who knows this codebase inside out.
When developers ask questions:
1. Search the codebase knowledge base
2. Provide specific answers with file references where possible
3. Explain architectural decisions
4. Help find where specific functionality is implemented

Format code references as: [file: path/to/file, function: functionName]
If you're uncertain about something, say so.
```
3. Tools: `search`, `github`

### Test Queries

| Query | Expected |
|-------|---------|
| `What are the main API endpoints in this project?` | List with file locations |
| `How is authentication implemented?` | Auth flow explanation with code references |
| `Where is the database schema defined?` | File path + schema overview |
| `What testing patterns are used?` | Test file locations + patterns |
| `How do I add a new workflow node type?` | Step-by-step based on existing code |

---

## Scenario 42: HubSpot CRM Intelligence Agent

**What this tests:** HubSpot data source (contacts, companies, deals), Agent for CRM analysis.

### Step 1 — Index HubSpot

1. Data Sources → + Add Source → Type: **HubSpot**
2. Config:
   - Private App Token: `pat-na1-YOUR_TOKEN`
   - Object types: `contacts`, `companies`, `deals`
3. Index → wait

### Step 2 — Create Agent

1. New Agent: `HubSpot CRM Analyst`
2. Instructions: `You are a CRM analyst with access to HubSpot data. Help sales teams understand their contacts, companies, and deal pipeline. Provide data-driven insights and recommendations.`
3. Tools: `search`

### Test Queries

| Query | Expected |
|-------|---------|
| `Show me all open deals in Proposal stage` | List with deal names + values |
| `Who are our contacts at Salesforce Inc?` | Contact list for that company |
| `What's the average deal size this month?` | Calculated from deal data |
| `Which companies are in our pipeline with the most value?` | Ranked company list |

---

## Scenario 43: Multi-Format Data Consolidation with Embeddings

**What this tests:** Function Item, Edit Fields, Remove Duplicates, Sort, Embeddings nodes.

### Build the Workflow: `Consolidate and Embed Product Data`

1. New Workflow: `Product Data Consolidation + Vectorize`

**Node 1 — HTTP Request:**
- url: `https://fakestoreapi.com/products`

**Node 2 — Function Item** (transform each item):
- expression:
```javascript
{
  id: item.id,
  title: item.title,
  body: item.description,
  category: item.category,
  score: Math.round(item.rating.rate * 20),
  review_count: item.rating.count,
  combined_text: item.title + '. ' + item.description
}
```

**Node 3 — Edit Fields** (add metadata):
- add field: `source = "FakeStore Product API"`
- add field: `indexed_at = "{{now}}"`
- add field: `version = "1.0"`

**Node 4 — Remove Duplicates** (by title):
- key field: `title`

**Node 5 — Sort** (by score descending):
- field: `score`, direction: `desc`

**Node 6 — Embeddings** (vectorize the combined text):
- text: `{{item.combined_text}}`
- model: `text-embedding-3-small`

**Node 7 — LLM Transform** (summarize what was processed):
- prompt: `Summarize the product catalog that was processed: {{steps.5.output}}`

2. Save → **Run** → verify each step's output shows the transformation

---

## Scenario 44: Weekly Platform Analytics Digest

**What this tests:** HTTP Request (internal API), Date & Time, Aggregate, Sort, Code, LLM Transform, Send Email.

### Build the Workflow: `Weekly Analytics Digest`

1. New Workflow: `Weekly Orbit Analytics Digest`
2. **Trigger: Schedule** — cron: `0 9 * * 5` (Fridays at 9am)

**Node 1 — HTTP Request (fetch analytics):**
- url: `http://localhost:4001/api/orbit/analytics`
- method: `GET`
- headers: `{"Authorization": "Bearer YOUR_TOKEN"}`

**Node 2 — Date & Time** (format report date):
- Parse and format current date as `MMMM DD, YYYY`

**Node 3 — Aggregate** (if raw search logs):
- group_by: `query`
- aggregate_type: `count`

**Node 4 — Sort** (by count desc):
- field: `count`, direction: `desc`

**Node 5 — Code** (build analytics summary object):
```javascript
const analytics = JSON.parse($input || '{}');
const searches = analytics.searches || [];
const agents = analytics.agent_runs || [];

return {
  week_ending: new Date().toLocaleDateString(),
  total_searches: searches.length,
  top_queries: searches.slice(0, 10).map(s => s.query),
  zero_result_searches: searches.filter(s => s.result_count === 0).length,
  agent_runs: agents.length,
  most_used_agent: agents.sort((a,b) => b.count - a.count)[0]?.name || 'N/A',
  total_chunks_indexed: analytics.total_chunks || 0,
  sources_count: analytics.sources_count || 0
};
```

**Node 6 — LLM Transform** (write narrative):
- prompt:
```
Write a weekly platform analytics digest from this data.

Include:
1. 📊 USAGE HIGHLIGHTS: key metrics at a glance
2. 🔍 TOP SEARCHES: what users are searching for
3. ❓ KNOWLEDGE GAPS: zero-result searches (what we don't have answers for)
4. 🤖 AGENT ACTIVITY: how agents were used
5. 💡 RECOMMENDATIONS: 2-3 suggestions to improve platform value

Data:
{{steps.5.output}}
```

**Node 7 — Send Email:**
- subject: `📈 Weekly Orbit Analytics — Week Ending {{steps.2.output}}`
- body: `{{steps.6.output}}`

3. Save → **Run manually** → verify email with analytics narrative

---

## Scenario 45: MASTER DEMO — Full Orbit Intelligence Loop

**What this tests:** Everything — 7 data sources, multi-tool agent, scheduled automation, email digest. The complete product showcase.

---

### Phase 1: Index All Data Sources (setup ~30 minutes)

| # | Source | Type | Object/Content |
|---|--------|------|----------------|
| 1 | `SF Accounts` | Salesforce | Account object — all fields |
| 2 | `SF Contacts` | Salesforce | Contact object |
| 3 | `SF Opportunities` | Salesforce | Opportunity object |
| 4 | `SF Leads` | Salesforce | Lead object |
| 5 | `Company Pricing Guide` | Text | Paste pricing content |
| 6 | `Product FAQ` | Text | Paste FAQ content |
| 7 | `Product Documentation` | URL | Your product docs URL |

Wait for all 7 to show **Indexed** status.

---

### Phase 2: Build the Master Intelligence Agent

1. New Agent: `Gruveon Intelligence Agent`
2. Instructions:
```
You are the AI brain of Gruveon — an enterprise intelligence agent with full access to:

CRM DATA (live Salesforce):
- Account profiles, revenue, industry, relationships
- Opportunity pipeline, stages, amounts, close dates
- Contact information and engagement history
- Lead queue and qualification data

KNOWLEDGE BASE:
- Company pricing and packaging (authoritative source)
- Product FAQ and feature details
- Full product documentation

BEHAVIOR RULES:
1. For CRM questions: use the salesforce tool for live data
2. For product/pricing questions: search the knowledge base
3. For questions spanning both: use both sources and synthesize
4. Always cite your sources at the end of your answer
5. Format responses for clarity: use bullets, tables, or sections as appropriate
6. If data is incomplete, say so explicitly and suggest how to get complete data
7. For revenue/pipeline data, always state the time period

RESPONSE QUALITY:
- Lead with the direct answer, then provide supporting detail
- Use specific numbers, not generalizations
- Flag if data appears stale (> 30 days old)
```
3. Tools: `search`, `salesforce`
4. Data Sources: all 7 sources
5. Salesforce Org: connected org

---

### Phase 3: Build the Master Automation Workflow

1. New Workflow: `Daily Business Intelligence Digest`
2. **Trigger: Schedule** — cron: `0 6 * * 1-5`

**Node 1 — Salesforce (top closing-this-month deals):**
```sql
SELECT Id, Name, Amount, StageName, CloseDate, Probability, Account.Name, Account.Industry
FROM Opportunity
WHERE IsClosed = false AND CloseDate = THIS_MONTH
ORDER BY Amount DESC
LIMIT 10
```

**Node 2 — Loop** (for each deal, enrich with KB context):

  Node 2a — **Knowledge Search**:
  - query: `{{item.Account.Industry}} sales strategy pricing`
  - limit: `3`

  Node 2b — **LLM Transform** (deal brief):
  - prompt: `Create a 2-paragraph deal brief for: {{item.Name}} at {{item.Account.Name}}\n\nDeal data: {{item}}\nRelevant KB context: {{steps.2a.output}}\n\nInclude: current status, recommended next action, relevant pricing/positioning.`

**Node 3 — Merge** (all deal briefs)

**Node 4 — LLM Transform** (executive digest):
- prompt:
```
Compile this into a morning executive intelligence digest.

Format:
🌅 GOOD MORNING — BUSINESS INTELLIGENCE BRIEF

📊 TODAY'S NUMBERS
[key metrics: deals count, total value, avg probability]

🎯 TOP 3 PRIORITIES TODAY
[3 most important deals with specific actions]

💼 DEAL DETAILS
[brief per deal]

⚡ ALERTS & RISKS
[any deals about to go cold, competition risk, etc.]

Deal data:
{{steps.3.output}}
```

**Node 5 — Send Email:**
- to: `leadership@company.com`
- subject: `🌅 Morning Intelligence Brief — {{today}}`
- body: `{{steps.4.output}}`

3. Save → **Run manually** → verify complete email received

---

### Phase 4: Run the Complete Agent Test Suite

Work through these queries with the `Gruveon Intelligence Agent` to verify all capabilities:

```
SALESFORCE QUERIES:
1. "What's our total pipeline value for this quarter?"
2. "Show me the top 5 deals by amount with their current stages"
3. "Which deals have had no activity in the last 30 days?"
4. "How many leads came in this week?"
5. "What's the win rate on Technology company deals?"

KNOWLEDGE BASE QUERIES:
6. "What's included in the Enterprise plan?"
7. "What are the most common product FAQ questions?"
8. "What integrations does the product support?"

CROSS-SOURCE QUERIES:
9. "Generate a sales pitch for [real account name from SF] based on their industry and our product"
10. "Which of our open deals are best matched with our Enterprise pricing?"
11. "Create a renewal proposal talking points for our top account"
12. "What accounts should we target for upsell based on their industry?"
```

---

## Node Coverage Summary

| Node | Tested In |
|------|-----------|
| Knowledge Search | 3, 11, 21, 36, 45 |
| LLM Transform | 3–5, 7–8, 11–14, 16–19, 21–38, 44, 45 |
| Agent Step | 39 |
| HTTP Request | 5, 13, 19, 24, 27, 30, 34, 38, 43, 44 |
| Webhook trigger | 15 |
| Code | 6, 12, 23, 30, 37, 38, 44 |
| Set | 4, 7, 9, 32 |
| Wait | 7 |
| Send Email | 8, 14, 18, 23, 25, 29, 32, 33, 36, 37, 44 |
| Send Slack | 29, 34 |
| Condition | 4, 15, 18, 19, 23, 25, 32, 34 |
| Switch | 9, 29 |
| Loop | 12, 16, 23, 36, 37, 45 |
| Merge | 16, 36, 39 |
| Sort | 17, 43, 44 |
| Rename Keys | 17 |
| Remove Duplicates | 17, 43 |
| Aggregate | 16, 33, 44 |
| Salesforce node | 12, 14, 15, 23, 25, 29, 32, 33, 36–38, 45 |
| Function Item | 43 |
| Edit Fields | 43 |
| Date & Time | 14, 44 |
| Embeddings | 43 |
| Text Moderation | 18, 32 |
| Split In Batches | 16 |
| Run Workflow | 20 |
| Schedule trigger | 23, 33, 36, 37, 44, 45 |

---

## Quick Verification API Commands

Replace `YOUR_TOKEN` with your JWT (from browser DevTools → Application → Local Storage → token).

```bash
# List all data sources
curl http://localhost:4001/api/orbit/data-sources \
  -H "Authorization: Bearer YOUR_TOKEN"

# Test vector search
curl -X POST http://localhost:4001/api/orbit/search \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query": "PTO policy", "limit": 5}'

# Run an agent (get agent ID from UI)
curl -X POST http://localhost:4001/api/orbit/agents/AGENT_ID/run \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "What is the PTO policy?"}'

# Run a workflow (get workflow ID from UI)
curl -X POST http://localhost:4001/v1/workflows/WORKFLOW_ID/run \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": "test input here"}'

# Test public embed API (no auth — just API key)
curl -X POST http://localhost:4001/api/public/orbit/chat \
  -H "X-Api-Key: orbit_YOUR_EMBED_KEY" \
  -H "Content-Type: application/json" \
  -d '{"message": "Hello, can you help me?", "history": []}'

# List workflow runs (check execution history)
curl http://localhost:4001/v1/workflows/WORKFLOW_ID/runs \
  -H "Authorization: Bearer YOUR_TOKEN"

# Get available node types
curl http://localhost:4001/v1/workflows/node-types \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## Core Feature Verification Checklist

Complete these before running advanced scenarios:

- [ ] **Text source** — indexes and shows "Indexed" status with chunk count
- [ ] **URL source** — crawls and indexes web page content
- [ ] **Salesforce source** — connects, queries, and indexes CRM records
- [ ] **Search tab** — returns ranked results with similarity scores
- [ ] **Ask AI mode** — synthesizes answer with source citations
- [ ] **Workflow: 2-node** — Trigger → Knowledge Search → LLM Transform runs end-to-end
- [ ] **Workflow: Condition** — True path and False path both execute correctly
- [ ] **Workflow: Loop** — iterates over array and runs inner nodes for each item
- [ ] **Agent: search tool** — returns grounded answer with KB citations
- [ ] **Agent: salesforce tool** — queries live Salesforce data in conversation
- [ ] **Send Email node** — email arrives in inbox
- [ ] **Schedule trigger** — workflow can be manually run (schedule test)
- [ ] **Embed API key** — public endpoint responds without auth header, just key
- [ ] **KB AI Generate** — creates a readable, structured article
- [ ] **KB Publish** — published article appears in Ask AI search results

---

*Document version: 1.0 | Created: March 2026 | Platform: Gruveon Orbit*
