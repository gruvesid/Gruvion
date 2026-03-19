/**
 * Phase 4.4 — MCP Server.
 * Exposes Gruveon as an MCP (Model Context Protocol) server.
 * External AI agents can use search, chat, agents, and workflows as tools.
 */

export interface MCPTool {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string; enum?: string[] }>;
    required: string[];
  };
}

export interface MCPToolResult {
  content: { type: 'text'; text: string }[];
  isError?: boolean;
}

export interface MCPServerInfo {
  name: string;
  version: string;
  protocolVersion: string;
  capabilities: {
    tools: Record<string, boolean>;
  };
}

/** MCP tool definitions for Gruveon capabilities. */
export const GRUVEON_MCP_TOOLS: MCPTool[] = [
  {
    name: 'gruveon_search',
    description: 'Search the Gruveon knowledge base for relevant documents and information. Returns matching content with relevance scores.',
    inputSchema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query to find relevant documents',
        },
        limit: {
          type: 'number',
          description: 'Maximum number of results to return (default: 5, max: 20)',
        },
        source_type: {
          type: 'string',
          description: 'Filter by source type',
          enum: ['url', 'file', 'text', 'salesforce', 'notion', 'confluence', 'jira'],
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'gruveon_ask',
    description: 'Ask a question and get an AI-generated answer based on the knowledge base. Uses RAG (Retrieval Augmented Generation) to provide accurate, sourced answers.',
    inputSchema: {
      type: 'object',
      properties: {
        question: {
          type: 'string',
          description: 'The question to ask',
        },
        source_ids: {
          type: 'string',
          description: 'Comma-separated list of source IDs to search within (optional)',
        },
        include_sources: {
          type: 'boolean',
          description: 'Whether to include source citations in the response (default: true)',
        },
      },
      required: ['question'],
    },
  },
  {
    name: 'gruveon_run_agent',
    description: 'Run a pre-configured Gruveon agent with a specific task. Agents have custom instructions and access to tools like search, HTTP requests, and integrations.',
    inputSchema: {
      type: 'object',
      properties: {
        agent_id: {
          type: 'string',
          description: 'The ID of the agent to run',
        },
        message: {
          type: 'string',
          description: 'The input message/task for the agent',
        },
        context: {
          type: 'string',
          description: 'Additional context as JSON string (optional)',
        },
      },
      required: ['agent_id', 'message'],
    },
  },
  {
    name: 'gruveon_trigger_workflow',
    description: 'Trigger a Gruveon workflow with input data. Workflows are multi-step automations that can search, transform data, call APIs, and more.',
    inputSchema: {
      type: 'object',
      properties: {
        workflow_id: {
          type: 'string',
          description: 'The ID of the workflow to trigger',
        },
        input: {
          type: 'string',
          description: 'Input data as JSON string',
        },
        wait_for_completion: {
          type: 'boolean',
          description: 'Wait for workflow to complete before returning (default: false)',
        },
      },
      required: ['workflow_id'],
    },
  },
  {
    name: 'gruveon_list_agents',
    description: 'List available Gruveon agents that can be run.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Filter by agent status',
          enum: ['active', 'draft'],
        },
      },
      required: [],
    },
  },
  {
    name: 'gruveon_list_workflows',
    description: 'List available Gruveon workflows that can be triggered.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          description: 'Filter by workflow status',
          enum: ['active', 'draft'],
        },
      },
      required: [],
    },
  },
  {
    name: 'gruveon_get_data_sources',
    description: 'List indexed data sources in the knowledge base.',
    inputSchema: {
      type: 'object',
      properties: {
        source_type: {
          type: 'string',
          description: 'Filter by source type',
          enum: ['url', 'file', 'text', 'salesforce', 'notion', 'confluence', 'jira'],
        },
        status: {
          type: 'string',
          description: 'Filter by indexing status',
          enum: ['indexed', 'indexing', 'pending', 'error'],
        },
      },
      required: [],
    },
  },
];

/** Get MCP server info. */
export function getMCPServerInfo(): MCPServerInfo {
  return {
    name: 'gruveon-mcp-server',
    version: '1.0.0',
    protocolVersion: '2024-11-05',
    capabilities: {
      tools: { listChanged: false },
    },
  };
}

/** Get list of available tools. */
export function getMCPTools(): MCPTool[] {
  return GRUVEON_MCP_TOOLS;
}

/** Format a successful tool result. */
export function formatToolResult(data: unknown): MCPToolResult {
  return {
    content: [
      {
        type: 'text',
        text: typeof data === 'string' ? data : JSON.stringify(data, null, 2),
      },
    ],
  };
}

/** Format an error tool result. */
export function formatToolError(error: string): MCPToolResult {
  return {
    content: [{ type: 'text', text: `Error: ${error}` }],
    isError: true,
  };
}
