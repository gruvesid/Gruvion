# Agent Builder & Workflow Engine

> Inspired by Glean Agents (Plan-Eval-Adapt-Execute), n8n (visual workflow automation), and Workato (enterprise iPaaS).

---

## 1. Agent System (Glean-Inspired)

### 1.1 Agent Architecture

```
User Request: "Find all overdue invoices and send a summary to the finance team on Slack"
     |
     v
+----------+
|   PLAN   |  1. Search invoices in Salesforce with status=overdue
|          |  2. Aggregate by amount and days overdue
|          |  3. Format summary report
|          |  4. Send to #finance-team Slack channel
+----------+
     |
     v
+----------+
|   EVAL   |  - Does user have access to Salesforce invoice data? ✓
|          |  - Does user have permission to post to #finance-team? ✓
|          |  - Is the plan safe (no destructive actions)? ✓
|          |  - Confidence: HIGH
+----------+
     |
     v
+----------+
|  ADAPT   |  Plan is valid, no changes needed.
|          |  (If Salesforce was down → adapt: "check local cache instead")
+----------+
     |
     v
+----------+
| EXECUTE  |  Step 1: Search → found 23 overdue invoices
|          |  Step 2: Aggregate → $145,000 total, avg 15 days overdue
|          |  Step 3: Format → markdown table
|          |  Step 4: Send → posted to #finance-team ✓
+----------+
     |
     v (loop back if step fails)
```

### 1.2 Agent Configuration

```typescript
interface AgentConfig {
  id: string;
  orgId: string;
  name: string;                          // "Finance Assistant"
  description: string;                   // "Helps with invoice tracking and financial reports"

  // System prompt
  systemPrompt: string;                  // Custom instructions for the agent

  // Available tools
  tools: {
    builtin: string[];                   // ['search', 'rag_chat', 'summarize', 'calculate']
    dataSources: string[];               // ['salesforce', 'slack', 'gdrive']
    customTools: CustomTool[];           // User-defined API tools
  };

  // Guardrails
  guardrails: {
    maxStepsPerExecution: number;        // Default: 10
    requireApprovalFor: string[];        // ['send_message', 'create_record', 'delete']
    blockedTopics: string[];             // ['salary', 'termination', 'legal']
    allowedDataSources: string[];        // Whitelist of accessible sources
    maxTokensPerResponse: number;        // Cost control
  };

  // Model preference
  modelConfig: {
    provider: string;                    // 'openai' | 'anthropic' | 'google'
    model: string;                       // 'gpt-4o' | 'claude-sonnet-4-5' | etc.
    temperature: number;                 // 0.0 - 1.0
    maxTokens: number;
  };

  // Access control
  isPublic: boolean;                     // Exposed via API endpoint?
  apiKey?: string;                       // For external access
  allowedUsers?: string[];               // Who can use this agent
}
```

### 1.3 Agent Tools Registry

| Tool Category | Tools | Description |
|--------------|-------|-------------|
| **Search** | `vector_search`, `keyword_search`, `hybrid_search` | Search indexed content |
| **RAG** | `rag_answer`, `summarize_document`, `extract_info` | LLM-powered analysis |
| **Data** | `query_salesforce`, `query_database`, `read_spreadsheet` | Read from data sources |
| **Actions** | `send_slack`, `send_email`, `create_ticket`, `update_record` | Write to external systems |
| **Compute** | `calculate`, `aggregate`, `filter`, `sort` | Data manipulation |
| **Code** | `run_python`, `run_javascript` | Code execution (sandboxed) |
| **Knowledge** | `search_kb`, `create_article`, `update_article` | Knowledge base operations |

### 1.4 Custom Tool Definition

Users can register custom API tools that agents can call:

```typescript
interface CustomTool {
  name: string;                          // "get_weather"
  description: string;                   // "Get current weather for a city"
  endpoint: {
    method: 'GET' | 'POST' | 'PUT' | 'DELETE';
    url: string;                         // "https://api.weather.com/v1/current"
    headers?: Record<string, string>;    // Auth headers
  };
  parameters: {
    name: string;
    type: 'string' | 'number' | 'boolean';
    description: string;
    required: boolean;
  }[];
  responseMapping?: {                    // Map API response to tool output
    resultField: string;                 // "data.temperature"
    errorField: string;                  // "error.message"
  };
}
```

