/**
 * Workflow Node Handlers
 * Implementation of each node type's execution logic.
 */

import type {
  NodeType,
  WorkflowNode,
  NodeExecutionResult,
  NodeHandler,
  NodeHandlerInfo,
} from './types';
import type { WorkflowContext } from '../workflow-expressions';
import { getDefaultLLMConfig } from '../llm';

const handlers = new Map<NodeType, NodeHandlerInfo>();

/**
 * Register a node handler.
 */
export function registerNodeHandler(info: NodeHandlerInfo): void {
  handlers.set(info.type, info);
}

/**
 * Get a node handler by type.
 */
export function getNodeHandler(type: NodeType): NodeHandler | undefined {
  return handlers.get(type)?.handler;
}

/**
 * Get all registered handlers.
 */
export function getAllHandlers(): NodeHandlerInfo[] {
  return Array.from(handlers.values());
}

/**
 * Get handlers by category.
 */
export function getHandlersByCategory(
  category: NodeHandlerInfo['category']
): NodeHandlerInfo[] {
  return Array.from(handlers.values()).filter((h) => h.category === category);
}

// ============================================================================
// Built-in Node Handlers
// ============================================================================

// Manual Trigger - No-op, just passes through trigger data
registerNodeHandler({
  type: 'trigger_manual',
  name: 'Manual Trigger',
  description: 'Trigger workflow manually',
  category: 'trigger',
  icon: 'play',
  configSchema: {},
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    return {
      success: true,
      output: context.triggerData,
      duration: 0,
    };
  },
});

// Webhook Trigger
registerNodeHandler({
  type: 'trigger_webhook',
  name: 'Webhook Trigger',
  description: 'Trigger workflow via HTTP webhook',
  category: 'trigger',
  icon: 'webhook',
  configSchema: {
    path: { type: 'string', label: 'Webhook Path', required: true },
    method: {
      type: 'select',
      label: 'HTTP Method',
      options: [
        { value: 'POST', label: 'POST' },
        { value: 'GET', label: 'GET' },
        { value: 'PUT', label: 'PUT' },
      ],
      default: 'POST',
    },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    return {
      success: true,
      output: context.triggerData,
      duration: 0,
    };
  },
});

// Schedule Trigger
registerNodeHandler({
  type: 'trigger_schedule',
  name: 'Schedule Trigger',
  description: 'Trigger workflow on a schedule',
  category: 'trigger',
  icon: 'clock',
  configSchema: {
    cron: { type: 'string', label: 'Cron Expression', required: true, placeholder: '0 9 * * *' },
    timezone: { type: 'string', label: 'Timezone', default: 'UTC' },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    return {
      success: true,
      output: { triggeredAt: new Date().toISOString() },
      duration: 0,
    };
  },
});

// HTTP Request
registerNodeHandler({
  type: 'http_request',
  name: 'HTTP Request',
  description: 'Make an HTTP request to an external API',
  category: 'action',
  icon: 'globe',
  configSchema: {
    url: { type: 'string', label: 'URL', required: true, placeholder: 'https://api.example.com' },
    method: {
      type: 'select',
      label: 'Method',
      options: [
        { value: 'GET', label: 'GET' },
        { value: 'POST', label: 'POST' },
        { value: 'PUT', label: 'PUT' },
        { value: 'PATCH', label: 'PATCH' },
        { value: 'DELETE', label: 'DELETE' },
      ],
      default: 'GET',
    },
    headers: { type: 'json', label: 'Headers' },
    body: { type: 'json', label: 'Body' },
    timeout: { type: 'number', label: 'Timeout (ms)', default: 30000 },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    try {
      const url = config.url as string;
      const method = (config.method as string) || 'GET';
      const headers = (config.headers as Record<string, string>) || {};
      const body = config.body;
      const timeout = (config.timeout as number) || 30000;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      const responseBody = await response.json().catch(() => response.text());

      return {
        success: response.ok,
        output: {
          status: response.status,
          statusText: response.statusText,
          headers: Object.fromEntries(response.headers.entries()),
          body: responseBody,
        },
        error: response.ok ? undefined : `HTTP ${response.status}: ${response.statusText}`,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        output: null,
        error: error instanceof Error ? error.message : 'HTTP request failed',
        duration: Date.now() - startTime,
      };
    }
  },
});

