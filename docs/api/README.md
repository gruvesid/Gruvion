# Gruveon API Documentation

> Complete API reference for the Gruveon platform.

## Overview

Gruveon provides a RESTful API for:
- Knowledge management and search
- AI-powered workflows
- Organization analytics
- Enterprise integrations

## Base URL

```
http://localhost:4001/v1
```

Production: `https://api.gruveon.io/v1`

## Authentication

All API requests require Bearer token authentication:

```bash
curl -H "Authorization: Bearer <your-token>" \
  https://api.gruveon.io/v1/...
```

---

## API Reference

### Core APIs

| API | Description | Documentation |
|-----|-------------|---------------|
| **Knowledge** | Articles, search, indexing | [Knowledge API](./KNOWLEDGE-API.md) |
| **Orbit** | Vector operations, collections | [Orbit API](./ORBIT-API.md) |
| **Agents** | AI agents and workflows | [Agents API](./AGENTS-API.md) |

### New Feature APIs

| API | Description | Documentation |
|-----|-------------|---------------|
| **Go Links** | Short URL management | [Go Links API](./GO-LINKS-API.md) |
| **Enterprise Graph** | People, teams, relationships | [Enterprise Graph API](./ENTERPRISE-GRAPH-API.md) |
| **Personalization** | Activity tracking, boosts | [Personalization API](./PERSONALIZATION-API.md) |
| **Analytics & Costs** | Usage tracking, billing | [Analytics Cost API](./ANALYTICS-COST-API.md) |

### Additional APIs

| API | Description | Documentation |
|-----|-------------|---------------|
| **Connectors** | Data source integrations | [Connectors API](./CONNECTORS-API.md) |
| **Workflows** | Automation pipelines | [Workflows API](./WORKFLOWS-API.md) |

---

## Quick Start

### 1. Get an API Token

```bash
curl -X POST https://api.gruveon.io/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email": "user@example.com", "password": "..."}'
```

### 2. Search Knowledge

```bash
curl "https://api.gruveon.io/v1/knowledge/search?q=deployment" \
  -H "Authorization: Bearer <token>"
```

### 3. Create a Go Link

```bash
curl -X POST https://api.gruveon.io/v1/knowledge/go-links \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{"slug": "deploy", "targetUrl": "https://wiki.example.com/deploy"}'
```

---

## Common Patterns

### Pagination

Most list endpoints support pagination:

```bash
GET /v1/resource?limit=20&offset=40
```

Response includes total count:
```json
{
  "items": [...],
  "total": 150,
  "limit": 20,
  "offset": 40
}
```

### Filtering

Use query parameters for filtering:

```bash
GET /v1/knowledge/articles?source=confluence&status=published
```

### Sorting

Use `sortBy` and `sortOrder`:

```bash
GET /v1/knowledge/articles?sortBy=updatedAt&sortOrder=desc
```

### Error Handling

All errors return consistent format:

```json
{
  "error": {
    "code": "INVALID_REQUEST",
    "message": "Missing required field: slug",
    "details": {
      "field": "slug",
      "constraint": "required"
    }
  }
}
```

---

## HTTP Status Codes

| Code | Description |
|------|-------------|
| `200` | Success |
| `201` | Created |
| `204` | No Content (successful delete) |
| `400` | Bad Request - Invalid parameters |
| `401` | Unauthorized - Invalid or missing token |
| `403` | Forbidden - Insufficient permissions |
| `404` | Not Found |
| `409` | Conflict - Resource already exists |
| `429` | Rate Limited |
| `500` | Internal Server Error |

---

## Rate Limiting

API requests are rate limited per user:

| Tier | Requests/min | Tokens/day |
|------|--------------|------------|
| Free | 60 | 100,000 |
| Pro | 300 | 1,000,000 |
| Enterprise | 1000 | Unlimited |

Rate limit headers:
```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 45
X-RateLimit-Reset: 1705312800
```

---

## SDKs & Libraries

- **JavaScript/TypeScript**: `npm install @gruveon/sdk`
- **Python**: `pip install gruveon`
- **Go**: `go get github.com/gruveon/go-sdk`

### Example (JavaScript)

```javascript
import { Gruveon } from '@gruveon/sdk';

const client = new Gruveon({ apiKey: process.env.GRUVEON_API_KEY });

// Search
const results = await client.knowledge.search('deployment guide');

// Create Go Link
await client.goLinks.create({
  slug: 'deploy',
  targetUrl: 'https://wiki.example.com/deploy'
});
```

---

## Webhooks

Configure webhooks for real-time events:

```bash
POST /v1/webhooks
{
  "url": "https://your-app.com/webhook",
  "events": ["document.indexed", "workflow.completed"],
  "secret": "your-webhook-secret"
}
```

Events are signed with HMAC-SHA256:
```
X-Gruveon-Signature: sha256=abc123...
```

---

---

## OpenAPI Specifications

Machine-readable API specs are available in the `openapi/` folder for code generation:

| Spec | Description |
|------|-------------|
| [gruveon-api.yaml](./openapi/gruveon-api.yaml) | Main index with auth |
| [go-links.yaml](./openapi/go-links.yaml) | Go Links API |
| [enterprise-graph.yaml](./openapi/enterprise-graph.yaml) | Enterprise Graph API |
| [personalization.yaml](./openapi/personalization.yaml) | Personalization API |
| [analytics-costs.yaml](./openapi/analytics-costs.yaml) | Analytics & Costs API |
| [orbit.yaml](./openapi/orbit.yaml) | Vector Operations API |
| [workflows.yaml](./openapi/workflows.yaml) | Workflows API |

### Generate TypeScript Types

```bash
npx openapi-typescript docs/api/openapi/gruveon-api.yaml -o generated/api-types.ts
```

### View in Swagger UI

```bash
docker run -p 8080:8080 \
  -e SWAGGER_JSON=/specs/gruveon-api.yaml \
  -v $(pwd)/docs/api/openapi:/specs \
  swaggerapi/swagger-ui
```

---

## Support

- **Documentation**: https://docs.gruveon.io
- **API Status**: https://status.gruveon.io
- **Support**: support@gruveon.io
