# Go Links API

> Short URL management for knowledge articles and external resources.

## Overview

Go Links provide memorable short URLs that redirect to knowledge articles or external resources. For example, `/go/benefits` can redirect to the HR benefits documentation.

## Base URL

```
/v1/knowledge/go-links
```

## Authentication

All endpoints require Bearer token authentication except the redirect endpoint.

```
Authorization: Bearer <token>
```

---

## Endpoints

### List Go Links

```http
GET /v1/knowledge/go-links
```

Returns all go links for the authenticated user.

**Response:**
```json
{
  "goLinks": [
    {
      "id": "uuid",
      "slug": "benefits",
      "articleId": null,
      "targetUrl": "https://hr.example.com/benefits",
      "clickCount": 42,
      "createdAt": "2024-01-15T10:00:00Z",
      "updatedAt": "2024-01-15T10:00:00Z"
    }
  ]
}
```

---

### Create Go Link

```http
POST /v1/knowledge/go-links
```

**Request Body:**
```json
{
  "slug": "benefits",
  "targetUrl": "https://hr.example.com/benefits",
  "articleId": null
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `slug` | string | Yes | URL-safe identifier (lowercase, alphanumeric, hyphens) |
| `targetUrl` | string | Yes | Destination URL |
| `articleId` | string | No | Link to knowledge article instead of URL |

**Response:** `201 Created`
```json
{
  "goLink": {
    "id": "uuid",
    "slug": "benefits",
    "targetUrl": "https://hr.example.com/benefits",
    "clickCount": 0,
    "createdAt": "2024-01-15T10:00:00Z"
  }
}
```

**Errors:**
- `400` - Invalid slug format or missing required fields
- `409` - Slug already exists

---

### Update Go Link

```http
PATCH /v1/knowledge/go-links/:id
```

**Request Body:**
```json
{
  "slug": "new-slug",
  "targetUrl": "https://new-url.com"
}
```

All fields are optional. Only provided fields will be updated.

**Response:** `200 OK`
```json
{
  "goLink": {
    "id": "uuid",
    "slug": "new-slug",
    "targetUrl": "https://new-url.com",
    "updatedAt": "2024-01-16T10:00:00Z"
  }
}
```

**Errors:**
- `404` - Go link not found
- `409` - New slug already exists

---

### Delete Go Link

```http
DELETE /v1/knowledge/go-links/:id
```

**Response:** `200 OK`
```json
{
  "message": "Go link deleted"
}
```

**Errors:**
- `404` - Go link not found

---

### Redirect (Public)

```http
GET /go/:slug
```

Public endpoint that redirects to the target URL or article.

**Response:** `302 Found`
- Redirects to `targetUrl` if set
- Redirects to `/knowledge/articles/:articleId` if linked to article

**Errors:**
- `404` - Go link not found

---

## Examples

### Create a Go Link

```bash
curl -X POST http://localhost:4001/v1/knowledge/go-links \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "slug": "oncall",
    "targetUrl": "https://wiki.example.com/oncall-runbook"
  }'
```

### Use the Go Link

```bash
# Browser or curl
curl -L http://localhost:4001/go/oncall
# Redirects to https://wiki.example.com/oncall-runbook
```

---

## Slug Rules

- Must be lowercase
- Only alphanumeric characters and hyphens allowed
- Cannot start or end with hyphen
- Maximum 50 characters
- Must be unique per user

**Valid:** `benefits`, `on-call`, `hr-policies-2024`

**Invalid:** `Benefits` (uppercase), `on_call` (underscore), `-start` (starts with hyphen)
