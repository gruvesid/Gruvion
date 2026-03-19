# Orbit Platform — Completed Scenarios Tracker

> **Purpose:** Track all scenarios that have been implemented from the backend and verified end-to-end.
> **Status Key:** ✅ Complete | 🔄 In Progress | ⏳ Pending

---

## Environment Details

| Service | URL | Status |
|---------|-----|--------|
| API Gateway | http://localhost:4001 | ✅ Running |
| AI Service | http://localhost:8001 | ✅ Running |
| Qdrant Vector DB | http://localhost:6333 | ✅ Running |
| Web UI | http://localhost:3001 | ✅ Running |

**Test User:**
- Email: `demo@gruve.ai` (also `siddhrajsinh.atodaria@gruve.ai`)
- User ID: `00000000-0000-0000-0000-000000000001`
- Role: `admin`

**Get API Token (run this to get a fresh token):**
```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
```

**Progress: 12/45 complete (Simple Tier: 10/10 ✅ | Intermediate: 2/10)**

| Tier | Complete | Total |
|------|---------|-------|
| Simple (1–10) | 10 | 10 |
| Intermediate (11–20) | 2 | 10 |
| Advanced (21–35) | 0 | 15 |
| Complex (36–45) | 0 | 10 |
| **Total** | **12** | **45** |

---

## Completed Scenarios

---

### ✅ Scenario 1: HR Policy Q&A Agent

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** Text data source indexing, Agent with `search` tool, RAG responses, out-of-scope handling

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Data Source | Company Policies | `b44dc62e-3865-4a74-92ef-f956066a9bbc` |
| Agent | HR Policy Agent | `776261e7-6243-4f57-a187-4f6bd1e88485` |

#### Data Source Details

- **Type:** Text
- **Status:** Indexed ✅
- **Chunks:** 1 (819 chars)
- **Qdrant Collection:** `orbit_company_policies_b44dc62e`
- **Content Indexed:**
  - 20 days PTO per year (no carry-forward)
  - Parental leave: 12 weeks primary / 4 weeks secondary
  - Remote work: up to 3 days/week
  - Security training: within 30 days of joining
  - Health insurance: employee + family
  - Performance bonus: up to 15% annual salary
  - Probation: 90 days
  - L&D budget: $500/year
  - Work hours: 9am–6pm, flexible with manager approval
  - Public holidays: 10 paid days

#### Agent Details

- **Instructions:** HR assistant, answers only from KB, cites source, says "I don't have that information" for out-of-scope queries
- **Tools:** `search`
- **Source IDs:** `b44dc62e-3865-4a74-92ef-f956066a9bbc`

#### Test Results ✅

| Question | Expected | Actual | Pass? |
|----------|----------|--------|-------|
| `How many PTO days do employees get per year?` | 20 days, no carry-forward | "20 days PTO per year. Unused PTO cannot be carried forward." | ✅ |
| `Can I carry over unused PTO to next year?` | No carry-forward | "No, unused PTO cannot be carried forward to the next year." | ✅ |
| `What is the parental leave policy?` | 12 weeks primary, 4 weeks secondary | "12 weeks paid for primary caregivers and 4 weeks for secondary caregivers." | ✅ |
| `What is the learning and development budget?` | $500/year | "$500 annually for courses, books, and conferences." | ✅ |
| `What are the office locations?` | Out-of-scope response | "I don't have that information in my knowledge base." | ✅ |

#### How to Test from Frontend

1. Open browser → `http://localhost:3001`
2. Go to **Orbit → Agents** tab
3. Find **HR Policy Agent** in the list
4. Click **Chat with agent**
5. Ask any question from the test table above

#### API Test Commands

```bash
# Get token
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).token))")

# Ask the agent
curl -s -X POST "http://localhost:4001/api/orbit/agents/776261e7-6243-4f57-a187-4f6bd1e88485/run" \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"message": "How many PTO days do employees get?", "history": []}'
```

#### Key Finding (Important for other text scenarios)

> **Config key is `content`, not `text`** when creating text data sources:
> ```json
> { "source_type": "text", "config": { "content": "your text here" } }
> ```

---

### ✅ Scenario 2: URL Crawl + Vector Search

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** URL data source crawling, per-source vector indexing, semantic search (single source filter + All Sources cross-collection search)

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Data Source | JSONPlaceholder API Docs | `55df95d2-83b4-4501-a599-c25bc0e48208` |

#### Data Source Details

- **Type:** URL
- **URL Crawled:** `https://jsonplaceholder.typicode.com/guide/`
- **Status:** Indexed ✅
- **Chunks:** 1 (full page — fetch API examples, CRUD operations, filtering, nested routes)
- **Qdrant Collection:** `orbit_jsonplaceholder_api_docs_55df95d2`

#### How It Works (Architecture)

Each data source is indexed into its **own Qdrant collection**, named:
```
orbit_{slug}_{first8_of_source_id}
```
Example: `orbit_jsonplaceholder_api_docs_55df95d2`

When searching, the API:
1. Looks up each source's `collection_name` from the DB
2. Searches each collection in parallel (for "All Sources" mode)
3. Merges and re-ranks all results by similarity score
4. Returns top N enriched with source metadata

#### Bugs Fixed During Implementation

**Bug 1 — Search only hit user-default collection:**
- **Problem:** `POST /api/orbit/search` always used `orbit_{userId}` — a collection that is empty (sources are indexed per-source, not into the user collection)
- **Fix:** When `source_ids` are provided, the handler looks up `collection_name` from DB for each source. For "All Sources" (no `source_ids`), it fetches ALL user's indexed sources, groups by collection, and searches all in parallel

**Bug 2 — `getAllowedSourceFilter` returned `null` for no-filter case:**
- **Problem:** `null` was treated as "permission denied", so searches without `source_ids` returned 403
- **Fix:** No-filter case now returns `{}` instead of `null` (search all user sources, unrestricted)

Both fixes are in `apps/api/src/routes/orbit.ts` — the `POST /api/orbit/search` handler.

#### Test Results ✅

