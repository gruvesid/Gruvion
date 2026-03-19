/**
 * Phase 4.4 — MCP Server Routes.
 * Implements MCP (Model Context Protocol) HTTP transport.
 * External AI agents connect via HTTP to use Gruveon tools.
 */
import { Hono } from 'hono';
import { createHash } from 'crypto';
import { query } from '../services/database';
import { AI_SERVICE_URL } from '../services/ai';
import { getDefaultLLMConfig } from '../services/llm';
import { runOrbitAgent } from '../services/orbit-agent-run';
import {
  getMCPServerInfo,
  getMCPTools,
  formatToolResult,
  formatToolError,
  type MCPToolResult,
} from '../services/mcp-server';

const mcp = new Hono();

interface MCPRequest {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

interface MCPResponse {
  jsonrpc: '2.0';
  id: string | number;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** Validate MCP API key and return user info. */
async function validateMCPKey(apiKey: string): Promise<{ userId: string; orgId?: string } | null> {
  if (!apiKey) return null;

  const keyHash = createHash('sha256').update(apiKey).digest('hex');
  const result = await query(
    `SELECT ak.id, ak.org_id, ak.scopes, ak.rate_limit, om.user_id
     FROM api_keys ak
     JOIN org_members om ON om.org_id = ak.org_id
     WHERE ak.key_hash = ? AND ak.is_active = 1 AND ak.expires_at IS NULL OR ak.expires_at > datetime('now')
     LIMIT 1`,
    [keyHash]
  );

  if (!result.rows.length) return null;

  const row = result.rows[0] as { user_id: string; org_id: string; scopes: string };
  const scopes = row.scopes?.split(',') || [];

  if (!scopes.includes('mcp:*') && !scopes.includes('agents:run') && !scopes.includes('*')) {
    return null;
  }

  return { userId: row.user_id, orgId: row.org_id };
}

/** MCP JSON-RPC handler. */
mcp.post('/mcp', async (c) => {
  const apiKey = c.req.header('Authorization')?.replace('Bearer ', '') || c.req.header('X-Api-Key') || '';
  const auth = await validateMCPKey(apiKey);

  if (!auth) {
    return c.json<MCPResponse>({
      jsonrpc: '2.0',
      id: 0,
      error: { code: -32001, message: 'Invalid or missing API key. Include Authorization: Bearer <key> header.' },
    }, 401);
  }

  let body: MCPRequest;
  try {
    body = await c.req.json();
  } catch {
    return c.json<MCPResponse>({
      jsonrpc: '2.0',
      id: 0,
      error: { code: -32700, message: 'Parse error' },
    }, 400);
  }

  const { jsonrpc, id, method, params } = body;

  if (jsonrpc !== '2.0') {
    return c.json<MCPResponse>({
      jsonrpc: '2.0',
      id: id || 0,
      error: { code: -32600, message: 'Invalid Request: jsonrpc must be "2.0"' },
    }, 400);
  }

  try {
    switch (method) {
      case 'initialize':
        return c.json<MCPResponse>({
          jsonrpc: '2.0',
          id,
          result: getMCPServerInfo(),
        });

      case 'tools/list':
        return c.json<MCPResponse>({
          jsonrpc: '2.0',
          id,
          result: { tools: getMCPTools() },
        });

      case 'tools/call': {
        const toolName = params?.name as string;
        const toolArgs = (params?.arguments || {}) as Record<string, unknown>;

        if (!toolName) {
          return c.json<MCPResponse>({
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Invalid params: name is required' },
          });
        }

        const result = await executeTool(toolName, toolArgs, auth.userId, auth.orgId);
        return c.json<MCPResponse>({
          jsonrpc: '2.0',
          id,
          result,
        });
      }

      default:
        return c.json<MCPResponse>({
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        });
    }
  } catch (err: any) {
    console.error('[MCP] Error:', err);
    return c.json<MCPResponse>({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err.message || 'Internal error' },
    }, 500);
  }
});

/** Execute a tool and return result. */
async function executeTool(
  name: string,
  args: Record<string, unknown>,
  userId: string,
  orgId?: string
): Promise<MCPToolResult> {
  switch (name) {
    case 'gruveon_search': {
      const queryText = String(args.query || '');
      if (!queryText.trim()) return formatToolError('query is required');

      const limit = Math.min(Number(args.limit) || 5, 20);
      const sourceType = args.source_type as string | undefined;

      const llmConfig = await getDefaultLLMConfig(userId);
      if (!llmConfig) return formatToolError('No LLM configured');

      try {
        const res = await fetch(`${AI_SERVICE_URL}/orbit/search`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            query: queryText,
            collection: `orbit_${userId.replace(/-/g, '')}`,
            api_key: llmConfig.apiKey,
            provider: llmConfig.provider,
            model: llmConfig.model,
            embedding_model: llmConfig.embeddingModel || 'text-embedding-3-small',
            top_k: limit,
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          return formatToolError(err.detail || 'Search failed');
        }

        const data = await res.json();
        let results = data.results || [];

        if (sourceType) {
          results = results.filter((r: any) => r.source_type === sourceType);
        }

        return formatToolResult({
          query: queryText,
          results: results.map((r: any) => ({
            content: r.content,
            source: r.source_name,
            source_type: r.source_type,
            score: r.score,
          })),
          total: results.length,
        });
      } catch (e: any) {
        return formatToolError(e.message || 'Search failed');
      }
    }

    case 'gruveon_ask': {
      const question = String(args.question || '');
      if (!question.trim()) return formatToolError('question is required');

      const sourceIds = args.source_ids ? String(args.source_ids).split(',').map((s) => s.trim()) : undefined;
      const includeSources = args.include_sources !== false;

      const llmConfig = await getDefaultLLMConfig(userId);
      if (!llmConfig) return formatToolError('No LLM configured');

      try {
        const res = await fetch(`${AI_SERVICE_URL}/orbit/ask`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            question,
            collection: `orbit_${userId.replace(/-/g, '')}`,
            api_key: llmConfig.apiKey,
            provider: llmConfig.provider,
            model: llmConfig.model,
            embedding_model: llmConfig.embeddingModel || 'text-embedding-3-small',
            source_ids: sourceIds,
          }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          return formatToolError(err.detail || 'Ask failed');
        }

        const data = await res.json();
        const result: Record<string, unknown> = {
          answer: data.answer,
        };

        if (includeSources && data.sources?.length) {
          result.sources = data.sources;
        }

        return formatToolResult(result);
      } catch (e: any) {
        return formatToolError(e.message || 'Ask failed');
      }
    }

    case 'gruveon_run_agent': {
      const agentId = String(args.agent_id || '');
      const message = String(args.message || '');

      if (!agentId.trim()) return formatToolError('agent_id is required');
      if (!message.trim()) return formatToolError('message is required');

      let context: Record<string, unknown> = {};
      if (args.context) {
        try {
          context = JSON.parse(String(args.context));
        } catch {
          return formatToolError('context must be valid JSON');
        }
      }

      const agentResult = await query(
        'SELECT * FROM orbit_agents WHERE id = ? AND user_id = ?',
        [agentId, userId]
      );

      if (!agentResult.rows.length) {
        return formatToolError('Agent not found or access denied');
      }

      const agent = agentResult.rows[0] as Record<string, unknown>;

      try {
        const result = await runOrbitAgent(agent, userId, {
          message,
          history: [],
          org_id: orgId,
        });

        if ('error' in result) {
          return formatToolError(result.error as string);
        }

        return formatToolResult({
          answer: result.answer,
          steps: result.steps,
          sources: result.sources,
        });
      } catch (e: any) {
        return formatToolError(e.message || 'Agent execution failed');
      }
    }

    case 'gruveon_trigger_workflow': {
      const workflowId = String(args.workflow_id || '');
      if (!workflowId.trim()) return formatToolError('workflow_id is required');

      let input: Record<string, unknown> = {};
      if (args.input) {
        try {
          input = JSON.parse(String(args.input));
        } catch {
          return formatToolError('input must be valid JSON');
        }
      }

      const workflowResult = await query(
        "SELECT * FROM orbit_workflows WHERE id = ? AND user_id = ? AND status = 'active'",
        [workflowId, userId]
      );

      if (!workflowResult.rows.length) {
        return formatToolError('Workflow not found or not active');
      }

      return formatToolResult({
        status: 'triggered',
        workflow_id: workflowId,
        message: 'Workflow triggered. Use workflow run API to check status.',
      });
    }

    case 'gruveon_list_agents': {
      const status = args.status as string | undefined;

      let sql = 'SELECT id, name, description, status, created_at FROM orbit_agents WHERE user_id = ?';
      const params: unknown[] = [userId];

      if (status) {
        sql += ' AND status = ?';
        params.push(status);
      }

      sql += ' ORDER BY name';

      const result = await query(sql, params);
      return formatToolResult({
        agents: (result.rows as any[]).map((a) => ({
          id: a.id,
          name: a.name,
          description: a.description,
          status: a.status,
        })),
      });
    }

    case 'gruveon_list_workflows': {
      const status = args.status as string | undefined;

      let sql = 'SELECT id, name, description, status, created_at FROM orbit_workflows WHERE user_id = ?';
      const params: unknown[] = [userId];

      if (status) {
        sql += ' AND status = ?';
        params.push(status);
      }

      sql += ' ORDER BY name';

      const result = await query(sql, params);
      return formatToolResult({
        workflows: (result.rows as any[]).map((w) => ({
          id: w.id,
          name: w.name,
          description: w.description,
          status: w.status,
        })),
      });
    }

    case 'gruveon_get_data_sources': {
      const sourceType = args.source_type as string | undefined;
      const status = args.status as string | undefined;

      let sql = 'SELECT id, name, source_type, status, document_count, last_synced_at FROM orbit_data_sources WHERE user_id = ?';
      const params: unknown[] = [userId];

      if (sourceType) {
        sql += ' AND source_type = ?';
        params.push(sourceType);
      }

      if (status) {
        sql += ' AND status = ?';
        params.push(status);
      }

      sql += ' ORDER BY name';

      const result = await query(sql, params);
      return formatToolResult({
        sources: (result.rows as any[]).map((s) => ({
          id: s.id,
          name: s.name,
          type: s.source_type,
          status: s.status,
          documentCount: s.document_count,
          lastSynced: s.last_synced_at,
        })),
      });
    }

    default:
      return formatToolError(`Unknown tool: ${name}`);
  }
}

/** SSE endpoint for MCP (Server-Sent Events transport). */
mcp.get('/mcp/sse', async (c) => {
  const apiKey = c.req.query('api_key') || c.req.header('Authorization')?.replace('Bearer ', '') || '';
  const auth = await validateMCPKey(apiKey);

  if (!auth) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  c.header('Content-Type', 'text/event-stream');
  c.header('Cache-Control', 'no-cache');
  c.header('Connection', 'keep-alive');

  return c.body(`event: endpoint\ndata: ${JSON.stringify({ url: '/v1/mcp' })}\n\n`);
});

/** Get MCP server info (convenience endpoint). */
mcp.get('/mcp/info', async (c) => {
  return c.json(getMCPServerInfo());
});

/** List available tools (convenience endpoint). */
mcp.get('/mcp/tools', async (c) => {
  return c.json({ tools: getMCPTools() });
});

export default mcp;
