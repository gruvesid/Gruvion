/**
 * Notion connector — OAuth2 or Internal Integration token (Bearer).
 *
 * Credential: data.accessToken — Notion Internal Integration token or OAuth2 access token.
 *
 * Actions: get_page, query_database, search, create_page, append_block
 */
import type {
  ConnectorDefinition,
  ConnectorHandler,
  ActionDefinition,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';
import { refreshAccessToken } from './oauth2';
import { getCredential } from './credentials';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_VERSION = '2022-06-28';

async function notionFetch(
  context: ConnectorExecuteContext,
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const data = context.credential.data as Record<string, unknown>;
  let token = String(data.accessToken ?? data.access_token ?? data.token ?? '').trim();
  if (!token) throw new Error('Notion credential has no access token. Connect via OAuth2 or add an Integration token.');

  const doRequest = (t: string) =>
    fetch(`${NOTION_API_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${t}`,
        'Content-Type': 'application/json',
        'Notion-Version': NOTION_VERSION,
        ...options.headers,
      },
    });

  let res = await doRequest(token);
  if (res.status === 401 && context.connectorInstance.credentialId) {
    const refreshed = await refreshAccessToken(
      notionConnectorDefinition,
      context.connectorInstance.credentialId,
      context.userId
    );
    if (refreshed.success) {
      const updated = await getCredential(context.connectorInstance.credentialId, context.userId);
      const newToken = String(
        (updated?.data as Record<string, unknown>)?.accessToken ?? ''
      ).trim();
      if (newToken) res = await doRequest(newToken);
    }
  }
  return res;
}

/** Recursively extract plain text from Notion rich_text arrays and blocks */
function richTextToString(richText: unknown[]): string {
  return richText
    .map((t) => {
      const rt = t as Record<string, unknown>;
      return String((rt.plain_text as string) ?? (rt.text as Record<string, unknown>)?.content ?? '');
    })
    .join('');
}

/** Extract readable text from a page or block for use in search/indexing */
function extractPageText(page: Record<string, unknown>): string {
  const props = (page.properties as Record<string, unknown>) ?? {};
  const parts: string[] = [];

  // Title (works for pages and database entries)
  for (const prop of Object.values(props)) {
    const p = prop as Record<string, unknown>;
    if (p.type === 'title' && Array.isArray(p.title)) {
      parts.push(richTextToString(p.title));
    } else if (p.type === 'rich_text' && Array.isArray(p.rich_text)) {
      parts.push(richTextToString(p.rich_text));
    }
  }

  return parts.filter(Boolean).join('\n');
}

export const notionConnectorDefinition: ConnectorDefinition = {
  id: 'notion',
  name: 'Notion',
  description: 'Read and write Notion pages and databases via Notion API.',
  version: '1.1.0',
  icon: 'book',
  category: 'storage',
  auth: {
    type: 'oauth2',
    fields: [],
    oauth2: {
      authorizationUrl: 'https://api.notion.com/v1/oauth/authorize',
      tokenUrl: 'https://api.notion.com/v1/oauth/token',
      scopes: [],
    },
  },
  triggers: [],
  actions: [
    {
      id: 'search',
      name: 'Search',
      description: 'Search pages and databases accessible to the integration',
      inputFields: [
        { name: 'query', label: 'Search query', type: 'string', required: false, description: 'Leave blank to list all accessible pages' },
        {
          name: 'filter_type',
          label: 'Filter Type',
          type: 'select',
          required: false,
          options: [
            { value: '', label: 'All' },
            { value: 'page', label: 'Pages only' },
            { value: 'database', label: 'Databases only' },
          ],
        },
        { name: 'pageSize', label: 'Page Size', type: 'number', required: false, default: 20 },
      ],
    },
    {
      id: 'get_page',
      name: 'Get Page',
      description: 'Retrieve a Notion page by ID',
      inputFields: [
        {
          name: 'pageId',
          label: 'Page ID',
          type: 'string',
          required: true,
          description: 'Notion page ID (UUID format or from URL)',
        },
      ],
    },
    {
      id: 'get_page_content',
      name: 'Get Page Content',
      description: 'Get page metadata + all child blocks (full content)',
      inputFields: [
        { name: 'pageId', label: 'Page ID', type: 'string', required: true },
      ],
    },
    {
      id: 'query_database',
      name: 'Query Database',
      description: 'Query a Notion database with optional filters',
      inputFields: [
        { name: 'databaseId', label: 'Database ID', type: 'string', required: true },
        { name: 'filter', label: 'Filter (JSON)', type: 'json', required: false, description: 'Notion filter object (see Notion API docs)' },
        { name: 'sorts', label: 'Sorts (JSON)', type: 'json', required: false },
        { name: 'pageSize', label: 'Page size', type: 'number', required: false, default: 100 },
      ],
    },
    {
      id: 'create_page',
      name: 'Create Page',
      description: 'Create a new page in a database or as a child of a page',
      inputFields: [
        { name: 'parent_id', label: 'Parent ID', type: 'string', required: true, description: 'Database ID or parent page ID' },
        { name: 'parent_type', label: 'Parent Type', type: 'select', required: true, options: [{ value: 'database_id', label: 'Database' }, { value: 'page_id', label: 'Page' }] },
        { name: 'title', label: 'Title', type: 'string', required: true },
        { name: 'content', label: 'Content (plain text)', type: 'string', required: false },
        { name: 'properties', label: 'Extra Properties (JSON)', type: 'json', required: false },
      ],
    },
  ],
};