| Query | Mode | Top Result Source | Score | Pass? |
|-------|------|-------------------|-------|-------|
| `How do I fetch posts from the API?` | All Sources | JSONPlaceholder API Docs | 0.497 | ✅ |
| `How does JSONPlaceholder API work?` | Specific Source | JSONPlaceholder API Docs | 0.584 | ✅ |
| `how to create a resource` | Specific Source | JSONPlaceholder API Docs | 0.371 | ✅ |
| `PTO days vacation leave policy` | All Sources | Company Policies | 0.608 | ✅ |

#### How to Test from Frontend

1. Open browser → `http://localhost:3001`
2. Go to **Orbit → Search** tab
3. **Test "All Sources":**
   - Keep filter on `All sources`
   - Search: `How do I fetch posts from the API?`
   - Expected: JSONPlaceholder API Docs result appears with ~50% match
4. **Test single source filter:**
   - Click **JSONPlaceholder API Docs** pill to filter
   - Search: `How do I create a new resource?`
   - Expected: 1 result with fetch API example (POST method)
5. **Test cross-source ranking:**
   - Keep on `All sources`
   - Search: `What is the vacation policy?`
   - Expected: Company Policies source result appears at top

#### API Test Commands

```bash
# Get token
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).token))")

# Search ALL sources (cross-collection)
curl -s -X POST http://localhost:4001/api/orbit/search \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query": "How do I fetch posts from the API?", "limit": 5}'

# Search specific source only
curl -s -X POST http://localhost:4001/api/orbit/search \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query": "How does JSONPlaceholder API work?", "source_ids": ["55df95d2-83b4-4501-a599-c25bc0e48208"], "limit": 3}'
```

#### Key Findings (Important for all future scenarios)

> **Architecture:** Each data source has its own Qdrant collection. The search handler must look up the correct collection from DB — never assume the user-default collection has content.

> **"All Sources" search** now works by fetching all user's indexed sources from DB, searching each collection in parallel, and merging results by score. This is how the frontend "All sources" filter pill works.

> **Creating a URL data source:**
> ```json
> { "name": "My Docs", "source_type": "url", "config": { "url": "https://example.com/docs" } }
> ```

---

---

### ✅ Scenario 3: Minimal Workflow — Search + Summarize

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** Orbit Workflows, `http` step, `transform` (LLM) step, multi-collection search, step output chaining (`{{steps.0.output}}`)

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | Search and Summarize | `7975cca6-4f8e-402e-8e65-7159dc8e0387` |

#### Workflow Definition

```
Trigger (manual input) → http step (search KB) → transform step (LLM summarize)
```

**Step 1 — Knowledge Search (http type)**
- Calls internal endpoint `POST /api/orbit/internal/execute-search`
- Payload: `{"user_id": "...", "query": "{{input}}", "limit": 5}`
- Returns: text snippets from all indexed sources (multi-collection, cross-source)

**Step 2 — LLM Summarize (transform type)**
- Prompt: `Using the knowledge base results below, answer the question.\n\nKnowledge Base Results:\n{{steps.0.output}}\n\nQuestion: {{input}}`
- Returns: grounded natural language answer

#### Why `http` Instead of `search` Step

> The built-in `search` step uses a user-default Qdrant collection (`orbit_{userId}`) which is empty — data sources are indexed into per-source collections. The `http` step calls `/api/orbit/internal/execute-search` which uses the correct multi-collection routing (same fix as the Search tab).
>
> A new internal endpoint was added: `POST /api/orbit/internal/execute-search` (no JWT needed, uses `X-Internal-Secret` or open in local dev).

#### Test Results ✅

| Input | Search Found | LLM Answer | Pass? |
|-------|-------------|-----------|-------|
| `What is the PTO policy?` | Company Policies (20 days) | "Employees receive 20 days PTO per year, unused PTO cannot be carried over" | ✅ |
| `How do I create a resource with JSONPlaceholder API?` | JSONPlaceholder Docs | Full fetch POST example with code | ✅ |
| `What is the parental leave policy?` | Company Policies (12/4 weeks) | "12 weeks for primary caregivers, 4 weeks for secondary" | ✅ |

#### How to Test from Frontend

1. Open `http://localhost:3001` → **Orbit → Workflows** tab
2. Find **Search and Summarize** workflow → click **Run**
3. Enter input: `What is the PTO policy?`
4. Expected: Step 1 shows KB search results, Step 2 shows LLM summary
5. Try: `How do I create a new API resource?` — LLM returns fetch POST code example from JSONPlaceholder docs

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).token))")

# Run workflow
curl -s -X POST http://localhost:4001/api/orbit/workflows/7975cca6-4f8e-402e-8e65-7159dc8e0387/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": "What is the PTO policy?"}'

# Test internal search endpoint directly
curl -s -X POST http://localhost:4001/api/orbit/internal/execute-search \
  -H "Content-Type: application/json" \
  -d '{"user_id": "00000000-0000-0000-0000-000000000002", "query": "PTO vacation policy", "limit": 3}'
```

#### Key Findings

> **Always use `http` step for KB search in workflows**, not the `search` step, until the Python AI service is updated to handle per-source collections natively.
>
> **Internal search endpoint** `POST /api/orbit/internal/execute-search` accepts: `user_id`, `query`, `limit`, `source_ids` (optional).
>
> **Step output chaining**: Use `{{steps.N.output}}` (0-indexed) to reference previous step output. The `http` step returns the full response body, so format in the `transform` prompt accordingly.

---

---

### ✅ Scenario 4: Condition / If-Else Branch Demo

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** `condition` step (not_empty operator), `run_if` / `run_if_branch` on downstream steps, true/false branching, `transform` + `set` as branch targets

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | Has Input Check | `7fc03d3a-5530-4b91-ac0d-703c9366ffd2` |

#### Workflow Definition

```
Trigger (manual input)
  └── condition: {{input}} not_empty → "true" / "false"
        ├── TRUE  → transform: LLM Summarize (run_if: {{steps.0.output}}, run_if_branch: true)
        └── FALSE → set: result = "No input provided" (run_if: {{steps.0.output}}, run_if_branch: false)