### 1.5 Agent Execution Engine

```typescript
// Core execution loop
async function executeAgent(
  agent: AgentConfig,
  userMessage: string,
  context: { userId: string; orgId: string; history: Message[] }
): AsyncGenerator<AgentEvent> {

  // Step 1: PLAN
  const plan = await planSteps(agent, userMessage, context);
  yield { type: 'plan', steps: plan.steps };

  // Step 2: EVAL
  const evalResult = await evaluatePlan(plan, context);
  if (evalResult.requiresApproval) {
    yield { type: 'approval_needed', actions: evalResult.pendingApprovals };
    const approval = await waitForApproval();
    if (!approval.approved) {
      yield { type: 'cancelled', reason: 'User denied approval' };
      return;
    }
  }

  // Step 3: EXECUTE (with ADAPT on failure)
  for (const step of plan.steps) {
    yield { type: 'step_start', step: step.description };

    try {
      const result = await executeStep(step, agent.tools, context);
      yield { type: 'step_complete', step: step.description, result };
    } catch (error) {
      // ADAPT: try to recover
      const adapted = await adaptPlan(plan, step, error, context);
      if (adapted) {
        yield { type: 'adapted', oldStep: step.description, newStep: adapted.description };
        const result = await executeStep(adapted, agent.tools, context);
        yield { type: 'step_complete', step: adapted.description, result };
      } else {
        yield { type: 'step_failed', step: step.description, error: error.message };
      }
    }
  }

  // Step 4: Synthesize final answer
  const answer = await synthesizeAnswer(plan, context);
  yield { type: 'answer', content: answer.text, citations: answer.citations };
}
```

### 1.6 Agent API Endpoints

```
POST   /api/v1/agents                     # Create agent
GET    /api/v1/agents                     # List agents
GET    /api/v1/agents/:id                 # Get agent details
PUT    /api/v1/agents/:id                 # Update agent
DELETE /api/v1/agents/:id                 # Delete agent

POST   /api/v1/agents/:id/execute         # Execute agent (returns SSE stream)
POST   /api/v1/agents/:id/approve/:runId  # Approve pending action
GET    /api/v1/agents/:id/runs            # List execution runs
GET    /api/v1/agents/:id/runs/:runId     # Get run details

# External API (for exposing agents to other systems)
POST   /api/v1/external/agents/:apiKey/chat  # External access via API key
```

---

## 2. Workflow Engine (n8n-Inspired)

### 2.1 Core Concepts

| Concept | Description | n8n Equivalent |
|---------|------------|----------------|
| **Workflow** | A directed graph of nodes connected by edges | Workflow |
| **Node** | A single operation (trigger, action, logic) | Node |
| **Connection** | Data flow between nodes (output → input) | Connection |
| **Trigger** | What starts the workflow (webhook, schedule, event) | Trigger node |
| **Execution** | A single run of the workflow | Execution |
| **Credential** | Stored auth for external services | Credential |

### 2.2 Node Types

```
+-------------------+     +-------------------+     +-------------------+
|   TRIGGER NODES   |     |   ACTION NODES    |     |   LOGIC NODES     |
|                   |     |                   |     |                   |
| - Webhook         |     | - HTTP Request    |     | - IF/Switch       |
| - Schedule (cron) |     | - Send Email      |     | - Loop            |
| - Manual          |     | - Slack Message   |     | - Merge           |
| - Event (DB/API)  |     | - Create Record   |     | - Split           |
| - File Upload     |     | - Update Record   |     | - Wait            |
| - Agent Trigger   |     | - Vector Search   |     | - Error Handler   |
|                   |     | - RAG Query       |     | - Filter          |
|                   |     | - Run Agent       |     | - Transform (JS)  |
|                   |     | - Code Execute    |     | - Aggregate       |
+-------------------+     +-------------------+     +-------------------+
```

### 2.3 Workflow Definition Schema

