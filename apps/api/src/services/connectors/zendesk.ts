/**
 * Zendesk connector — API token auth + Zendesk REST API v2.
 *
 * Credential fields (from ConnectorDefinition.auth.fields):
 *   subdomain  — e.g. "yourcompany" (results in yourcompany.zendesk.com)
 *   api_token  — Zendesk API token (Admin → Channels → API)
 *   email      — Agent email for auth header
 *
 * Actions: create_ticket, update_ticket, search_tickets, get_ticket
 */
import type {
  ConnectorDefinition,
  ConnectorHandler,
  ActionDefinition,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';

function getZendeskBase(context: ConnectorExecuteContext): string {
  const cred = context.credential.data as Record<string, unknown>;
  const subdomain = String(cred.subdomain ?? '').trim().replace(/\.zendesk\.com.*$/, '');
  if (!subdomain) throw new Error('Zendesk subdomain not configured in credentials');
  return `https://${subdomain}.zendesk.com/api/v2`;
}

function getAuthHeader(context: ConnectorExecuteContext): string {
  const cred = context.credential.data as Record<string, unknown>;
  const email = String(cred.email ?? '').trim();
  const token = String(cred.api_token ?? '').trim();
  if (!email || !token) throw new Error('Zendesk email and api_token are required in credentials');
  return 'Basic ' + Buffer.from(`${email}/token:${token}`, 'utf8').toString('base64');
}

async function zdFetch(
  context: ConnectorExecuteContext,
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const base = getZendeskBase(context);
  const auth = getAuthHeader(context);
  return fetch(`${base}${path}`, {
    ...options,
    headers: {
      Authorization: auth,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...options.headers,
    },
  });
}

function normTicket(t: Record<string, unknown>): Record<string, unknown> {
  return {
    id: t.id,
    subject: t.subject,
    status: t.status,
    priority: t.priority,
    requester_id: t.requester_id,
    assignee_id: t.assignee_id,
    created_at: t.created_at,
    updated_at: t.updated_at,
    description: t.description,
    url: t.url,
  };
}

export const zendeskConnectorDefinition: ConnectorDefinition = {
  id: 'zendesk',
  name: 'Zendesk',
  description: 'Create and manage Zendesk support tickets via API token.',
  version: '1.1.0',
  icon: 'headphones',
  category: 'custom',
  auth: {
    type: 'api_key',
    fields: [
      {
        name: 'subdomain',
        label: 'Subdomain',
        type: 'string',
        required: true,
        placeholder: 'yourcompany',
        description: 'Your Zendesk subdomain (e.g. "yourcompany" for yourcompany.zendesk.com)',
      },
      {
        name: 'api_token',
        label: 'API Token',
        type: 'password',
        required: true,
        description: 'Zendesk API token (Admin → Channels → API)',
      },
      {
        name: 'email',
        label: 'Email',
        type: 'email',
        required: true,
        description: 'Agent email address used for API authentication',
      },
    ],
  },
  triggers: [],
  actions: [
    {
      id: 'create_ticket',
      name: 'Create Ticket',
      description: 'Create a new support ticket',
      inputFields: [
        { name: 'subject', label: 'Subject', type: 'string', required: true },
        { name: 'comment', label: 'Comment / Description', type: 'string', required: true },
        { name: 'requester_email', label: 'Requester Email', type: 'email', required: false },
        {
          name: 'priority',
          label: 'Priority',
          type: 'select',
          required: false,
          options: [
            { value: 'low', label: 'Low' },
            { value: 'normal', label: 'Normal' },
            { value: 'high', label: 'High' },
            { value: 'urgent', label: 'Urgent' },
          ],
        },
        {
          name: 'type',
          label: 'Type',
          type: 'select',
          required: false,
          options: [
            { value: 'problem', label: 'Problem' },
            { value: 'incident', label: 'Incident' },
            { value: 'question', label: 'Question' },
            { value: 'task', label: 'Task' },
          ],
        },
        { name: 'tags', label: 'Tags (comma-separated)', type: 'string', required: false },
      ],
    },
    {
      id: 'update_ticket',
      name: 'Update Ticket',
      description: 'Update an existing ticket status, priority, or add a comment',
      inputFields: [
        { name: 'ticket_id', label: 'Ticket ID', type: 'string', required: true },
        {
          name: 'status',
          label: 'Status',
          type: 'select',
          required: false,
          options: [
            { value: 'new', label: 'New' },
            { value: 'open', label: 'Open' },
            { value: 'pending', label: 'Pending' },
            { value: 'hold', label: 'On Hold' },
            { value: 'solved', label: 'Solved' },
            { value: 'closed', label: 'Closed' },
          ],
        },
        {
          name: 'priority',
          label: 'Priority',
          type: 'select',
          required: false,
          options: [
            { value: 'low', label: 'Low' },
            { value: 'normal', label: 'Normal' },
            { value: 'high', label: 'High' },
            { value: 'urgent', label: 'Urgent' },
          ],
        },
        { name: 'comment', label: 'Add Comment', type: 'string', required: false },
        { name: 'public', label: 'Public Comment', type: 'boolean', required: false, default: true },
      ],
    },
    {
      id: 'search_tickets',
      name: 'Search Tickets',
      description: 'Search tickets using Zendesk search syntax',
      inputFields: [
        {
          name: 'query',
          label: 'Search Query',
          type: 'string',
          required: true,
          description: 'Zendesk search query (e.g. "status:open priority:high")',
        },
        { name: 'pageSize', label: 'Page Size', type: 'number', required: false, default: 25 },
      ],
    },
    {
      id: 'get_ticket',
      name: 'Get Ticket',
      description: 'Get a single ticket by ID with comments',
      inputFields: [
        { name: 'ticket_id', label: 'Ticket ID', type: 'string', required: true },
        { name: 'include_comments', label: 'Include Comments', type: 'boolean', required: false, default: false },
      ],
    },
  ],
};

export const zendeskConnector: ConnectorHandler = {
  definition: zendeskConnectorDefinition,

  async executeAction(
    action: ActionDefinition,
    inputs: Record<string, unknown>,
    context: ConnectorExecuteContext
  ): Promise<ConnectorActionResult> {
    const start = Date.now();

    try {
      if (action.id === 'create_ticket') {
        const subject = String(inputs.subject ?? '').trim();
        const comment = String(inputs.comment ?? '').trim();
        if (!subject || !comment) {
          return { success: false, error: 'subject and comment are required', executionTimeMs: Date.now() - start };
        }

        const ticket: Record<string, unknown> = {
          subject,
          comment: { body: comment },
        };

        if (inputs.requester_email) {
          ticket.requester = { email: String(inputs.requester_email) };
        }
        if (inputs.priority) ticket.priority = String(inputs.priority);
        if (inputs.type) ticket.type = String(inputs.type);
        if (inputs.tags) {
          ticket.tags = String(inputs.tags).split(',').map((t: string) => t.trim()).filter(Boolean);
        }

        const res = await zdFetch(context, '/tickets', {
          method: 'POST',
          body: JSON.stringify({ ticket }),
        });

        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Zendesk create_ticket ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const json = (await res.json()) as { ticket: Record<string, unknown> };
        return { success: true, data: normTicket(json.ticket), executionTimeMs: Date.now() - start };
      }

      if (action.id === 'update_ticket') {
        const ticketId = String(inputs.ticket_id ?? '').trim();
        if (!ticketId) {
          return { success: false, error: 'ticket_id is required', executionTimeMs: Date.now() - start };
        }

        const ticket: Record<string, unknown> = {};
        if (inputs.status) ticket.status = String(inputs.status);
        if (inputs.priority) ticket.priority = String(inputs.priority);
        if (inputs.comment) {
          ticket.comment = {
            body: String(inputs.comment),
            public: inputs.public !== false,
          };
        }

        if (Object.keys(ticket).length === 0) {
          return { success: false, error: 'At least one field (status, priority, or comment) is required', executionTimeMs: Date.now() - start };
        }

        const res = await zdFetch(context, `/tickets/${encodeURIComponent(ticketId)}`, {
          method: 'PUT',
          body: JSON.stringify({ ticket }),
        });

        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Zendesk update_ticket ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const json = (await res.json()) as { ticket: Record<string, unknown> };
        return { success: true, data: normTicket(json.ticket), executionTimeMs: Date.now() - start };
      }

      if (action.id === 'search_tickets') {
        const searchQuery = String(inputs.query ?? '').trim();
        if (!searchQuery) {
          return { success: false, error: 'query is required', executionTimeMs: Date.now() - start };
        }
        const pageSize = Math.min(100, Math.max(1, Number(inputs.pageSize ?? 25)));

        const params = new URLSearchParams({
          query: `type:ticket ${searchQuery}`,
          per_page: String(pageSize),
        });

        const res = await zdFetch(context, `/search?${params.toString()}`);
        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Zendesk search_tickets ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const json = (await res.json()) as { results?: Record<string, unknown>[]; count?: number };
        const tickets = (json.results ?? []).map(normTicket);
        return { success: true, data: { tickets, count: json.count ?? tickets.length }, executionTimeMs: Date.now() - start };
      }

      if (action.id === 'get_ticket') {
        const ticketId = String(inputs.ticket_id ?? '').trim();
        if (!ticketId) {
          return { success: false, error: 'ticket_id is required', executionTimeMs: Date.now() - start };
        }

        const encoded = encodeURIComponent(ticketId);
        const res = await zdFetch(context, `/tickets/${encoded}`);
        if (!res.ok) {
          const err = await res.text();
          return { success: false, error: `Zendesk get_ticket ${res.status}: ${err.slice(0, 300)}`, executionTimeMs: Date.now() - start };
        }

        const json = (await res.json()) as { ticket: Record<string, unknown> };
        const ticketData = normTicket(json.ticket);

        if (inputs.include_comments) {
          const commentsRes = await zdFetch(context, `/tickets/${encoded}/comments`);
          if (commentsRes.ok) {
            const commentsJson = (await commentsRes.json()) as { comments?: unknown[] };
            ticketData.comments = commentsJson.comments ?? [];
          }
        }

        return { success: true, data: ticketData, executionTimeMs: Date.now() - start };
      }

      return { success: false, error: `Unknown action: ${action.id}`, executionTimeMs: Date.now() - start };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Zendesk connector request failed',
        executionTimeMs: Date.now() - start,
      };
    }
  },

  async testConnection(context: ConnectorExecuteContext): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await zdFetch(context, '/account/settings');
      if (!res.ok) {
        const err = await res.text();
        return { success: false, error: `Zendesk API ${res.status}: ${err.slice(0, 200)}` };
      }
      return { success: true };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'Zendesk testConnection failed' };
    }
  },
};