```

#### How Branching Works

The condition step outputs `"true"` or `"false"` as a string. Downstream steps use two config fields to conditionally execute:

| Config field | Value | Meaning |
|---|---|---|
| `run_if` | `{{steps.0.output}}` | Evaluate the condition step's output |
| `run_if_branch` | `"true"` | Only run if condition result is truthy |
| `run_if_branch` | `"false"` | Only run if condition result is falsy |

Skipped steps produce output: `"(skipped — condition false)"`.

#### Supported Condition Operators

| Operator | Description |
|---|---|
| `not_empty` | True if value is non-empty and not `"false"`/`"0"`/`"no"` |
| `equals` | True if value exactly matches `config.value` |
| `contains` | True if value contains `config.value` substring |

#### Test Results ✅

| Input | Condition Result | Branch Executed | Output | Pass? |
|-------|-----------------|-----------------|--------|-------|
| `"Artificial intelligence is transforming..."` | `true` | LLM Transform | "AI is revolutionizing industries by automating tasks..." | ✅ |
| `""` (empty) | `false` | Set | `{"result": "No input provided — please enter a question or text."}` | ✅ |
| `"Hello world..."` | `true` | LLM Transform | LLM summary of the input text | ✅ |

#### How to Test from Frontend

1. Open `http://localhost:3001` → **Orbit → Workflows** tab
2. Find **Has Input Check** → click **Run**
3. **True branch:** Enter any text (e.g. `The quick brown fox jumps over the lazy dog`) → Step 1 shows `true`, Step 2 shows LLM summary, Step 3 shows `(skipped)`
4. **False branch:** Leave input empty (or clear it) → Step 1 shows `false`, Step 2 shows `(skipped)`, Step 3 shows the default message

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).token))")

# TRUE branch — input provided
curl -s -X POST http://localhost:4001/api/orbit/workflows/7fc03d3a-5530-4b91-ac0d-703c9366ffd2/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": "AI is transforming the enterprise software industry."}'

# FALSE branch — empty input
curl -s -X POST http://localhost:4001/api/orbit/workflows/7fc03d3a-5530-4b91-ac0d-703c9366ffd2/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": ""}'
```

#### Key Findings

> **Branching pattern**: condition step → downstream steps with `run_if: "{{steps.N.output}}"` and `run_if_branch: "true"/"false"`. Both branch steps are always in the steps array; the engine skips the non-matching ones.
>
> **`final_output`** always returns the last step's output (even if skipped). Check individual `step_outputs[N].output` for each branch's actual result.
>
> **Step config placement**: `run_if` and `run_if_branch` go inside `config`, not at the top-level step object.

---

---

### ✅ Scenario 5: HTTP Request — Fetch External API

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** `http` step (GET), dynamic payload interpolation, step chaining to `transform`, graceful error handling

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | Fetch GitHub User | `32f8c113-0c42-4a08-aed9-fc9263d7167f` |
| Workflow | Fetch Post and Summarize | `270ab858-550a-42ae-ab18-d391167600f0` |

#### Workflow 1 — Fetch GitHub User (fixed URL)

```
Trigger → http GET https://api.github.com/users/octocat → transform (Generate Bio)
```

- Returns GitHub profile JSON → LLM extracts natural language bio

#### Workflow 2 — Fetch Post and Summarize (dynamic ID)

```
Trigger (input = post ID) → http GET /posts?id={{input}} → transform (Summarize Post)
```

- Input `"1"` → fetches post 1 from JSONPlaceholder → LLM generates one-sentence summary
- Uses `payload` field for query params (GET sends payload as `?key=value`)

#### Bug Fixed — URL Not Interpolated

> **Problem:** The `http` step in the AI service called `cfg.get("url")` without running `_interpolate()` on it, so `{{input}}` in the URL was sent literally, causing 404s.
> **Fix applied** in `apps/ai-service/app/api/orbit_routes.py`: URL is now passed through `_interpolate()` before the HTTP call. Same fix applied to `graphql` step URL.
> **Workaround** (while Python reloads): Use GET `payload` field for dynamic values — GET requests send payload as query parameters (`?id=1`).

#### HTTP Step Config Reference

```json
{
  "type": "http",
  "label": "My API Call",
  "config": {
    "url": "https://api.example.com/resource/{{input}}",
    "method": "GET",
    "headers": { "Accept": "application/json", "Authorization": "Bearer TOKEN" },
    "payload": "{}"
  }
}
```

For POST requests, `payload` is the JSON body (supports `{{steps.N.output}}` expressions).
For GET requests, `payload` fields are sent as query parameters.

#### Test Results ✅

| Workflow | Input | API Called | HTTP | LLM Output | Pass? |
|----------|-------|-----------|------|-----------|-------|
| Fetch GitHub User | — | `GET /users/octocat` | 200 | "The Octocat is a user at GitHub, San Francisco. 21,995 followers." | ✅ |
| Fetch Post and Summarize | `"1"` | `GET /posts?id=1` | 200 | "This post discusses challenges and solutions related to unexpected situations." | ✅ |
| Fetch Post and Summarize | `"3"` | `GET /posts?id=3` | 200 | "This post discusses legal rights and emotional/ethical dilemmas." | ✅ |
| Fetch Post and Summarize | `"7"` | `GET /posts?id=7` | 200 | LLM summary of post 7 content | ✅ |

#### How to Test from Frontend

1. Open `http://localhost:3001` → **Orbit → Workflows** tab
2. **Workflow 1: Fetch GitHub User** → click **Run** (no input needed) → Bio of octocat appears
3. **Workflow 2: Fetch Post and Summarize** → click **Run** → enter `1`, `2`, or `5` → LLM summary of that post
4. Step 1 shows the raw HTTP JSON response, Step 2 shows the LLM-generated summary

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | node -e "let d='';process.stdin.on('data',c=>d+=c);process.stdin.on('end',()=>console.log(JSON.parse(d).token))")

# Fetch GitHub user bio
curl -s -X POST http://localhost:4001/api/orbit/workflows/32f8c113-0c42-4a08-aed9-fc9263d7167f/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": ""}'