```typescript
interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;

  // Nodes
  nodes: {
    id: string;
    type: string;                        // 'trigger.webhook' | 'action.http' | 'logic.if'
    name: string;                        // User-friendly label
    position: { x: number; y: number };  // Canvas position
    parameters: Record<string, unknown>; // Node-specific config
    credentials?: string;                // Reference to stored credential
    retryOnFail?: boolean;
    maxRetries?: number;
    continueOnFail?: boolean;            // Don't stop workflow if this node fails
  }[];

  // Connections (edges)
  connections: {
    sourceNodeId: string;
    sourceOutput: string;                // 'main' | 'true' | 'false' | 'error'
    targetNodeId: string;
    targetInput: string;                 // 'main'
  }[];

  // Settings
  settings: {
    timezone: string;
    errorWorkflowId?: string;            // Run this workflow on error
    maxExecutionTime: number;            // seconds
    saveExecutionData: boolean;
  };
}
```

### 2.4 Node Examples

**Trigger: Webhook**
```json
{
  "id": "node-1",
  "type": "trigger.webhook",
  "name": "Receive Document",
  "parameters": {
    "path": "/incoming-docs",
    "method": "POST",
    "authentication": "header_auth",
    "headerName": "X-API-Key"
  }
}
```

**Action: Vector Search**
```json
{
  "id": "node-2",
  "type": "action.vector_search",
  "name": "Search Knowledge Base",
  "parameters": {
    "query": "={{$node['node-1'].json.body.question}}",
    "collection": "enterprise_docs",
    "topK": 5,
    "filters": {
      "sourceType": "={{$node['node-1'].json.body.source}}"
    }
  }
}
```

**Action: RAG Query**
```json
{
  "id": "node-3",
  "type": "action.rag_query",
  "name": "Generate Answer",
  "parameters": {
    "query": "={{$node['node-1'].json.body.question}}",
    "context": "={{$node['node-2'].json.results}}",
    "model": "claude-sonnet-4-5",
    "systemPrompt": "Answer based on the provided context. Cite sources."
  }
}
```

**Logic: IF**
```json
{
  "id": "node-4",
  "type": "logic.if",
  "name": "Check Confidence",
  "parameters": {
    "conditions": [
      {
        "field": "={{$node['node-3'].json.confidence}}",
        "operation": "greaterThan",
        "value": 0.8
      }
    ]
  }
}
```

**Action: Send Slack**
```json
{
  "id": "node-5",
  "type": "action.slack",
  "name": "Notify Team",
  "parameters": {
    "channel": "#support-answers",
    "message": "Q: {{$node['node-1'].json.body.question}}\nA: {{$node['node-3'].json.answer}}"
  },
  "credentials": "slack-workspace-prod"
}
```

### 2.5 Workflow Execution Engine

```typescript
class WorkflowExecutor {
  private queue: Queue;                  // BullMQ
  private nodeRegistry: Map<string, NodeHandler>;

  async execute(workflow: WorkflowDefinition, triggerData: any): Promise<string> {
    const runId = uuid();

    // Create execution record
    await db.insert('workflow_runs', {
      id: runId,
      workflow_id: workflow.id,
      status: 'running',
      trigger_data: triggerData,
    });

    // Topological sort nodes
    const executionOrder = this.topologicalSort(workflow.nodes, workflow.connections);

    // Execute nodes in order
    const nodeOutputs: Map<string, any> = new Map();
    nodeOutputs.set('trigger', triggerData);

    for (const node of executionOrder) {
      try {
        // Resolve input data from connected nodes
        const inputData = this.resolveInputs(node, workflow.connections, nodeOutputs);

        // Resolve expression parameters (e.g., ={{$node['node-1'].json.field}})
        const resolvedParams = this.resolveExpressions(node.parameters, nodeOutputs);

        // Get handler for this node type
        const handler = this.nodeRegistry.get(node.type);
        if (!handler) throw new Error(`Unknown node type: ${node.type}`);

        // Execute the node
        const output = await handler.execute(resolvedParams, inputData, {
          credentials: await this.getCredentials(node.credentials),
          workflowId: workflow.id,
          runId,
        });

        nodeOutputs.set(node.id, output);

        // Log step
        await this.logStep(runId, node.id, 'completed', output);

      } catch (error) {
        if (node.retryOnFail) {
          // Retry with exponential backoff
          const retried = await this.retryNode(node, workflow, nodeOutputs, node.maxRetries || 3);
          if (retried.success) {
            nodeOutputs.set(node.id, retried.output);
            continue;
          }
        }
        if (node.continueOnFail) {
          nodeOutputs.set(node.id, { error: error.message });
          continue;
        }
        // Workflow failed
        await this.failRun(runId, node.id, error);
        throw error;
      }
    }

    await this.completeRun(runId, nodeOutputs);
    return runId;
  }
}
```

