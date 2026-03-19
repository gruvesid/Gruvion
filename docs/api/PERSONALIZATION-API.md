# Personalization API

> User activity tracking and search result personalization.

## Overview

The Personalization API tracks user behavior to improve search relevance:

- **Activity Tracking** - Record document views, searches, and interactions
- **Click Signals** - Track which search results users click
- **Source Preferences** - Learn which content sources users prefer
- **Personalized Boosts** - Apply user-specific ranking adjustments

## Base URL

```
/v1/analytics
```

## Authentication

All endpoints require Bearer token authentication.

---

## Concepts

### Activity Types

| Type | Description |
|------|-------------|
| `view` | User viewed a document |
| `search` | User performed a search |
| `click` | User clicked a search result |
| `share` | User shared a document |
| `bookmark` | User bookmarked a document |

### Resource Types

| Type | Description |
|------|-------------|
| `document` | Knowledge base document |
| `article` | Knowledge article |
| `file` | Uploaded file |
| `url` | External URL |
| `message` | Slack/Teams message |

### Personalization Signals

Signals are computed from activity history:

| Signal | Source | Boost |
|--------|--------|-------|
| `recentDocuments` | Last 100 viewed docs | +20% recency decay |
| `topSources` | Most accessed sources | +15% frequency |
| `clickSignals` | Result click patterns | +25% relevance |

---

## Endpoints

### Record Activity

```http
POST /v1/analytics/activity
```

Track user activity for personalization.

**Request Body:**
```json
{
  "activityType": "view",
  "resourceType": "document",
  "resourceId": "doc-123",
  "resourceTitle": "Engineering Handbook",
  "sourceType": "confluence",
  "collectionName": "engineering-docs",
  "metadata": {
    "duration": 120,
    "scrollDepth": 0.75
  }
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `activityType` | string | Yes | Type of activity |
| `resourceType` | string | Yes | Type of resource |
| `resourceId` | string | Yes | Resource identifier |
| `resourceTitle` | string | No | Display title |
| `sourceType` | string | No | Source system |
| `collectionName` | string | No | Vector collection |
| `metadata` | object | No | Additional context |

**Response:** `201 Created`
```json
{
  "message": "Activity recorded",
  "activityId": "uuid"
}
```

---

### Record Click Signal

```http
POST /v1/analytics/click
```

Track search result clicks for relevance learning.

**Request Body:**
```json
{
  "query": "deployment guide",
  "resultId": "doc-456",
  "resultPosition": 3,
  "resultScore": 0.87,
  "collection": "engineering-docs"
}
```

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `query` | string | Yes | Search query |
| `resultId` | string | Yes | Clicked result ID |
| `resultPosition` | number | Yes | Position in results (1-indexed) |
| `resultScore` | number | No | Original relevance score |
| `collection` | string | No | Collection searched |

**Response:** `201 Created`

---

### Get Personalization Signals

```http
GET /v1/analytics/personalization
```

Retrieve user's current personalization signals.

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| `query` | string | Optional query for contextual boosts |

**Response:**
```json
{
  "signals": {
    "recentDocuments": [
      {
        "resourceId": "doc-123",
        "title": "Engineering Handbook",
        "viewedAt": "2024-01-15T10:00:00Z",
        "viewCount": 5
      }
    ],
    "topSources": [
      {
        "sourceType": "confluence",
        "accessCount": 45,
        "lastAccessed": "2024-01-15T10:00:00Z"
      },
      {
        "sourceType": "notion",
        "accessCount": 32,
        "lastAccessed": "2024-01-14T15:00:00Z"
      }
    ],
    "clickSignals": [
      {
        "query": "deployment",
        "resultId": "doc-456",
        "clickCount": 3
      }
    ]
  },
  "boosts": {
    "documentBoosts": {
      "doc-123": 1.2,
      "doc-456": 1.15
    },
    "sourceBoosts": {
      "confluence": 1.15,
      "notion": 1.1
    }
  }
}
```

---

### Apply Personalization to Search

```http
POST /v1/analytics/personalize-results
```

Apply personalization boosts to search results.

**Request Body:**
```json
{
  "query": "deployment guide",
  "results": [
    {
      "source_id": "doc-123",
      "source_type": "confluence",
      "score": 0.85,
      "title": "Deployment Guide"
    },
    {
      "source_id": "doc-456",
      "source_type": "notion",
      "score": 0.82,
      "title": "CI/CD Pipeline"
    }
  ]
}
```

**Response:**
```json
{
  "results": [
    {
      "source_id": "doc-456",
      "source_type": "notion",
      "score": 0.82,
      "personalized_score": 0.94,
      "title": "CI/CD Pipeline"
    },
    {
      "source_id": "doc-123",
      "source_type": "confluence",
      "score": 0.85,
      "personalized_score": 0.89,
      "title": "Deployment Guide"
    }
  ],
  "boosts_applied": {
    "doc-456": 1.15,
    "confluence": 1.05
  }
}
```

Results are re-sorted by `personalized_score`.

---

### Clear Personalization Data

```http
DELETE /v1/analytics/personalization
```

Clear all personalization signals for the user.

**Response:** `200 OK`
```json
{
  "message": "Personalization data cleared",
  "deleted": {
    "activities": 156,
    "clickSignals": 42,
    "sourcePreferences": 8
  }
}
```

---

## Boost Calculation

### Document Boost Formula

```
boost = base_boost * recency_factor * frequency_factor

recency_factor = e^(-days_since_view / 30)  // 30-day half-life
frequency_factor = min(1 + (view_count * 0.05), 1.5)  // Max 50% boost
```

### Source Boost Formula

```
boost = 1 + (source_fraction * 0.2)  // Max 20% boost

source_fraction = source_access_count / total_access_count
```

### Click Signal Boost

```
boost = 1 + (click_count * 0.1)  // 10% per click, max 50%
```

---

## Integration Examples

### Track Document View

```javascript
// When user views a document
await fetch('/v1/analytics/activity', {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${token}` },
  body: JSON.stringify({
    activityType: 'view',
    resourceType: 'document',
    resourceId: document.id,
    resourceTitle: document.title,
    sourceType: document.source
  })
});
```

### Personalized Search

```javascript
// 1. Get search results
const results = await searchApi.query(query);

// 2. Apply personalization
const personalized = await fetch('/v1/analytics/personalize-results', {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${token}` },
  body: JSON.stringify({ query, results })
});

// 3. Display personalized results
displayResults(personalized.results);
```

### Track Click and Learn

```javascript
// When user clicks a search result
await fetch('/v1/analytics/click', {
  method: 'POST',
  headers: { 'Authorization': `Bearer ${token}` },
  body: JSON.stringify({
    query: currentQuery,
    resultId: result.id,
    resultPosition: position,
    resultScore: result.score
  })
});
```

---

## Privacy Considerations

- Activity data is stored per-user and never shared
- Users can clear their personalization data at any time
- Data is automatically pruned after 90 days
- Aggregated (anonymized) data may be used for global ranking improvements