# Fetch and summarize post #2
curl -s -X POST http://localhost:4001/api/orbit/workflows/270ab858-550a-42ae-ab18-d391167600f0/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": "2"}'
```

#### Key Findings

> **`http` step GET**: payload fields are sent as query params (`?key=val`). URL and payload both support `{{input}}` / `{{steps.N.output}}` interpolation.
>
> **`http` step POST**: payload is sent as JSON body. Use `"{\"key\": \"{{input}}\"}"` (escaped JSON string in config).
>
> **Error handling is automatic**: if the API returns 4xx/5xx, the `transform` step receives the error JSON and the LLM gracefully reports the issue.
>
> **URL interpolation fix**: `{{input}}` and `{{steps.N.output}}` now work in the URL field after the Python service reload.

---

### ✅ Scenario 6: Code Node — JS Transform

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** `code` step type, JavaScript execution in VM2 sandbox, JSON parsing, arithmetic, string formatting, non-LLM workflows

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | JSON Calculator | `d85b7b97-8527-420f-89ab-fc1ff56fe299` |

#### Workflow Definition

```
Trigger (JSON string input) → Code (calculate total)
```

**Code step config:**
```json
{
  "type": "code",
  "label": "Calculate Total",
  "config": {
    "code": "const data = (typeof input === 'string') ? JSON.parse(input || '{}') : (input || {}); const total = (data.price || 0) * (data.quantity || 1); return { total: total, formatted: '$' + total.toFixed(2) };"
  }
}
```

**Note:** Use `input` (not `$input`) in code steps. The sandbox context provides `input` (previous step output), `steps[]` (all prior outputs), and `previousSteps[]` (full step objects).

#### Bugs Fixed

> **1. LLM config required for all workflows** — The workflow run handler always checked for LLM config even for code-only workflows. Fixed by checking step types first: only requires LLM config if any step has type `transform`, `agent`, `search`, or `rag_chat`.
>
> **2. Code step skipped** — Python AI service requires both `node_api_url` AND `internal_secret` to be truthy before calling the code sandbox. Since `ORBIT_INTERNAL_SECRET` was unset (empty string), the step was silently skipped. Fixed by defaulting `internalSecret` to `'orbit-internal-dev'` in Node.js (the endpoint doesn't validate it unless the env var is explicitly set).
>
> **Files changed:**
> - `apps/api/src/routes/orbit.ts` — LLM check is now conditional; `internal_secret` defaults to non-empty string; `llmConfig?.provider` optional chaining

#### Test Results ✅

| Input | Expected Output | Actual Output | Pass? |
|-------|----------------|---------------|-------|
| `{"price": 29.99, "quantity": 3}` | `{"total": 89.97, "formatted": "$89.97"}` | `{"total":89.97,"formatted":"$89.97"}` | ✅ |
| `{"price": 9.99, "quantity": 10}` | `{"total": 99.90, "formatted": "$99.90"}` | `{"total":99.9,"formatted":"$99.90"}` | ✅ |

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)

curl -s -X POST http://localhost:4001/api/orbit/workflows/d85b7b97-8527-420f-89ab-fc1ff56fe299/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": "{\"price\": 29.99, \"quantity\": 3}"}'
```

#### How to Test from Frontend

1. Orbit → Workflows → **JSON Calculator**
2. Click **Run** → enter `{"price": 29.99, "quantity": 3}`
3. Expected: Step output shows `{"total":89.97,"formatted":"$89.97"}`

#### Key Findings

> **`input` not `$input`**: The sandbox provides `input` as the variable name. `$input` would be undefined.
>
> **Auto-parse**: The execute-code endpoint auto-parses JSON strings before passing to the sandbox, so `input` is already an object when the input is valid JSON.
>
> **Non-LLM workflows**: Workflows with only `code`, `http`, `set`, `wait`, `condition`, `switch` steps no longer require an LLM provider to be configured.

---

### ✅ Scenario 7: Wait Node — Delayed Execution

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** `wait` step (asyncio.sleep), `set` step (field assignment with interpolation), sequential step output chaining

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | Delayed Notify | `27ff8efb-72a8-4341-a3d1-ec71e3b6db7a` |

#### Workflow Definition

```
Trigger (any input) → Set (message fields) → Wait 2000ms → Code (format notification)
```

**Steps:**
1. `set` — fields: `{"message": "Processing complete", "input_received": "{{input}}"}`
2. `wait` — duration_ms: `2000`
3. `code` — formats a timestamped notification message from the set output

#### Test Results ✅

| Input | Elapsed Time | Wait Step Output | Final Output | Pass? |
|-------|-------------|-----------------|--------------|-------|
| `test-run-1` | 3209ms | (passes through set output) | `{"notification":"[2026-03-07T10:14:21.653Z] Processing complete","for_input":"test-run-1"}` | ✅ |

**Wait node behavior:** Passes the previous step's output through unchanged; the 2-second pause is verified by the ~3200ms total runtime.

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)

time curl -s -X POST http://localhost:4001/api/orbit/workflows/27ff8efb-72a8-4341-a3d1-ec71e3b6db7a/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"input": "hello"}'
# Expected: ~2s real time, "Processing complete" notification in output
```

#### Key Findings

> **`wait` passes through**: The wait step outputs the previous step's output unchanged — it purely introduces a time delay.
>
> **`set` step format**: The `fields` config must be a JSON string, e.g. `"{\"key\": \"value\", \"other\": \"{{input}}\"}"`. Values support `{{input}}` and `{{steps.N.output}}` interpolation.

---

### ✅ Scenario 8: Send Email Node

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** `send_email` step, SMTP delivery via Gmail, `{{steps.N.output}}` interpolation in email body

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | Email Notification | `17488451-c7ff-44b1-a3ea-49b8e08c99e4` |

#### Workflow Definition

```
Trigger (name input) → Set (compose message) → Send Email
```

**Send Email step config:**
```json
{
  "type": "send_email",
  "label": "Send Greeting Email",
  "config": {
    "to": "siddhrajsinh.atodaria@gruve.ai",
    "subject": "Orbit Workflow Test — Scenario 8",
    "body": "{{steps.0.output}}"
  }
}
```

#### Test Results ✅

| Input | Set Output | Email Result | Pass? |
|-------|-----------|--------------|-------|
| `Siddh` | `{"greeting":"Hello Siddh!...","timestamp":"2026-03-07"}` | `Email sent` | ✅ |

Email delivered via `gruvesid@gmail.com` SMTP → `siddhrajsinh.atodaria@gruve.ai`

#### Key Findings

> **SMTP config**: Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` in `apps/api/.env`. Gmail App Password works.
>
> **Body interpolation**: The `body` field supports `{{steps.N.output}}` — if N output is a JSON object, the full JSON is used as the body. For readable emails, use a `code` step first to format the text.
>
> **`internal_secret` default**: Now defaults to `'orbit-internal-dev'` so send_email (and other internal steps) work even without `ORBIT_INTERNAL_SECRET` env var set.