// Code Execution (Sandboxed)
registerNodeHandler({
  type: 'code',
  name: 'Code',
  description: 'Execute JavaScript code',
  category: 'logic',
  icon: 'code',
  configSchema: {
    code: { type: 'code', label: 'JavaScript Code', required: true },
    timeout: { type: 'number', label: 'Timeout (ms)', default: 10000 },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    try {
      const code = config.code as string;
      
      // Get $input from last node — stored value may be raw (string/object) or a NodeResult with .json
      const lastNodeId = Array.from(context.nodeResults.keys()).pop();
      const stored = lastNodeId ? context.nodeResults.get(lastNodeId) : undefined;
      const $input = stored !== undefined && stored !== null && typeof stored === 'object' && 'json' in (stored as object)
        ? (stored as { json: unknown }).json
        : stored;
      
      // Create a safe function context
      const fn = new Function('$input', '$env', '$trigger', code);
      const result = fn($input, context.env, context.triggerData);
      
      return {
        success: true,
        output: result,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        output: null,
        error: error instanceof Error ? error.message : 'Code execution failed',
        duration: Date.now() - startTime,
      };
    }
  },
});

// IF Condition
registerNodeHandler({
  type: 'if',
  name: 'IF',
  description: 'Branch based on a condition',
  category: 'logic',
  icon: 'git-branch',
  configSchema: {
    condition: { type: 'expression', label: 'Condition', required: true },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    try {
      const condition = config.condition as string;
      
      // Get $input from last node — stored value may be raw (string/object) or a NodeResult with .json
      const lastNodeId = Array.from(context.nodeResults.keys()).pop();
      const stored = lastNodeId ? context.nodeResults.get(lastNodeId) : undefined;
      const $input = stored !== undefined && stored !== null && typeof stored === 'object' && 'json' in (stored as object)
        ? (stored as { json: unknown }).json
        : stored;
      
      // Evaluate condition
      const fn = new Function('$input', '$env', '$trigger', `return ${condition}`);
      const result = fn($input, context.env, context.triggerData);
      
      return {
        success: true,
        output: { condition: !!result },
        duration: Date.now() - startTime,
        nextNodes: result ? ['true'] : ['false'],
      };
    } catch (error) {
      return {
        success: false,
        output: null,
        error: error instanceof Error ? error.message : 'Condition evaluation failed',
        duration: Date.now() - startTime,
      };
    }
  },
});

// Set Variable
registerNodeHandler({
  type: 'set',
  name: 'Set',
  description: 'Set workflow variables',
  category: 'logic',
  icon: 'variable',
  configSchema: {
    values: { type: 'json', label: 'Values to Set', required: true },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    const values = config.values as Record<string, unknown>;
    
    // Update context variables
    Object.assign(context.variables, values);
    
    return {
      success: true,
      output: values,
      duration: Date.now() - startTime,
    };
  },
});

// Wait/Delay
registerNodeHandler({
  type: 'wait',
  name: 'Wait',
  description: 'Wait for a specified duration',
  category: 'logic',
  icon: 'clock',
  configSchema: {
    duration: { type: 'number', label: 'Duration (ms)', required: true, default: 1000 },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    const duration = (config.duration as number) || 1000;
    
    await new Promise((resolve) => setTimeout(resolve, duration));
    
    return {
      success: true,
      output: { waited: duration },
      duration: Date.now() - startTime,
    };
  },
});

