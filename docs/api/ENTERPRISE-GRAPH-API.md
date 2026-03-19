# Enterprise Graph API

> Manage relationships between people, documents, teams, and topics.

## Overview

The Enterprise Graph models organizational relationships to enable intelligent search and recommendations. It tracks:
- **People** - Users and contacts with identity resolution across systems
- **Documents** - Files and articles with authorship/collaboration metadata
- **Teams** - Groups and channels from Slack, MS Teams, etc.
- **Topics** - Knowledge categories and tags
- **Relationships** - Connections between entities (authored, viewed, member_of, etc.)

## Base URL

```
/v1/graph
```

## Authentication

All endpoints require Bearer token authentication. Some require admin permissions.

---

## Entity Types

| Type | Description |
|------|-------------|
| `person` | A user or contact |
| `document` | A file, article, or page |
| `team` | A group or channel |
| `topic` | A knowledge category |

## Relationship Types

| Type | From | To | Description |
|------|------|-----|-------------|
| `authored` | person | document | Person created the document |
| `edited` | person | document | Person edited the document |
| `viewed` | person | document | Person viewed the document |
| `mentioned_in` | person | document | Person mentioned in document |
| `member_of` | person | team | Person belongs to team |
| `reports_to` | person | person | Org hierarchy |
| `relates_to` | document | document | Related documents |
| `tagged_with` | document | topic | Document categorization |
| `sourced_from` | document | string | External source |

---

## Endpoints

### Persons

#### List Persons

```http
GET /v1/graph/persons
```

Query Parameters:
| Param | Type | Description |
|-------|------|-------------|
| `search` | string | Filter by name or email |
| `limit` | number | Max results (default: 50) |
| `offset` | number | Pagination offset |

**Response:**
```json
{
  "persons": [
    {
      "id": "uuid",
      "email": "john@example.com",
      "name": "John Doe",
      "slackId": "U123ABC",
      "googleId": null,
      "msGraphId": null,
      "createdAt": "2024-01-15T10:00:00Z"
    }
  ],
  "total": 100
}
```

#### Create/Update Person

```http
POST /v1/graph/persons
```

Uses upsert logic - updates if email exists, creates otherwise.

**Request Body:**
```json
{
  "email": "john@example.com",
  "name": "John Doe",
  "slackId": "U123ABC",
  "googleId": "google-123",
  "msGraphId": "ms-456"
}
```

**Response:** `200 OK`
```json
{
  "person": {
    "id": "uuid",
    "email": "john@example.com",
    "name": "John Doe"
  }
}
```

#### Resolve Person Identity

```http
POST /v1/graph/resolve-person
```

Find a person by any known identifier (cross-system identity resolution).

**Request Body:**
```json
{
  "email": "john@example.com",
  "slackId": "U123ABC",
  "googleId": "google-123"
}
```

Provide any combination of identifiers.

**Response:**
```json
{
  "person": {
    "id": "uuid",
    "email": "john@example.com",
    "name": "John Doe",
    "slackId": "U123ABC"
  },
  "matched_by": "email"
}
```

---

### Documents

#### Create/Update Document

```http
POST /v1/graph/documents
```

**Request Body:**
```json
{
  "sourceType": "confluence",
  "sourceId": "page-123",
  "title": "Engineering Handbook",
  "url": "https://wiki.example.com/handbook"
}
```

**Response:**
```json
{
  "document": {
    "id": "uuid",
    "sourceType": "confluence",
    "sourceId": "page-123",
    "title": "Engineering Handbook"
  }
}
```

---

### Relationships

#### Create Relationship

```http
POST /v1/graph/relationships
```

**Request Body:**
```json
{
  "fromType": "person",
  "fromId": "person-uuid",
  "toType": "document",
  "toId": "document-uuid",
  "relationType": "authored",
  "metadata": {
    "role": "primary_author"
  }
}
```

**Response:**
```json
{
  "relationship": {
    "id": "uuid",
    "fromType": "person",
    "fromId": "person-uuid",
    "toType": "document",
    "toId": "document-uuid",
    "relationType": "authored",
    "createdAt": "2024-01-15T10:00:00Z"
  }
}
```

---

### Teams

#### Create/Update Team

```http
POST /v1/graph/teams
```

**Request Body:**
```json
{
  "name": "Engineering",
  "slackChannelId": "C123ABC",
  "msTeamId": null
}
```

---

### Topics

#### Create/Update Topic

```http
POST /v1/graph/topics
```

**Request Body:**
```json
{
  "name": "React",
  "description": "Frontend framework documentation"
}
```

---

### Graph Boosts

#### Get Personalization Boosts

```http
GET /v1/graph/boosts
```

Returns personalized ranking boosts based on user's graph relationships.

**Response:**
```json
{
  "documentBoosts": {
    "doc-uuid-1": 1.3,
    "doc-uuid-2": 1.15
  },
  "topicBoosts": {
    "React": 1.2,
    "TypeScript": 1.1
  }
}
```

Use these boosts to personalize search results:
- Documents authored by teammates get +30% boost
- Topics your team works on get +20% boost
- Recently viewed documents get +15% boost

---

## Graph Queries

### Get Person's Documents

```http
GET /v1/graph/persons/:id/documents
```

Returns documents authored/edited by person.

### Get Document Collaborators

```http
GET /v1/graph/documents/:id/collaborators
```

Returns people who worked on the document.

### Get Person's Network

```http
GET /v1/graph/persons/:id/network
```

Returns connected people (teammates, collaborators).

### Get Related Documents

```http
GET /v1/graph/documents/:id/related
```

Returns documents related by topic or collaboration.

---

## Examples

### Track Document Authorship

```bash
# 1. Create/update person
curl -X POST http://localhost:4001/v1/graph/persons \
  -H "Authorization: Bearer <token>" \
  -d '{"email": "jane@example.com", "name": "Jane Smith"}'

# 2. Create document
curl -X POST http://localhost:4001/v1/graph/documents \
  -H "Authorization: Bearer <token>" \
  -d '{"sourceType": "notion", "sourceId": "page-456", "title": "API Guide"}'

# 3. Create authored relationship
curl -X POST http://localhost:4001/v1/graph/relationships \
  -H "Authorization: Bearer <token>" \
  -d '{
    "fromType": "person",
    "fromId": "<person-id>",
    "toType": "document", 
    "toId": "<document-id>",
    "relationType": "authored"
  }'
```

### Apply Graph Boosts to Search

```python
# Get user's graph boosts
boosts = api.get("/v1/graph/boosts")

# Apply to search results
for result in search_results:
    if result.id in boosts["documentBoosts"]:
        result.score *= boosts["documentBoosts"][result.id]
```