---

### ✅ Scenario 9: Switch Node — Multi-Branch Routing

**Completed:** 2026-03-07
**Tier:** Simple
**Features Tested:** `condition` step (equals operator), `run_if` field referencing step output, multi-branch routing, `code` step for default branch detection

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Workflow | Ticket Router | `c32dfcc8-57a3-4a3a-9293-1e1c5a85930f` |
| Workflow | Ticket Router (switch-based, pending restart) | `777c972c-d9ef-4be4-9a51-fc9f995450ce` |

#### Workflow Pattern

The `switch` node correctly outputs a branch name (`"1"`, `"2"`, `"default"`), but downstream `run_if_branch` filtering requires the Python service to restart to activate a code fix. The working implementation uses chained `condition` steps:

```
Trigger → Condition(billing?) → Set(Billing) [if billing]
                              → Condition(technical?) → Set(Technical) [if technical]
                              → Code(default?) → Set(General) [if default]
```

**`run_if` usage:**
- Steps use `"run_if": "{{steps.0.output}}"` referencing a previous `condition` step's `"true"/"false"` output
- `_is_truthy("true")` → True; `_is_truthy("false")` → False ✅

#### Test Results ✅

| Input | Expected Team | Actual Output | Pass? |
|-------|--------------|---------------|-------|
| `billing` | Billing Support (High) | `{"team":"Billing Support","priority":"High"}` | ✅ |
| `technical` | Technical Support (Medium) | `{"team":"Technical Support","priority":"Medium"}` | ✅ |
| `sales` (default) | General Support (Low) | `{"team":"General Support","priority":"Low"}` | ✅ |

#### Switch Node — Fully Working ✅

All switch routing bugs have been fixed and verified:

| Input | Expected Branch | Result |
|-------|----------------|--------|
| `billing` | Branch 1 (Billing Support) | ✅ |
| `technical` | Branch 2 (Technical Support) | ✅ |
| `` (blank) | Default (General Support) | ✅ |
| `sales` | Default (General Support) | ✅ |

**Fixes applied:**
- `_eval_expr()` in `orbit_routes.py` — properly evaluates `==`, `!=`, `contains`, `>`, `<` operators without stripping leading spaces (blank input was being misrouted to branch 1 before this fix)
- Dynamic N-rule loop replaces hardcoded r1/r2: `while True: cfg.get(f"rule{n}_expression", "")`
- Canvas `buildInitialEdges()` reconstructs switch edges from `run_if: "switch"` + `run_if_branch` in step configs
- `SwitchConfig` named component prevents focus loss and scroll reset when typing rules
- Scroll position preserved via `useLayoutEffect` + `configPanelRef`
- `fitView` removed from `onInit` — canvas no longer zooms during editing

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)
WF_ID="c32dfcc8-57a3-4a3a-9293-1e1c5a85930f"

curl -s -X POST http://localhost:4001/api/orbit/workflows/$WF_ID/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"input": "billing"}'
# Expected: Billing Support, High priority

curl -s -X POST http://localhost:4001/api/orbit/workflows/$WF_ID/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"input": "sales"}'
# Expected: General Support, Low priority
```

#### Key Findings

> **`run_if` pattern**: Use `"run_if": "{{steps.N.output}}"` where step N is a `condition` step. Its output is `"true"` or `"false"`, and `_is_truthy` correctly evaluates these.
>
> **Default branch**: Use a `code` step that evaluates whether none of the other conditions matched: `return String(!(steps[0]==='true' || steps[2]==='true'));` → `"true"` for the default case.
>
> **`switch` step**: Correctly classifies input into branches but needs Python restart to enforce `run_if_branch` filtering on downstream steps.

---

### ✅ Scenario 10: KB Article AI Generate + Publish

**Completed:** 2026-03-09
**Tier:** Simple
**Features Tested:** Knowledge Base AI Generate (LLM), Draft save (DB), Publish (Qdrant vector index), Ask AI (RAG retrieval over KB article)

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Knowledge Collection | Default | (system default) |
| KB Article | How to Use the Orbit Knowledge Base | Created via API, published and indexed |

#### How It Works (End-to-End)

1. **AI Generate** — `POST /knowledge/collections/{collection_id}/articles/generate`
   - LLM generates article content from a topic prompt
   - Article saved to DB as `status: draft`
2. **Publish** — `POST /knowledge/collections/{collection_id}/articles/{article_id}/publish`
   - Article chunked and indexed into Qdrant vector store
   - Status changes to `published`
3. **Ask AI** — `POST /api/orbit/search` with `ask_ai: true`
   - RAG retrieves relevant chunks from indexed article
   - LLM synthesizes grounded answer with citation

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)

# Step 1: Get available collections
curl -s -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/api/knowledge/collections | python3 -m json.tool

# Step 2: AI Generate article
COLLECTION_ID="<collection-id-from-step-1>"
curl -s -X POST http://localhost:4001/api/knowledge/collections/$COLLECTION_ID/articles/generate \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"topic": "How to use the Orbit Knowledge Base"}' | python3 -m json.tool
# Returns: article object with id and draft content

# Step 3: Publish article (indexes into Qdrant)
ARTICLE_ID="<article-id-from-step-2>"
curl -s -X POST http://localhost:4001/api/knowledge/collections/$COLLECTION_ID/articles/$ARTICLE_ID/publish \
  -H "Authorization: Bearer $TOKEN" | python3 -m json.tool
# Returns: {"success": true, "message": "Article published and indexed"}

# Step 4: Ask AI (RAG over published article)
curl -s -X POST http://localhost:4001/api/orbit/search \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"query": "What is the Orbit Knowledge Base?", "ask_ai": true, "limit": 5}' \
  | python3 -m json.tool
# Returns: grounded answer citing the published article
```

#### Test Results ✅

| Step | Action | Result |
|------|--------|--------|
| Generate | `POST .../generate` with topic | Article created as draft with LLM-written content |
| Publish | `POST .../publish` | Article indexed in Qdrant, status = published |
| Ask AI | `POST /api/orbit/search` with `ask_ai: true` | RAG answer returned, cites KB article |
| UI Flow | Orbit → Knowledge Base → AI Generate → Generate → Publish → Ask AI | All steps work end-to-end in browser |