### 2.6 Expression Engine

Workflows use expressions to reference data from other nodes:

```
={{$node['node-1'].json.body.name}}        → Access output of node-1
={{$node['trigger'].json.headers.auth}}     → Access trigger data
={{$env.API_KEY}}                           → Access environment variable
={{$now.format('YYYY-MM-DD')}}             → Current date
={{$json.items.filter(i => i.active)}}     → JavaScript expression
```

### 2.7 Workflow API Endpoints

```
POST   /api/v1/workflows                  # Create workflow
GET    /api/v1/workflows                  # List workflows
GET    /api/v1/workflows/:id              # Get workflow definition
PUT    /api/v1/workflows/:id              # Update workflow
DELETE /api/v1/workflows/:id              # Delete workflow

POST   /api/v1/workflows/:id/execute      # Execute manually
POST   /api/v1/workflows/:id/activate     # Activate (enable triggers)
POST   /api/v1/workflows/:id/deactivate   # Deactivate

GET    /api/v1/workflows/:id/runs         # List executions
GET    /api/v1/workflows/:id/runs/:runId  # Get execution details

# Webhook trigger endpoint
POST   /api/v1/webhooks/:webhookPath      # Incoming webhook triggers
```

---

## 3. Connector Framework (Workato-Inspired)

### 3.1 Connector Definition

```typescript
interface ConnectorDefinition {
  id: string;
  name: string;                          // "Salesforce"
  type: string;                          // "salesforce"
  icon: string;                          // URL to icon
  description: string;

  // Authentication
  auth: {
    type: 'oauth2' | 'api_key' | 'basic' | 'custom';
    oauth2Config?: {
      authorizationUrl: string;
      tokenUrl: string;
      scopes: string[];
      pkce?: boolean;
    };
    apiKeyConfig?: {
      headerName: string;
    };
    testConnection: {                    // Endpoint to verify credentials work
      method: string;
      url: string;
      expectedStatus: number;
    };
  };

  // Available triggers
  triggers: {
    id: string;
    name: string;                        // "New Record Created"
    description: string;
    type: 'webhook' | 'polling';
    pollingIntervalMs?: number;
    outputSchema: JSONSchema;
  }[];

  // Available actions
  actions: {
    id: string;
    name: string;                        // "Create Record"
    description: string;
    inputSchema: JSONSchema;
    outputSchema: JSONSchema;
    endpoint: {
      method: string;
      url: string;                       // Supports template: "/api/v1/objects/{{objectType}}"
    };
  }[];
}
```

### 3.2 Pre-Built Connectors (Priority List)

| Priority | Connector | Auth | Triggers | Actions |
|----------|----------|------|----------|---------|
| P0 | **HTTP/Webhook** | API Key / Bearer | Webhook receive | HTTP request |
| P0 | **Slack** | OAuth2 | New message, reaction | Send message, update, file upload |
| P0 | **Email (SMTP/IMAP)** | SMTP creds | New email | Send email |
| P1 | **Salesforce** | OAuth2 | Record created/updated | CRUD records, SOQL query |
| P1 | **Google Drive** | OAuth2 | File created/modified | Upload, download, list |
| P1 | **Microsoft 365** | OAuth2 | Email received, calendar event | Send email, create event |
| P2 | **Jira** | OAuth2 / API token | Issue created/updated | Create/update issue |
| P2 | **GitHub** | OAuth2 / PAT | PR, issue, push | Create issue, comment |
| P2 | **Confluence** | API token | Page created/updated | Create/update page |
| P3 | **Notion** | OAuth2 | Page updated | Create/update page |
| P3 | **HubSpot** | OAuth2 | Contact/deal created | CRUD contacts/deals |
| P3 | **Zendesk** | OAuth2 | Ticket created | Create/update ticket |

### 3.3 Custom Connector Builder

Users can define custom connectors via a UI or API:

```typescript
// POST /api/v1/connectors/custom
{
  "name": "Internal CRM",
  "baseUrl": "https://crm.internal.company.com/api",
  "auth": {
    "type": "api_key",
    "headerName": "X-API-Key"
  },
  "actions": [
    {
      "name": "Get Customer",
      "method": "GET",
      "path": "/customers/{{customerId}}",
      "parameters": [
        { "name": "customerId", "type": "string", "required": true }
      ]
    },
    {
      "name": "Create Customer",
      "method": "POST",
      "path": "/customers",
      "bodySchema": { ... }
    }
  ]
}
```

