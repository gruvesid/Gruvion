/**
 * Phase 5.4 — Developer Portal: OpenAPI spec and Swagger UI for external API.
 */
import { Hono } from 'hono';

const docs = new Hono();

function getBaseUrl(c: { req: { url: string } }): string {
  try {
    const url = new URL(c.req.url);
    return `${url.protocol}//${url.host}`;
  } catch {
    return process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001';
  }
}

/** OpenAPI 3.0 spec for external API. */
function openApiSpec(baseUrl: string): object {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Gruveon External API',
      version: '1.0.0',
      description: 'API for third-party integrations. Use API key auth: `Authorization: Bearer gvn_live_xxx`',
    },
    servers: [{ url: baseUrl }],
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/v1/external/agents': {
        get: {
          tags: ['Agents'],
          summary: 'List agents',
          operationId: 'listAgents',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'List of published agents',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      agents: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string' },
                            name: { type: 'string' },
                            description: { type: 'string' },
                            status: { type: 'string' },
                            created_at: { type: 'string' },
                          },
                        },
                      },
                      count: { type: 'integer' },
                    },
                  },
                },
              },
            },
            '401': { description: 'Invalid API key' },
          },
        },
      },
      '/v1/external/agents/{agentId}/run': {
        post: {
          tags: ['Agents'],
          summary: 'Run agent',
          operationId: 'runAgent',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'agentId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['input'],
                  properties: {
                    input: { type: 'string', description: 'User message' },
                    message: { type: 'string' },
                    history: { type: 'array', items: {} },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Agent run result',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      run_id: { type: 'string' },
                      answer: { type: 'string' },
                      steps: { type: 'array' },
                      sources: { type: 'array', items: { type: 'string' } },
                    },
                  },
                },
              },
            },
            '400': { description: 'input or message required' },
            '401': { description: 'Invalid API key' },
            '404': { description: 'Agent not found' },
          },
        },
      },
      '/v1/external/agents/{agentId}/runs/{runId}': {
        get: {
          tags: ['Agents'],
          summary: 'Get agent run',
          operationId: 'getAgentRun',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'agentId', in: 'path', required: true, schema: { type: 'string' } },
            { name: 'runId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Run detail',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      run_id: { type: 'string' },
                      agent_id: { type: 'string' },
                      status: { type: 'string' },
                      output: { type: 'string' },
                      error_message: { type: 'string' },
                      started_at: { type: 'string' },
                      completed_at: { type: 'string' },
                    },
                  },
                },
              },
            },
            '404': { description: 'Run not found' },
          },
        },
      },
      '/v1/external/workflows': {
        get: {
          tags: ['Workflows'],
          summary: 'List workflows',
          operationId: 'listWorkflows',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'List of workflows',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      workflows: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            id: { type: 'string' },
                            name: { type: 'string' },
                            description: { type: 'string' },
                            trigger_type: { type: 'string' },
                            status: { type: 'string' },
                            created_at: { type: 'string' },
                          },
                        },
                      },
                      count: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/external/workflows/{workflowId}/trigger': {
        post: {
          tags: ['Workflows'],
          summary: 'Trigger workflow',
          operationId: 'triggerWorkflow',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'workflowId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    input: { type: 'string', description: 'Trigger input' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Workflow triggered',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      run_id: { type: 'string' },
                      workflow_id: { type: 'string' },
                      status: { type: 'string' },
                      poll_url: { type: 'string' },
                    },
                  },
                },
              },
            },
            '404': { description: 'Workflow not found' },
          },
        },
      },
      '/v1/external/workflows/runs/{runId}': {
        get: {
          tags: ['Workflows'],
          summary: 'Get workflow run',
          operationId: 'getWorkflowRun',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'runId', in: 'path', required: true, schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Run status',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      run_id: { type: 'string' },
                      workflow_id: { type: 'string' },
                      status: { type: 'string' },
                      step_outputs: { type: 'array' },
                      error_message: { type: 'string' },
                      started_at: { type: 'string' },
                      completed_at: { type: 'string' },
                    },
                  },
                },
              },
            },
            '404': { description: 'Run not found' },
          },
        },
      },
      '/v1/mcp': {
        post: {
          tags: ['MCP Server'],
          summary: 'MCP JSON-RPC endpoint',
          description: 'Model Context Protocol (MCP) endpoint for AI agents. Supports methods: initialize, tools/list, tools/call.',
          operationId: 'mcpRpc',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['jsonrpc', 'id', 'method'],
                  properties: {
                    jsonrpc: { type: 'string', enum: ['2.0'] },
                    id: { type: 'string' },
                    method: { type: 'string', enum: ['initialize', 'tools/list', 'tools/call'] },
                    params: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'JSON-RPC response',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      jsonrpc: { type: 'string' },
                      id: { type: 'string' },
                      result: { type: 'object' },
                      error: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/mcp/info': {
        get: {
          tags: ['MCP Server'],
          summary: 'Get MCP server info',
          operationId: 'getMcpInfo',
          responses: {
            '200': {
              description: 'Server info',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      version: { type: 'string' },
                      protocolVersion: { type: 'string' },
                      capabilities: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/mcp/tools': {
        get: {
          tags: ['MCP Server'],
          summary: 'List MCP tools',
          description: 'List available tools: gruveon_search, gruveon_ask, gruveon_run_agent, gruveon_trigger_workflow, etc.',
          operationId: 'listMcpTools',
          responses: {
            '200': {
              description: 'Available tools',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      tools: {
                        type: 'array',
                        items: {
                          type: 'object',
                          properties: {
                            name: { type: 'string' },
                            description: { type: 'string' },
                            inputSchema: { type: 'object' },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/security/scan/input': {
        post: {
          tags: ['Security'],
          summary: 'Scan input for security issues',
          description: 'Scans text for prompt injection, jailbreak attempts, PII, and sensitive topics.',
          operationId: 'scanInput',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['text'],
                  properties: {
                    text: { type: 'string', description: 'Text to scan' },
                    options: {
                      type: 'object',
                      properties: {
                        allowPII: { type: 'boolean' },
                        allowSensitiveTopics: { type: 'boolean' },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Scan result',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      safe: { type: 'boolean' },
                      issues: { type: 'array', items: { type: 'object' } },
                      blockedReasons: { type: 'array', items: { type: 'string' } },
                      sanitizedText: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/security/detect/pii': {
        post: {
          tags: ['Security'],
          summary: 'Detect PII in text',
          description: 'Detects SSN, credit cards, API keys, emails, phone numbers, and IP addresses.',
          operationId: 'detectPii',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['text'],
                  properties: {
                    text: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Detection result',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      detected: { type: 'boolean' },
                      issues: { type: 'array', items: { type: 'object' } },
                      count: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/security/mask/pii': {
        post: {
          tags: ['Security'],
          summary: 'Mask PII in text',
          description: 'Redacts detected PII with [REDACTED:TYPE] markers.',
          operationId: 'maskPii',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['text'],
                  properties: {
                    text: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Masked text',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      original: { type: 'string' },
                      masked: { type: 'string' },
                      redactedCount: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/security/guardrails/config': {
        get: {
          tags: ['Security'],
          summary: 'Get guardrails configuration',
          description: 'Returns default guardrails settings for prompt injection, PII masking, etc.',
          operationId: 'getGuardrailsConfig',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'Guardrails defaults',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      defaults: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/analytics/dashboard': {
        get: {
          tags: ['Analytics'],
          summary: 'Get analytics dashboard data',
          description: 'Combined dashboard with search, agent, token, and knowledge gap analytics.',
          operationId: 'getAnalyticsDashboard',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'range', in: 'query', schema: { type: 'string', enum: ['24h', '7d', '30d', '90d'] }, description: 'Time range' },
          ],
          responses: {
            '200': {
              description: 'Dashboard data',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      range: { type: 'string' },
                      activity: { type: 'object' },
                      search: { type: 'object' },
                      agents: { type: 'object' },
                      tokens: { type: 'object' },
                      knowledgeGaps: { type: 'array', items: { type: 'object' } },
                      trending: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/analytics/search': {
        get: {
          tags: ['Analytics'],
          summary: 'Get search analytics',
          description: 'Search volume, popular queries, zero-result queries, and trends.',
          operationId: 'getSearchAnalytics',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'range', in: 'query', schema: { type: 'string', enum: ['24h', '7d', '30d', '90d'] } },
          ],
          responses: {
            '200': {
              description: 'Search analytics',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      totalSearches: { type: 'integer' },
                      uniqueUsers: { type: 'integer' },
                      avgResultCount: { type: 'number' },
                      zeroResultRate: { type: 'number' },
                      popularQueries: { type: 'array', items: { type: 'object' } },
                      searchesByDay: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/analytics/agents': {
        get: {
          tags: ['Analytics'],
          summary: 'Get agent analytics',
          description: 'Agent execution count, success rate, duration, and top agents.',
          operationId: 'getAgentAnalytics',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'range', in: 'query', schema: { type: 'string', enum: ['24h', '7d', '30d', '90d'] } },
          ],
          responses: {
            '200': {
              description: 'Agent analytics',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      totalRuns: { type: 'integer' },
                      uniqueAgents: { type: 'integer' },
                      successRate: { type: 'number' },
                      avgDurationMs: { type: 'number' },
                      topAgents: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/analytics/tokens': {
        get: {
          tags: ['Analytics'],
          summary: 'Get token cost analytics',
          description: 'Token usage and cost by model, feature, and over time.',
          operationId: 'getTokenAnalytics',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'range', in: 'query', schema: { type: 'string', enum: ['24h', '7d', '30d', '90d'] } },
          ],
          responses: {
            '200': {
              description: 'Token analytics',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      totalTokens: { type: 'integer' },
                      totalCost: { type: 'number' },
                      byModel: { type: 'array', items: { type: 'object' } },
                      byFeature: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/analytics/knowledge-gaps': {
        get: {
          tags: ['Analytics'],
          summary: 'Get knowledge gaps',
          description: 'Queries with poor or no results — content opportunities.',
          operationId: 'getKnowledgeGaps',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'range', in: 'query', schema: { type: 'string', enum: ['24h', '7d', '30d', '90d'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer' } },
          ],
          responses: {
            '200': {
              description: 'Knowledge gap list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      gaps: { type: 'array', items: { type: 'object' } },
                      count: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/connectors/definitions': {
        get: {
          tags: ['Connectors'],
          summary: 'List connector definitions',
          description: 'Get all available connector definitions (HTTP, Slack, Email, Salesforce, etc.)',
          operationId: 'listConnectorDefinitions',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'category', in: 'query', schema: { type: 'string' }, description: 'Filter by category' },
          ],
          responses: {
            '200': {
              description: 'Connector definitions list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean' },
                      connectors: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/connectors/instances': {
        get: {
          tags: ['Connectors'],
          summary: 'List connector instances',
          description: 'Get all connector instances for the authenticated user.',
          operationId: 'listConnectorInstances',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'Connector instances list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean' },
                      instances: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ['Connectors'],
          summary: 'Create connector instance',
          description: 'Create a new connection to an external service.',
          operationId: 'createConnectorInstance',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['connectorId', 'name', 'credentialId'],
                  properties: {
                    connectorId: { type: 'string' },
                    name: { type: 'string' },
                    credentialId: { type: 'string' },
                    config: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Instance created' },
            '400': { description: 'Missing required fields' },
            '404': { description: 'Connector not found' },
          },
        },
      },
      '/v1/connectors/instances/{id}/execute': {
        post: {
          tags: ['Connectors'],
          summary: 'Execute connector action',
          description: 'Execute an action on a connector instance.',
          operationId: 'executeConnectorAction',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['actionId'],
                  properties: {
                    actionId: { type: 'string' },
                    inputs: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Action execution result',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean' },
                      result: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/connectors/credentials': {
        get: {
          tags: ['Connectors'],
          summary: 'List credentials',
          description: 'Get all stored credentials for connector authentication.',
          operationId: 'listCredentials',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'Credentials list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean' },
                      credentials: { type: 'array', items: { type: 'object' } },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ['Connectors'],
          summary: 'Create credential',
          description: 'Store new encrypted credentials for connector authentication.',
          operationId: 'createCredential',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['connectorId', 'name', 'authType', 'data'],
                  properties: {
                    connectorId: { type: 'string' },
                    name: { type: 'string' },
                    authType: { type: 'string', enum: ['none', 'api_key', 'basic', 'bearer', 'oauth2', 'custom'] },
                    data: { type: 'object' },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Credential created' },
            '400': { description: 'Missing required fields' },
          },
        },
      },
      '/v1/workflows': {
        get: {
          tags: ['Workflows'],
          summary: 'List workflows',
          description: 'Get all workflows for the authenticated user.',
          operationId: 'listWorkflows',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'Workflow list',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      workflows: { type: 'array', items: { type: 'object' } },
                      count: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
        post: {
          tags: ['Workflows'],
          summary: 'Create workflow',
          description: 'Create a new workflow with nodes and edges.',
          operationId: 'createWorkflow',
          security: [{ ApiKeyAuth: [] }],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['name'],
                  properties: {
                    name: { type: 'string' },
                    description: { type: 'string' },
                    definition: { type: 'object' },
                    triggerType: { type: 'string', enum: ['manual', 'webhook', 'schedule'] },
                  },
                },
              },
            },
          },
          responses: {
            '201': { description: 'Workflow created' },
          },
        },
      },
      '/v1/workflows/{id}/run': {
        post: {
          tags: ['Workflows'],
          summary: 'Run workflow',
          description: 'Execute a workflow manually with optional input.',
          operationId: 'runWorkflow',
          security: [{ ApiKeyAuth: [] }],
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    input: { type: 'object', description: 'Input data for the workflow' },
                  },
                },
              },
            },
          },
          responses: {
            '200': {
              description: 'Workflow run result',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      run: {
                        type: 'object',
                        properties: {
                          id: { type: 'string' },
                          status: { type: 'string' },
                          nodeStatuses: { type: 'array', items: { type: 'object' } },
                          finalOutput: { type: 'object' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/workflows/node-types': {
        get: {
          tags: ['Workflows'],
          summary: 'Get available node types',
          description: 'List all available node types for building workflows.',
          operationId: 'getNodeTypes',
          security: [{ ApiKeyAuth: [] }],
          responses: {
            '200': {
              description: 'Node types grouped by category',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      nodeTypes: { type: 'object' },
                      total: { type: 'integer' },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/v1/webhooks/{token}': {
        post: {
          tags: ['Webhooks'],
          summary: 'Trigger workflow via webhook',
          description: 'Execute a workflow using its webhook token (no auth required).',
          operationId: 'triggerWebhook',
          parameters: [
            { name: 'token', in: 'path', required: true, schema: { type: 'string' } },
          ],
          requestBody: {
            content: {
              'application/json': {
                schema: { type: 'object' },
              },
            },
          },
          responses: {
            '200': {
              description: 'Webhook execution result',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      success: { type: 'boolean' },
                      runId: { type: 'string' },
                      status: { type: 'string' },
                      output: { type: 'object' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'API Key',
          description: 'API key (gvn_live_xxx or gvn_test_xxx). Create in Settings > API Keys.',
        },
      },
    },
  };
}

/** GET /docs/openapi.json — OpenAPI spec. */
docs.get('/docs/openapi.json', (c) => {
  const base = getBaseUrl(c);
  return c.json(openApiSpec(base));
});

/** GET /docs — Swagger UI. */
docs.get('/docs', (c) => {
  const base = getBaseUrl(c);
  const specUrl = `${base}/docs/openapi.json`;
  const html = `<!DOCTYPE html>
<html>
<head>
  <title>Gruveon API Docs</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5.11.0/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({
      url: "${specUrl}",
      dom_id: '#swagger-ui',
      presets: [
        SwaggerUIBundle.presets.apis,
        SwaggerUIBundle.SwaggerUIStandalonePreset
      ],
    });
  </script>
</body>
</html>`;
  return c.html(html);
});

export default docs;