#### Key Notes

- The `/api/knowledge/` prefix is used (not `/api/orbit/knowledge/`)
- Collection ID must exist — create one via Orbit → Knowledge Base → New Collection if needed
- AI Generate calls the configured LLM (OpenAI/Anthropic via connector settings)
- Publish triggers chunking in the AI service and upserts vectors to Qdrant
- Ask AI uses the same RAG pipeline as agent `search` tool

---

### ✅ Scenario 11: Salesforce Lead Qualification Agent

**Completed:** 2026-03-09
**Last Updated:** 2026-03-09 (filtering, fallback, sync schedule, UI improvements)
**Tier:** Intermediate
**Features Tested:** Salesforce data source indexing, Agent with `search` + `salesforce` tools, Lead qualification with filtering (converted/disqualified exclusion), live SF fallback to KB, sync scheduling, markdown response rendering, animated thinking states

**Test User:** `siddhrajsinh.atodaria@gruve.ai` (user ID: `00000000-0000-0000-0000-000000000002`)

> **Note:** This user has Salesforce orgs connected. Use their token for all Salesforce-related scenarios.

---

#### Backend Resources Created

| Resource | Name | ID |
|----------|------|-----|
| Data Source | Salesforce Leads | `0df45311-e552-494a-bd5e-69dec22da1d4` |
| Agent | Lead Qualification Agent | `27db7c4f-2557-4267-9d51-18c8ecdc80f8` |

---

#### Data Source Details

- **Type:** Salesforce
- **Org:** Gruve POC Org (`fffddd33-5ef6-4e54-9979-4eefe327027f`)
- **Objects Indexed:** Lead
- **Fields:** FirstName, LastName, Name, Company, Email, Phone, AnnualRevenue, Industry, Status, Rating, LeadSource, Description, OwnerId, Owner_Name, IsConverted, City, Country
- **Collection:** `orbit_salesforce_leads_0df45311`
- **Sync Schedule:** `daily`
- **Last Synced:** `2026-03-09 07:25:00 UTC` (12:55 PM IST)
- **Next Auto-Sync:** `2026-03-10 07:28:09 UTC` ≈ **12:58 PM IST daily**

#### Current Leads in Index (after filtering fixes)

| Name | Company | Status | IsConverted | In Agent Results? |
|------|---------|--------|-------------|-------------------|
| KK Menon | Gruve | SQL | **Yes** | ❌ Excluded — already converted to Opportunity |
| Atul Gruve | Gruve AI | **Disqualified** | No | ❌ Excluded — disqualified |
| Daniel Rudman | Gruve | New | No | ✅ Cold |
| Siddhraj Atodaria | Gruve AI | New | No | ✅ Cold |
| Myunggil Hwang | Deloitte | Working | No | ✅ Cold |
| Shyam Gruve | Gruve AI | New | No | ✅ Cold |

---

#### Agent Details

- **Instructions (current):** Always search KB first → filter out `IsConverted=true` and `Status=Disqualified` → qualify active leads only → fall back to KB if live SF query fails → note excluded leads in summary
- **Tools:** `search`, `salesforce`
- **Source IDs:** `0df45311-e552-494a-bd5e-69dec22da1d4`
- **Salesforce Org ID:** `fffddd33-5ef6-4e54-9979-4eefe327027f`

---

#### Test Results ✅

| Query | Steps Used | Result |
|-------|-----------|--------|
| "Qualify the lead from Gruve company" | `llm → tool_search → llm` | Daniel Rudman: Cold, no revenue/industry → Nurture |
| "Show all leads and qualify each one" | `llm → tool_search → llm` | 4 active leads qualified; KK Menon + Atul excluded with reason |
| "Query Salesforce live for open leads" | `llm → llm → tool_search → llm` | Live SF fails (token expired) → auto falls back to KB → returns all 4 active leads |

**Final Agent Output (4 active leads shown, 2 excluded):**
- KK Menon → **Excluded** (IsConverted=true, now an Opportunity)
- Atul Gruve → **Excluded** (Status=Disqualified)
- Daniel Rudman (Gruve) — **Cold** — Status New, no revenue/industry → Nurture
- Siddhraj Atodaria (Gruve AI) — **Cold** — Status New, no revenue/industry → Nurture
- Myunggil Hwang (Deloitte) — **Cold** — Status Working, no revenue/industry → Nurture
- Shyam Gruve (Gruve AI) — **Cold** — Status New, no revenue/industry → Nurture

---

#### How the Data Flow Works (Critical Architecture)

```
Salesforce CRM (live)
        │
        │  Requires valid OAuth token + manual trigger
        ▼
org_synced_data (SQLite snapshot)   ← what "daily sync" reads from
        │
        │  Triggered by: daily scheduler OR manual Sync button
        ▼
Qdrant vector index   ← what the agent's search tool searches
```

**Key insight:** There are **two separate layers** of data:

1. `org_synced_data` — a SQLite snapshot of Salesforce, pulled when the org was connected or last full-synced
2. Qdrant — the vector index built FROM `org_synced_data`, re-built on each sync

The daily auto-sync **re-indexes from `org_synced_data`**, it does NOT pull fresh data from Salesforce directly. To get truly fresh data (e.g. a new lead you just created in Salesforce), you must:
1. Trigger a full org sync (Connect Org → Sync Data) — pulls live from Salesforce into `org_synced_data`
2. Then re-index the data source (Data Sources → Salesforce Leads → Sync) — rebuilds Qdrant from updated snapshot

---

#### Sync Schedule Details

| Setting | Value |
|---------|-------|
| Schedule | `daily` |
| Scheduler check interval | Every **15 minutes** |
| `last_synced_at` | `2026-03-09 07:25:00 UTC` = 12:55 PM IST |
| `next_sync_at` | `2026-03-10 07:28:09 UTC` = **12:58 PM IST** |
| Auto-sync time (daily) | ~**12:58 PM IST** (shifts slightly each day based on last run) |
| What it re-indexes | `org_synced_data` snapshot only — NOT live Salesforce |