---

## 4. Knowledge Base

### 4.1 Features

| Feature | Description |
|---------|-------------|
| **AI-Generated Articles** | Auto-generate from search queries that lack good answers |
| **Verified Answers** | SMEs curate and verify AI answers |
| **Collections** | Group articles by topic (e.g., "Engineering Onboarding") |
| **Staleness Detection** | Flag articles when source docs change |
| **Go Links** | Short URLs: `go/benefits`, `go/oncall` |
| **Version History** | Track changes to articles |
| **Auto-Indexing** | KB articles auto-indexed into vector DB for RAG |

### 4.2 API Endpoints

```
POST   /api/v1/knowledge/articles           # Create article
GET    /api/v1/knowledge/articles           # List articles
GET    /api/v1/knowledge/articles/:id       # Get article
PUT    /api/v1/knowledge/articles/:id       # Update article
DELETE /api/v1/knowledge/articles/:id       # Delete article

POST   /api/v1/knowledge/articles/:id/verify  # Verify article (SME approval)
POST   /api/v1/knowledge/generate            # AI-generate article from topic/query
GET    /api/v1/knowledge/gaps                # Topics with searches but no good answers

POST   /api/v1/knowledge/collections         # Create collection
GET    /api/v1/knowledge/collections         # List collections
PUT    /api/v1/knowledge/collections/:id     # Update collection

# Go Links
POST   /api/v1/knowledge/go-links           # Create go link
GET    /api/v1/knowledge/go-links           # List go links
GET    /go/:slug                            # Redirect to article
```

---

## 5. MCP Server (Expose as Tool)

To allow external AI agents (like Claude) to use our platform as a tool:

### 5.1 MCP Tool Definitions

```json
{
  "tools": [
    {
      "name": "enterprise_search",
      "description": "Search enterprise documents, emails, and knowledge base",
      "inputSchema": {
        "type": "object",
        "properties": {
          "query": { "type": "string", "description": "Natural language search query" },
          "sourceTypes": { "type": "array", "items": { "type": "string" } },
          "topK": { "type": "integer", "default": 5 }
        },
        "required": ["query"]
      }
    },
    {
      "name": "enterprise_chat",
      "description": "Get AI-generated answer with citations from enterprise knowledge",
      "inputSchema": {
        "type": "object",
        "properties": {
          "question": { "type": "string" },
          "context": { "type": "string", "description": "Additional context" }
        },
        "required": ["question"]
      }
    },
    {
      "name": "get_person",
      "description": "Look up employee information",
      "inputSchema": {
        "type": "object",
        "properties": {
          "nameOrEmail": { "type": "string" }
        },
        "required": ["nameOrEmail"]
      }
    }
  ]
}
```

---

## 6. Frontend Requirements

### 6.1 Pages Needed

| Page | Components | Priority |
|------|-----------|----------|
| **Search** | Search bar, results list, facets, filters | P0 |
| **Chat/Assistant** | Chat interface, source cards, citations | P0 |
| **Agent Builder** | Agent config form, tool picker, guardrails | P1 |
| **Workflow Canvas** | React Flow canvas, node palette, properties panel | P1 |
| **Knowledge Hub** | Article editor (Markdown), collections, go links | P2 |
| **Data Sources** | Connector list, config forms, sync status | P1 |
| **Admin** | Users, permissions, model config, audit logs | P2 |
| **Analytics** | Search usage, agent usage, token costs | P3 |

### 6.2 Key Libraries

| Library | Purpose |
|---------|---------|
| **React Flow** (`@xyflow/react`) | Workflow canvas (node-based editor) |
| **Monaco Editor** | Code editing in workflow nodes |
| **TipTap** or **Plate** | Rich text editor for knowledge articles |
| **Recharts** | Charts for analytics and Wisdom AI |
| **Framer Motion** | Animations for chat/streaming |
| **Zustand** or **Jotai** | State management for canvas |

---

## Next: [04-IMPLEMENTATION-ROADMAP.md](04-IMPLEMENTATION-ROADMAP.md) - Phase-wise implementation plan
