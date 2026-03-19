# Workflows API

> Automation pipelines with AI-powered nodes and error handling.

## Overview

The Workflows API enables:

- **Visual Workflows** - Connect nodes to create automation pipelines
- **AI Nodes** - LLM-powered transformations and decisions
- **Sandboxed Code** - Safe JavaScript execution for custom logic
- **Error Handling** - Retry policies and error workflows
- **Triggers** - Webhooks, schedules, and event-driven execution

## Base URL

```
/v1/workflows
```

---

## Workflow Structure

A workflow consists of:
- **Nodes** - Processing steps (AI, code, connectors)
- **Edges** - Connections between nodes
- **Trigger** - How the workflow starts
- **Error Config** - Retry and error handling settings

```json
{
  "id": "wf-123",
  "name": "Document Processor",
  "trigger": {
    "type": "webhook",
    "config": {}
  },
  "nodes": [...],
  "edges": [...],
  "errorConfig": {
    "retryCount": 3,
    "errorWorkflowId": "wf-error-handler"
  }
}
```

---

## Endpoints

### List Workflows

```http
GET /v1/workflows
```

**Response:**
```json
{
  "workflows": [
    {
      "id": "wf-123",
      "name": "Document Processor",
      "status": "active",
      "lastRun": "2024-01-15T10:00:00Z",
      "runCount": 45
    }
  ]
}
```

### Create Workflow

```http
POST /v1/workflows
```

**Request Body:**
```json
{
  "name": "Document Processor",
  "description": "Process and index incoming documents",
  "trigger": {
    "type": "webhook"
  },
  "nodes": [
    {
      "id": "node-1",
      "type": "input",
      "config": {}
    },
    {
      "id": "node-2",
      "type": "code",
      "config": {
        "code": "return { processed: input.text.toUpperCase() };"
      }
    }
  ],
  "edges": [
    { "source": "node-1", "target": "node-2" }
  ]
}
```

### Execute Workflow

```http
POST /v1/workflows/:id/execute
```

**Request Body:**
```json
{
  "input": {
    "text": "Hello World",
    "metadata": {}
  },
  "async": false
}
```

**Response:**
```json
{
  "runId": "run-456",
  "status": "completed",
  "output": {
    "processed": "HELLO WORLD"
  },
  "duration_ms": 125
}
```

---

## Node Types

### Input Node

Starting point for workflow data.

```json
{
  "id": "input",
  "type": "input",
  "config": {
    "schema": {
      "type": "object",
      "properties": {
        "text": { "type": "string" }
      }
    }
  }
}
```

### AI Node

LLM-powered processing.

```json
{
  "id": "ai-summarize",
  "type": "ai",
  "config": {
    "model": "gpt-4-turbo",
    "prompt": "Summarize this document: {{input.text}}",
    "maxTokens": 500
  }
}
```

### Code Node (Sandboxed)

Execute custom JavaScript safely.

```json
{
  "id": "transform",
  "type": "code",
  "config": {
    "code": "const items = input.data.map(x => x.name); return { items, count: items.length };",
    "timeout": 5000,
    "memoryLimit": "50mb"
  }
}
```

### Connector Node

Interact with external systems.

```json
{
  "id": "slack-notify",
  "type": "connector",
  "config": {
    "connector": "slack",
    "action": "sendMessage",
    "params": {
      "channel": "#alerts",
      "text": "{{input.message}}"
    }
  }
}
```

### Condition Node

Branch based on conditions.

```json
{
  "id": "check-status",
  "type": "condition",
  "config": {
    "expression": "input.score > 0.8",
    "trueTarget": "node-success",
    "falseTarget": "node-review"
  }
}
```

---

## Sandboxed Code Execution

### Security Model

Code nodes run in an isolated VM with:
- **No file system access**
- **No network access**
- **Limited memory** (default 50MB)
- **Execution timeout** (default 5 seconds)
- **No require/import**

### Available Context

```javascript
// Input from previous node
const data = input.data;

// Workflow metadata
const runId = workflow.runId;
const nodeId = workflow.nodeId;

// Built-in utilities
const result = utils.hash('sha256', 'text');
const id = utils.uuid();
const parsed = utils.parseJson('{"a":1}');
```

### Built-in Functions

| Function | Description |
|----------|-------------|
| `utils.uuid()` | Generate UUID v4 |
| `utils.hash(algo, text)` | Hash (md5, sha256) |
| `utils.parseJson(str)` | Safe JSON parse |
| `utils.stringify(obj)` | JSON stringify |
| `utils.base64Encode(str)` | Base64 encode |
| `utils.base64Decode(str)` | Base64 decode |
| `utils.truncate(str, len)` | Truncate string |
| `utils.slugify(str)` | URL-safe slug |