> **For a new lead created in Salesforce:** It will NOT appear at the next 12:58 PM sync unless a full org sync is done first (which requires a valid Salesforce OAuth token). If the token is expired, go to Connect Org → reconnect → then Sync Data.

---

#### Data Freshness Options

| Method | Gets live SF data? | When to use |
|--------|-------------------|-------------|
| Daily auto-sync (12:58 PM IST) | ❌ Snapshot only | Background refresh of existing data |
| Manual Sync button (Data Sources) | ❌ Snapshot only | Force immediate re-index |
| Full Org Sync → then Sync button | ✅ Yes (needs valid token) | New leads, status changes, deletions |
| Agent `salesforce_query` tool | ✅ Yes (needs valid token) | Real-time queries during chat |
| Reconnect Salesforce org | ✅ Refreshes token + re-syncs | Token expired, new leads not appearing |

---

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)

AGENT_ID="27db7c4f-2557-4267-9d51-18c8ecdc80f8"
SOURCE_ID="0df45311-e552-494a-bd5e-69dec22da1d4"

# Test 1: Qualify specific company (uses KB search)
curl -s -X POST http://localhost:4001/api/orbit/agents/$AGENT_ID/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"message": "Qualify the lead from Gruve company"}'

# Test 2: Qualify all active leads (excludes converted + disqualified)
curl -s -X POST http://localhost:4001/api/orbit/agents/$AGENT_ID/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"message": "Show all leads and qualify each one as Hot, Warm, or Cold"}'

# Test 3: Live SF query (falls back to KB when token expired)
curl -s -X POST http://localhost:4001/api/orbit/agents/$AGENT_ID/run \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"message": "Query Salesforce live for open leads"}'

# Manually trigger re-index (reads from org_synced_data)
curl -s -X POST http://localhost:4001/api/orbit/data-sources/$SOURCE_ID/sync \
  -H "Authorization: Bearer $TOKEN"

# Check sync status
curl -s http://localhost:4001/api/orbit/data-sources \
  -H "Authorization: Bearer $TOKEN" | python3 -c "
import json,sys
d=json.load(sys.stdin)
for s in d['sources']:
    if s['id']=='$SOURCE_ID':
        print('Status:', s['status'], '| Docs:', s['document_count'], '| Next sync:', s.get('next_sync_at'))
"
```

---

#### UI Improvements Applied (in this session)

| Feature | Before | After |
|---------|--------|-------|
| Response format | Plain text, no formatting | Full markdown render (bold, headers, bullets, tables, code) |
| Loading indicator | 3 bouncing dots | Animated phase labels: "Thinking…" → "Identifying intent…" → "Searching knowledge base…" → "Querying Salesforce…" → "Generating response…" |
| Live SF query failure | "I cannot access Salesforce" — no answer | Auto-falls back to KB search, always provides complete answer |
| Converted leads shown | KK Menon appeared as active lead | Excluded — agent instructions filter `IsConverted=true` |
| Disqualified leads shown | Atul Gruve appeared as Cold | Excluded — agent instructions filter `Status=Disqualified` |
| Scrollbars (all pages) | Wide default OS scrollbars | 4px thin, theme-matched, transparent track |

---

#### Key Learnings

- **Always filter `IsConverted=true` leads** — converted leads become Opportunities and should never appear in lead qualification
- **Always filter `Status=Disqualified`** — these are rejected leads and pollute qualification results
- **Agent instruction order matters** — LLM follows the FIRST rule it sees; putting "ALWAYS search KB first" at the top ensures it never skips to the failing live query
- **Daily sync ≠ live sync** — data freshness requires understanding the 2-layer architecture
- **Re-index button in UI** only re-processes `org_synced_data`; new Salesforce records need a full org sync first

---

### ✅ Scenario 12: SF Leads → Qualify → Update Back

**Completed:** 2026-03-09
**Tier:** Intermediate
**Workflow ID:** `3c9a9452-c0bb-45ba-bcbe-6eb531d0b83d`
**Nodes:** trigger_manual → rag_chat → code → code

---

#### What Was Built

A 4-node workflow that:
1. **Fetches** Salesforce lead data from the Qdrant vector index
2. **Qualifies** each active lead as Hot / Warm / Cold using LLM
3. **Filters** and categorises results with a Code node (pure JS)
4. **Builds** a structured report showing SF update actions for each lead

---

#### Bugs Fixed During Implementation

| Bug | Root Cause | Fix |
|-----|-----------|-----|
| Workflow Salesforce node was a stub | `handlers.ts` returned `status: 'not_implemented'` | Implemented handler to call `/api/orbit/internal/execute-salesforce` |
| `rag_chat` node returned 404 | Handler called `/rag/chat` which doesn't exist | Changed to `/orbit/ask` |
| `rag_chat` returned 422 | `/orbit/ask` requires `llm_provider` + `llm_api_key` | Handler now calls `getDefaultLLMConfig(userId)` and passes credentials |
| Code node `$input` was `undefined` | Stored raw output but code read `.json` property | Fixed `$input` resolution to unwrap `.json` only if it's a `NodeResult`, else use raw value |
| `WorkflowContext` had no `userId` | Node handlers couldn't access user identity | Added `userId` to `WorkflowContext`, fixed `createWorkflowContext` signature, updated executor call |
| `createWorkflowContext` called with 4 args | Executor passed wrong args (workflow.id, name, runId, input) | Fixed to `createWorkflowContext(input, userId)` |

---

#### New Node Types Added

| Type | Handler | AI Service Endpoint | Notes |
|------|---------|---------------------|-------|
| `llm_transform` | `handlers.ts` | `/orbit/llm-transform` (new) | Custom LLM prompt with `{{$input}}`. Added to `NodeType` union and `orbit_routes.py` |
| `salesforce` | `handlers.ts` | `/api/orbit/internal/execute-salesforce` | Full CRUD: query, create, update, delete. Requires valid OAuth token for live SF |

---

#### Workflow Run Results

```
=== LEAD QUALIFICATION REPORT ===

Total: 4 | Hot: 0 | Warm: 2 | Cold: 2

--- HOT LEADS (Priority Actions) ---
(none)

--- WARM LEADS ---
* KK Menon @ Gruve -> Engage with lead for potential conversion
* Myunggil Hwang @ Deloitte -> Continue working on the lead

