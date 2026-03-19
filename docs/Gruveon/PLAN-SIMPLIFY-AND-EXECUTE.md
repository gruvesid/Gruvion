# Glean: Simplify, Add REST/Salesforce, Embed

## Goals
- Easy to use, easy to understand, error-free, visible everything
- World-class indexing API with live status and call history
- Embed agents on any website via code snippet
- HTTP/REST step (n8n-style) to integrate any API
- Salesforce connector everywhere: index data + CRUD in workflows
- Lightweight, best product

---

## Phase 1: Live Status & Call History
- [x] Jobs already have progress, total_chunks, processed_chunks
- [ ] Add "Indexing History" section in Data Sources tab — full job list with status, duration, error
- [ ] Poll job status during indexing (already exists); enhance UI to show per-call status

## Phase 2: Indexed Data Explorer
- [ ] Add "View indexed content" per source — sample chunks or count
- [ ] API: GET /api/glean/sources/:id/chunks (returns sample from export with source filter)

## Phase 3: Embeddable Agent Widget
- [ ] Generate embed API key per agent
- [ ] Public chat API: POST /api/public/glean/chat (API key auth)
- [ ] Embed script: embed.js + snippet `<script src="..." data-agent-id data-api-key>`

## Phase 4: HTTP/REST Step (n8n-style)
- [ ] Add workflow step type "http" — URL, method (GET/POST/PUT/PATCH/DELETE), headers, body
- [ ] Support template vars: {{input}}, {{steps.N.output}}

## Phase 5: Salesforce CRUD in Workflows
- [ ] Add workflow step type "salesforce" — action (query/create/update/delete), org, object, data
- [ ] Node API executes Salesforce steps (has OAuth client)

## Phase 6: Salesforce in Data Sources
- [x] Already have Salesforce indexing
- [ ] Ensure field picker and CRUD docs are clear