### Example Code Node

```javascript
// Transform and validate data
const items = input.items.filter(item => item.active);

if (items.length === 0) {
  throw new Error('No active items found');
}

const summary = {
  count: items.length,
  ids: items.map(i => i.id),
  processedAt: new Date().toISOString()
};

return summary;
```

---

## Error Handling

### Retry Configuration

```http
PUT /v1/workflows/:id/retry-config
```

**Request Body:**
```json
{
  "maxRetries": 3,
  "backoffType": "exponential",
  "initialDelay": 1000,
  "maxDelay": 30000,
  "retryableErrors": ["TIMEOUT", "RATE_LIMITED", "NETWORK_ERROR"]
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `maxRetries` | number | 3 | Max retry attempts |
| `backoffType` | string | `exponential` | `fixed`, `linear`, `exponential` |
| `initialDelay` | number | 1000 | First retry delay (ms) |
| `maxDelay` | number | 30000 | Max delay between retries |
| `retryableErrors` | array | all | Error types to retry |

### Backoff Calculation

```
exponential: delay = min(initialDelay * 2^attempt, maxDelay)
linear: delay = min(initialDelay * attempt, maxDelay)  
fixed: delay = initialDelay
```

### Error Workflow

Configure a workflow to handle failures:

```http
PUT /v1/workflows/:id/error-workflow
```

**Request Body:**
```json
{
  "errorWorkflowId": "wf-error-handler"
}
```

The error workflow receives:

```json
{
  "error": {
    "type": "EXECUTION_ERROR",
    "message": "Division by zero",
    "nodeId": "transform",
    "stack": "..."
  },
  "workflow": {
    "id": "wf-123",
    "name": "Document Processor"
  },
  "run": {
    "id": "run-456",
    "input": {...},
    "retryCount": 3
  }
}
```

---

## Workflow Runs

### List Runs

```http
GET /v1/workflows/:id/runs
```

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| `status` | string | `pending`, `running`, `completed`, `failed` |
| `limit` | number | Max results |
| `since` | string | ISO date |

**Response:**
```json
{
  "runs": [
    {
      "id": "run-456",
      "status": "completed",
      "startedAt": "2024-01-15T10:00:00Z",
      "completedAt": "2024-01-15T10:00:02Z",
      "duration_ms": 2150
    }
  ]
}
```

### Get Run Details

```http
GET /v1/workflows/:id/runs/:runId
```

**Response:**
```json
{
  "run": {
    "id": "run-456",
    "status": "completed",
    "input": {...},
    "output": {...},
    "nodeExecutions": [
      {
        "nodeId": "transform",
        "status": "completed",
        "duration_ms": 45,
        "output": {...}
      }
    ]
  }
}
```

### Retry Failed Run

```http
POST /v1/workflows/:id/runs/:runId/retry
```

---

## Triggers

### Webhook Trigger

```json
{
  "trigger": {
    "type": "webhook",
    "config": {
      "secret": "webhook-secret-123"
    }
  }
}
```

Call: `POST /v1/workflows/:id/webhook`

### Schedule Trigger

```json
{
  "trigger": {
    "type": "schedule",
    "config": {
      "cron": "0 9 * * MON-FRI",
      "timezone": "America/New_York"
    }
  }
}
```

### Event Trigger

```json
{
  "trigger": {
    "type": "event",
    "config": {
      "event": "document.indexed",
      "filters": {
        "source": "confluence"
      }
    }
  }
}
```

---

## Examples

### Document Processing Workflow

```bash
curl -X POST http://localhost:4001/v1/workflows \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Process and Notify",
    "trigger": {"type": "webhook"},
    "nodes": [
      {"id": "input", "type": "input"},
      {
        "id": "summarize",
        "type": "ai",
        "config": {
          "model": "gpt-4-turbo",
          "prompt": "Summarize: {{input.text}}"
        }
      },
      {
        "id": "notify",
        "type": "connector",
        "config": {
          "connector": "slack",
          "action": "sendMessage",
          "params": {
            "channel": "#updates",
            "text": "Summary: {{summarize.output}}"
          }
        }
      }
    ],
    "edges": [
      {"source": "input", "target": "summarize"},
      {"source": "summarize", "target": "notify"}
    ],
    "errorConfig": {
      "maxRetries": 3,
      "errorWorkflowId": "wf-error-handler"
    }
  }'
```

### Execute via Webhook

```bash
curl -X POST http://localhost:4001/v1/workflows/wf-123/webhook \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: webhook-secret-123" \
  -d '{
    "text": "Long document content here..."
  }'
```