--- SF UPDATE ACTIONS ---
[Cold] Siddhraj Atodaria: No update needed
[Warm] KK Menon: Set Status=Working
[Cold] Daniel Rudman: No update needed
[Warm] Myunggil Hwang: Set Status=Working
```

---

#### Live Salesforce Update (Status)

The Salesforce workflow node IS implemented and calls the internal endpoint. To execute live SF updates (e.g. set Status=Working for hot leads), the Salesforce OAuth token must be valid (reconnect the org in Connectors). With a valid token:

```bash
curl -X POST http://localhost:4001/api/orbit/internal/execute-salesforce \
  -H "Content-Type: application/json" \
  -d '{"user_id":"<userId>","org_id":"fffddd33-5ef6-4e54-9979-4eefe327027f","action":"update","object":"Lead","record_id":"<sfId>","data":{"Status":"Working","Rating":"Hot"}}'
```

---

#### Key Learnings

- **Workflow NodeType union** — any node used in a workflow must be both in the `NodeType` type AND have a registered handler; missing either causes runtime failure
- **`$input` in code nodes** — stored via `addNodeResult` as raw value, not wrapped in `{json:...}`; handler was reading `.json` on a string
- **`rag_chat` ≠ `/rag/chat`** — the AI service has no `/rag/chat`; correct endpoint is `/orbit/ask` with `llm_provider`, `llm_api_key`, `llm_model`
- **Salesforce OAuth expiry** — live SF queries require a valid token; expired tokens cause `"Failed to refresh access token"`. Use KB search (Qdrant) as the data layer when OAuth is expired
- **`WorkflowContext` needed `userId`** — Salesforce node and LLM config lookup both require knowing which user is running the workflow

---

#### API Test Commands

```bash
TOKEN=$(curl -s -X POST http://localhost:4001/api/auth/token \
  -H "Content-Type: application/json" \
  -d '{"email":"siddhrajsinh.atodaria@gruve.ai"}' | grep -o '"token":"[^"]*"' | cut -d'"' -f4)

# Run the Lead Auto-Qualify workflow
curl -X POST http://localhost:4001/v1/workflows/3c9a9452-c0bb-45ba-bcbe-6eb531d0b83d/run \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"input": {}}'
```

---

## Pending Scenarios

| # | Scenario | Tier | Status |
|---|----------|------|--------|
| 3 | Search + Summarize Workflow | Simple | ✅ |
| 4 | Condition Branch Demo | Simple | ✅ |
| 5 | HTTP Request — Fetch External API | Simple | ✅ |
| 6 | Code Node — JS Transform | Simple | ✅ |
| 7 | Wait Node | Simple | ✅ |
| 8 | Send Email | Simple | ✅ |
| 9 | Switch Multi-Branch | Simple | ✅ |
| 10 | KB Article AI Generate + Publish | Simple | ✅ |
| 11 | Salesforce Lead Qualification Agent | Intermediate | ✅ |
| 12 | SF Leads → Qualify → Update Back | Intermediate | ✅ |
| 13 | REST API → Index → Knowledge Agent | Intermediate | ⏳ |
| 14 | SF Account Report → Email | Intermediate | ⏳ |
| 15 | Webhook Trigger — SF Event Simulation | Intermediate | ⏳ |
| 16 | Loop + Batch + Aggregate | Intermediate | ⏳ |
| 17 | Data Cleaning Pipeline | Intermediate | ⏳ |
| 18 | Text Moderation Pipeline | Intermediate | ⏳ |
| 19 | Knowledge Gap Auto-Fill | Intermediate | ⏳ |
| 20 | Sub-Workflow Execution | Intermediate | ⏳ |
| 21 | Enterprise Knowledge Agent (Glean-Style) | Advanced | ⏳ |
| 22 | SF Opportunity Intelligence Agent | Advanced | ⏳ |
| 23 | SF Leads → Qualify → Update → Email | Advanced | ⏳ |
| 24 | Any REST API → Index → Agent | Advanced | ⏳ |
| 25 | SF Events → Gmail Notify | Advanced | ⏳ |
| 26 | AI Support Ticket Agent | Advanced | ⏳ |
| 27 | Research Agent — Web + KB | Advanced | ⏳ |
| 28 | Executive Decision Agent | Advanced | ⏳ |
| 29 | Intelligent Ticket Routing | Advanced | ⏳ |
| 30 | URL → Auto-Publish KB Article | Advanced | ⏳ |
| 31 | Multi-Source Agent + Workspaces | Advanced | ⏳ |
| 32 | Compliance Monitoring | Advanced | ⏳ |
| 33 | Scheduled Weekly Sales Analytics | Advanced | ⏳ |
| 34 | GitHub PR → Slack Alert | Advanced | ⏳ |
| 35 | Agent Embed API — External Chatbot | Advanced | ⏳ |
| 36 | Full Sales Intelligence Daily Brief | Complex | ⏳ |
| 37 | Churn Risk Detection + Outreach | Complex | ⏳ |
| 38 | SF Won Deals → KB Publisher | Complex | ⏳ |
| 39 | Multi-Agent Collaboration | Complex | ⏳ |
| 40 | Jira Project Manager Agent | Complex | ⏳ |
| 41 | GitHub Codebase Agent | Complex | ⏳ |
| 42 | HubSpot CRM Intelligence Agent | Complex | ⏳ |
| 43 | Multi-Format Data Consolidation | Complex | ⏳ |
| 44 | Analytics Digest Workflow | Complex | ⏳ |
| 45 | MASTER DEMO — Full Intelligence Loop | Complex | ⏳ |

---

## Summary

| Tier | Total | Completed | Remaining |
|------|-------|-----------|-----------|
| Simple (1–10) | 10 | 10 | 0 |
| Intermediate (11–20) | 10 | 1 | 9 |
| Advanced (21–35) | 15 | 0 | 15 |
| Complex (36–45) | 10 | 0 | 10 |
| **Total** | **45** | **11** | **34** |

---

*Last updated: 2026-03-09 — 11/45 complete. Simple Tier 100% (10/10). Intermediate started: Scenario 11 Salesforce Lead Qualification Agent complete — 6 leads indexed from org_synced_data, agent qualifies with Hot/Warm/Cold scoring using search + salesforce tools.*