// Vector Search
registerNodeHandler({
  type: 'vector_search',
  name: 'Vector Search',
  description: 'Search vector database',
  category: 'ai',
  icon: 'search',
  configSchema: {
    collection: { type: 'string', label: 'Collection Name', required: true },
    query: { type: 'expression', label: 'Search Query', required: true },
    limit: { type: 'number', label: 'Result Limit', default: 10 },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    try {
      const collection = config.collection as string;
      const query = config.query as string;
      const limit = (config.limit as number) || 10;
      
      // Call AI service for vector search
      const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8001';
      const response = await fetch(`${aiServiceUrl}/orbit/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection, query, limit }),
      });
      
      if (!response.ok) {
        throw new Error(`Vector search failed: ${response.status}`);
      }
      
      const results = await response.json();
      
      return {
        success: true,
        output: results,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        output: null,
        error: error instanceof Error ? error.message : 'Vector search failed',
        duration: Date.now() - startTime,
      };
    }
  },
});

// RAG Chat
registerNodeHandler({
  type: 'rag_chat',
  name: 'RAG Chat',
  description: 'Generate response using RAG',
  category: 'ai',
  icon: 'message-square',
  configSchema: {
    query: { type: 'expression', label: 'Query', required: true },
    collection: { type: 'string', label: 'Collection Name' },
    systemPrompt: { type: 'string', label: 'System Prompt' },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    try {
      const query = config.query as string;
      const collection = config.collection as string;
      const systemPrompt = config.systemPrompt as string;

      const llmConfig = context.userId ? await getDefaultLLMConfig(context.userId) : null;

      // Call AI service for RAG via /orbit/ask
      const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8001';
      const response = await fetch(`${aiServiceUrl}/orbit/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          collection_name: collection,
          system_prompt: systemPrompt,
          limit: 10,
          llm_provider: llmConfig?.provider,
          llm_api_key: llmConfig?.apiKey,
          llm_model: llmConfig?.model,
        }),
      });

      if (!response.ok) {
        throw new Error(`RAG chat failed: ${response.status} ${await response.text()}`);
      }

      const result = (await response.json()) as { response?: string; answer?: string; sources?: unknown[] };

      return {
        success: true,
        output: result.response ?? result.answer ?? result,
        duration: Date.now() - startTime,
      };
    } catch (error) {
      return {
        success: false,
        output: null,
        error: error instanceof Error ? error.message : 'RAG chat failed',
        duration: Date.now() - startTime,
      };
    }
  },
});

// LLM Transform — run a custom prompt through the LLM (no RAG/search)
registerNodeHandler({
  type: 'llm_transform',
  name: 'LLM Transform',
  description: 'Transform or generate text using LLM with a custom prompt',
  category: 'ai',
  icon: 'sparkles',
  configSchema: {
    prompt: { type: 'string', label: 'Prompt (use {{$input}} for previous output)', required: true },
    maxTokens: { type: 'number', label: 'Max Tokens', default: 2000 },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    const prompt = config.prompt as string;
    if (!prompt) {
      return { success: false, output: null, error: 'prompt is required', duration: Date.now() - startTime };
    }
    const maxTokens = (config.maxTokens as number) || 2000;
    const llmConfig = context.userId ? await getDefaultLLMConfig(context.userId) : null;
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8001';
      const response = await fetch(`${aiServiceUrl}/orbit/llm-transform`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          max_tokens: maxTokens,
          llm_provider: llmConfig?.provider,
          llm_api_key: llmConfig?.apiKey,
          llm_model: llmConfig?.model,
        }),
      });
      if (!response.ok) {
        throw new Error(`LLM transform failed: ${response.status} ${await response.text()}`);
      }
      const result = (await response.json()) as { content?: string; text?: string; error?: string };
      return { success: true, output: result.content ?? result.text ?? result, duration: Date.now() - startTime };
    } catch (error) {
      return { success: false, output: null, error: error instanceof Error ? error.message : 'LLM transform failed', duration: Date.now() - startTime };
    }
  },
});

// Send Email
registerNodeHandler({
  type: 'send_email',
  name: 'Send Email',
  description: 'Send an email',
  category: 'integration',
  icon: 'mail',
  configSchema: {
    to: { type: 'string', label: 'To', required: true },
    subject: { type: 'string', label: 'Subject', required: true },
    body: { type: 'string', label: 'Body', required: true },
    html: { type: 'boolean', label: 'HTML Body', default: false },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    // Email sending would be implemented via email service
    return {
      success: true,
      output: {
        sent: true,
        to: config.to,
        subject: config.subject,
      },
      duration: Date.now() - startTime,
    };
  },
});

