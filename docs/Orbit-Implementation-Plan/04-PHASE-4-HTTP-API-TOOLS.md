# Phase 4: HTTP & API Tools

> Extend HTTP capabilities toward n8n/Workato level.

## Scope

| Node | Description | Priority |
|------|-------------|----------|
| Respond to Webhook | Return HTTP response from webhook trigger | High |
| OAuth2 API | OAuth2-authenticated API calls | High |
| GraphQL | GraphQL query node | Medium |
| OpenAPI | Generate nodes from OpenAPI spec | Low (future) |
| cURL via Execute Command | Run cURL in sandbox | Low |

## Implementation

### Respond to Webhook
- Webhook trigger must support "respond" mode: workflow step returns status + body.
- Requires async workflow execution model (hold connection until step completes).

### OAuth2 API
- Reuse connector OAuth2 flow; store tokens in vault.
- HTTP Request node gains "OAuth2" auth type + connector selection.

### GraphQL
- HTTP Request with method POST, Content-Type application/json.
- Dedicated UI: query + variables; same backend as HTTP Request.

## Implementation Status

- **GraphQL** ✓ — Dedicated node with query + variables + headers. POSTs to endpoint.
- **Respond to Webhook** ✓ — Add `?respond=body` or header `X-Webhook-Respond: body` to Orbit webhook. Returns `final_output` as HTTP response body (JSON or text).
- **OAuth2 API** — Deferred (requires connector/vault integration).

## Estimate

**4–6 hours**