export const notionConnector: ConnectorHandler = {
  definition: notionConnectorDefinition,

  async executeAction(
    action: ActionDefinition,
    inputs: Record<string, unknown>,
    context: ConnectorExecuteContext
  ): Promise<ConnectorActionResult> {
    const start = Date.now();

    try {
      if (action.id === 'search') {
        const searchQuery = String(inputs.query ?? '').trim();
        const filterType = String(inputs.filter_type ?? '').trim();
        const pageSize = Math.min(100, Math.max(1, Number(inputs.pageSize ?? 20)));

        const body: Record<string, unknown> = {
          page_size: pageSize,
        };
        if (searchQuery) body.query = searchQuery;
        if (filterType) body.filter = { value: filterType, property: 'object' };

        const res = await notionFetch(context, '/search', {
          method: 'POST',
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Notion search ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const json = (await res.json()) as { results?: unknown[]; has_more?: boolean; next_cursor?: string };
        const results = (json.results ?? []).map((item) => {
          const p = item as Record<string, unknown>;
          return {
            id: p.id,
            object: p.object,
            url: p.url,
            title: extractPageText(p),
            created_time: p.created_time,
            last_edited_time: p.last_edited_time,
          };
        });

        return { success: true, data: { results, has_more: json.has_more, next_cursor: json.next_cursor }, executionTimeMs: Date.now() - start };
      }

      if (action.id === 'get_page') {
        const pageId = normalizeNotionId(String(inputs.pageId ?? inputs.page_id ?? '').trim());
        if (!pageId) {
          return { success: false, error: 'pageId is required', executionTimeMs: Date.now() - start };
        }

        const res = await notionFetch(context, `/pages/${encodeURIComponent(pageId)}`);
        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Notion get_page ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const page = (await res.json()) as Record<string, unknown>;
        return {
          success: true,
          data: {
            id: page.id,
            url: page.url,
            title: extractPageText(page),
            created_time: page.created_time,
            last_edited_time: page.last_edited_time,
            properties: page.properties,
          },
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'get_page_content') {
        const pageId = normalizeNotionId(String(inputs.pageId ?? inputs.page_id ?? '').trim());
        if (!pageId) {
          return { success: false, error: 'pageId is required', executionTimeMs: Date.now() - start };
        }

        const encoded = encodeURIComponent(pageId);

        const [pageRes, blocksRes] = await Promise.all([
          notionFetch(context, `/pages/${encoded}`),
          notionFetch(context, `/blocks/${encoded}/children?page_size=100`),
        ]);

        if (!pageRes.ok) {
          const err = await pageRes.text();
          return { success: false, error: `Notion get_page_content ${pageRes.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const page = (await pageRes.json()) as Record<string, unknown>;
        let blocks: unknown[] = [];
        let textContent = '';

        if (blocksRes.ok) {
          const blocksJson = (await blocksRes.json()) as { results?: unknown[] };
          blocks = blocksJson.results ?? [];
          textContent = extractBlocksText(blocks);
        }

        return {
          success: true,
          data: {
            id: page.id,
            url: page.url,
            title: extractPageText(page),
            created_time: page.created_time,
            last_edited_time: page.last_edited_time,
            text_content: textContent,
            blocks,
          },
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'query_database') {
        const databaseId = normalizeNotionId(String(inputs.databaseId ?? inputs.database_id ?? '').trim());
        if (!databaseId) {
          return { success: false, error: 'databaseId is required', executionTimeMs: Date.now() - start };
        }

        const pageSize = Math.min(100, Math.max(1, Number(inputs.pageSize ?? 100)));
        const body: Record<string, unknown> = { page_size: pageSize };

        if (inputs.filter) {
          body.filter = typeof inputs.filter === 'string' ? JSON.parse(inputs.filter) : inputs.filter;
        }
        if (inputs.sorts) {
          body.sorts = typeof inputs.sorts === 'string' ? JSON.parse(inputs.sorts) : inputs.sorts;
        }

        const encoded = encodeURIComponent(databaseId);
        const res = await notionFetch(context, `/databases/${encoded}/query`, {
          method: 'POST',
          body: JSON.stringify(body),
        });

        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Notion query_database ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const json = (await res.json()) as { results?: unknown[]; has_more?: boolean; next_cursor?: string };
        const rows = (json.results ?? []).map((item) => {
          const p = item as Record<string, unknown>;
          return {
            id: p.id,
            url: p.url,
            title: extractPageText(p),
            created_time: p.created_time,
            last_edited_time: p.last_edited_time,
            properties: p.properties,
          };
        });

        return { success: true, data: { rows, has_more: json.has_more, next_cursor: json.next_cursor }, executionTimeMs: Date.now() - start };
      }

      if (action.id === 'create_page') {
        const parentId = normalizeNotionId(String(inputs.parent_id ?? '').trim());
        const parentType = String(inputs.parent_type ?? 'database_id').trim();
        const title = String(inputs.title ?? '').trim();

        if (!parentId || !title) {
          return { success: false, error: 'parent_id and title are required', executionTimeMs: Date.now() - start };
        }

        const extraProps =
          inputs.properties
            ? (typeof inputs.properties === 'string' ? JSON.parse(inputs.properties) : inputs.properties)
            : {};

        const properties: Record<string, unknown> = {
          ...extraProps,
          title: {
            title: [{ type: 'text', text: { content: title } }],
          },
        };

        const children: unknown[] = [];
        if (inputs.content) {
          children.push({
            object: 'block',
            type: 'paragraph',
            paragraph: {
              rich_text: [{ type: 'text', text: { content: String(inputs.content) } }],
            },
          });
        }

        const payload: Record<string, unknown> = {
          parent: { [parentType]: parentId },
          properties,
        };
        if (children.length > 0) payload.children = children;

        const res = await notionFetch(context, '/pages', {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Notion create_page ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const page = (await res.json()) as Record<string, unknown>;
        return {
          success: true,
          data: { id: page.id, url: page.url, title, created_time: page.created_time },
          executionTimeMs: Date.now() - start,
        };
      }

      return { success: false, error: `Unknown action: ${action.id}`, executionTimeMs: Date.now() - start };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Notion connector request failed',
        executionTimeMs: Date.now() - start,
      };
    }
  },

  async testConnection(context: ConnectorExecuteContext): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await notionFetch(context, '/users/me');
      if (!res.ok) {
        const err = await res.text();
        return { success: false, error: `Notion API ${res.status}: ${err.slice(0, 200)}` };
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'Notion testConnection failed' };
    }
  },
};

/** Normalize Notion IDs — strip hyphens if UUID format, or use as-is */
function normalizeNotionId(id: string): string {
  // Strip trailing path after ? or /
  const clean = id.split('?')[0].split('#')[0].trim();
  // If URL, extract the last 32-char hex segment
  const match = clean.match(/([a-f0-9]{32})$/i) || clean.match(/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i);
  if (match) return match[1];
  return clean;
}

/** Extract plain text from Notion blocks array */
function extractBlocksText(blocks: unknown[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    const b = block as Record<string, unknown>;
    const type = b.type as string;
    const content = b[type] as Record<string, unknown> | undefined;
    if (content && Array.isArray(content.rich_text)) {
      parts.push(richTextToString(content.rich_text as unknown[]));
    }
  }
  return parts.filter(Boolean).join('\n');
}