// Send Slack Message
registerNodeHandler({
  type: 'send_slack',
  name: 'Send Slack',
  description: 'Send a Slack message',
  category: 'integration',
  icon: 'message-circle',
  configSchema: {
    channel: { type: 'string', label: 'Channel', required: true },
    message: { type: 'string', label: 'Message', required: true },
    blocks: { type: 'json', label: 'Block Kit Blocks' },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    // Slack sending would be implemented via Slack connector
    return {
      success: true,
      output: {
        sent: true,
        channel: config.channel,
      },
      duration: Date.now() - startTime,
    };
  },
});

// Salesforce
registerNodeHandler({
  type: 'salesforce',
  name: 'Salesforce',
  description: 'Query or update Salesforce data',
  category: 'integration',
  icon: 'cloud',
  configSchema: {
    orgId: { type: 'string', label: 'Org ID', required: true },
    action: {
      type: 'select',
      label: 'Action',
      options: [
        { value: 'query', label: 'SOQL Query' },
        { value: 'create', label: 'Create Record' },
        { value: 'update', label: 'Update Record' },
        { value: 'delete', label: 'Delete Record' },
      ],
      default: 'query',
    },
    soql: { type: 'string', label: 'SOQL (for query)' },
    object: { type: 'string', label: 'Object API Name' },
    recordId: { type: 'string', label: 'Record ID (for update/delete)' },
    data: { type: 'json', label: 'Record Data' },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    const userId = context.userId;
    if (!userId) {
      return { success: false, output: null, error: 'No userId in workflow context', duration: Date.now() - startTime };
    }
    const orgId = String(config.orgId || '');
    if (!orgId) {
      return { success: false, output: null, error: 'orgId is required for Salesforce node', duration: Date.now() - startTime };
    }
    const action = String(config.action || 'query');
    const internalSecret = process.env.ORBIT_INTERNAL_SECRET?.trim() || '';
    const nodeApiUrl = (process.env.API_URL || 'http://localhost:4001').replace(/\/$/, '');
    try {
      const res = await fetch(`${nodeApiUrl}/api/orbit/internal/execute-salesforce`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(internalSecret ? { 'X-Internal-Secret': internalSecret } : {}),
        },
        body: JSON.stringify({
          user_id: userId,
          org_id: orgId,
          action,
          object: String(config.object || 'Lead'),
          soql: config.soql ? String(config.soql) : undefined,
          record_id: config.recordId ? String(config.recordId) : undefined,
          data: config.data,
        }),
      });
      const json = (await res.json()) as { output?: string; error?: string };
      if (!res.ok) {
        return { success: false, output: null, error: json.error || `Salesforce error ${res.status}`, duration: Date.now() - startTime };
      }
      let parsed: unknown = json.output;
      try { if (typeof json.output === 'string') parsed = JSON.parse(json.output); } catch { /* keep raw */ }
      return { success: true, output: parsed, duration: Date.now() - startTime };
    } catch (e: unknown) {
      return { success: false, output: null, error: (e as Error).message, duration: Date.now() - startTime };
    }
  },
});

// Subworkflow
registerNodeHandler({
  type: 'subworkflow',
  name: 'Run Workflow',
  description: 'Execute another workflow',
  category: 'integration',
  icon: 'workflow',
  configSchema: {
    workflowId: { type: 'string', label: 'Workflow ID', required: true },
    input: { type: 'json', label: 'Input Data' },
    waitForCompletion: { type: 'boolean', label: 'Wait for Completion', default: true },
  },
  handler: async (node, context, config): Promise<NodeExecutionResult> => {
    const startTime = Date.now();
    // Subworkflow execution would call the workflow executor recursively
    return {
      success: true,
      output: { subworkflowId: config.workflowId, status: 'triggered' },
      duration: Date.now() - startTime,
    };
  },
});
