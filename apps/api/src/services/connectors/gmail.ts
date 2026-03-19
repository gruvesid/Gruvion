/**
 * Gmail connector — OAuth2 + core actions.
 *
 * Env:
 *   OAUTH_GMAIL_CLIENT_ID
 *   OAUTH_GMAIL_CLIENT_SECRET
 *
 * Actions:
 *   - send:       send an email
 *   - search:     search messages (returns Gmail list response)
 *   - get_thread: fetch a thread by ID (full payload)
 */
import type {
  ConnectorDefinition,
  ConnectorHandler,
  ConnectorActionResult,
  ActionDefinition,
  ConnectorExecuteContext,
} from './types';
import { refreshAccessToken } from './oauth2';
import { getCredential } from './credentials';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1';

async function getAccessToken(context: ConnectorExecuteContext): Promise<string> {
  const data = context.credential.data as { accessToken?: string; refreshToken?: string };
  if (data.accessToken) return data.accessToken;
  throw new Error('Gmail credential has no access token. Reconnect the connector.');
}

async function gmailFetch(
  context: ConnectorExecuteContext,
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  let token = await getAccessToken(context);
  const doRequest = (t: string) =>
    fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${t}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });
  let res = await doRequest(token);
  if (res.status === 401) {
    const refreshed = await refreshAccessToken(
      gmailConnectorDefinition,
      context.connectorInstance.credentialId,
      context.userId
    );
    if (refreshed.success) {
      const updated = await getCredential(context.connectorInstance.credentialId, context.userId);
      const newToken = (updated?.data as { accessToken?: string })?.accessToken;
      if (newToken) res = await doRequest(newToken);
    }
  }
  return res;
}

function buildEmailMime(to: string, subject: string, body?: string, bodyHtml?: string): string {
  const lines: string[] = [];
  lines.push(`To: ${to}`);
  lines.push(`Subject: ${subject}`);
  lines.push('MIME-Version: 1.0');
  if (bodyHtml) {
    lines.push('Content-Type: text/html; charset="UTF-8"');
    lines.push('');
    lines.push(bodyHtml);
  } else {
    lines.push('Content-Type: text/plain; charset="UTF-8"');
    lines.push('');
    lines.push(body || '');
  }
  return lines.join('\r\n');
}

export const gmailConnectorDefinition: ConnectorDefinition = {
  id: 'gmail',
  name: 'Gmail',
  description: 'Read and send Gmail messages via Google OAuth2.',
  version: '1.0.0',
  icon: 'mail',
  category: 'email',
  auth: {
    type: 'oauth2',
    fields: [],
    oauth2: {
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: [
        'https://www.googleapis.com/auth/gmail.readonly',
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/gmail.modify',
      ],
    },
  },
  triggers: [],
  actions: [
    {
      id: 'send',
      name: 'Send Email',
      description: 'Send an email via Gmail',
      inputFields: [
        { name: 'to', label: 'To', type: 'string', required: true },
        { name: 'subject', label: 'Subject', type: 'string', required: true },
        { name: 'body', label: 'Body (plain text)', type: 'string', required: false },
        { name: 'bodyHtml', label: 'Body (HTML)', type: 'string', required: false },
      ],
    },
    {
      id: 'search',
      name: 'Search Messages',
      description: 'Search messages with a Gmail query',
      inputFields: [
        {
          name: 'query',
          label: 'Query',
          type: 'string',
          required: true,
          description: 'Gmail search query (e.g. from:user@example.com is:unread)',
        },
        { name: 'maxResults', label: 'Max results', type: 'number', required: false, default: 20 },
      ],
    },
    {
      id: 'get_thread',
      name: 'Get Thread',
      description: 'Get a thread by ID',
      inputFields: [{ name: 'threadId', label: 'Thread ID', type: 'string', required: true }],
    },
    {
      id: 'get_message',
      name: 'Get Message',
      description: 'Get a single message by ID (for indexing; returns subject, from, date, body)',
      inputFields: [{ name: 'messageId', label: 'Message ID', type: 'string', required: true }],
    },
  ],
};

export const gmailConnector: ConnectorHandler = {
  definition: gmailConnectorDefinition,

  async executeAction(
    action: ActionDefinition,
    inputs: Record<string, unknown>,
    context: ConnectorExecuteContext
  ): Promise<ConnectorActionResult> {
    const start = Date.now();

    try {
      if (action.id === 'send') {
        const to = String(inputs.to ?? '').trim();
        const subject = String(inputs.subject ?? '').trim();
        const body = inputs.body != null ? String(inputs.body) : '';
        const bodyHtml =
          inputs.bodyHtml != null
            ? String(inputs.bodyHtml)
            : (inputs as Record<string, unknown>).body_html != null
              ? String((inputs as Record<string, unknown>).body_html)
              : '';

        if (!to || !subject) {
          return {
            success: false,
            error: 'to and subject are required',
            executionTimeMs: Date.now() - start,
          };
        }

        const mime = buildEmailMime(to, subject, body, bodyHtml);
        const raw = Buffer.from(mime, 'utf8').toString('base64url');

        const url = `${GMAIL_API_BASE}/users/me/messages/send`;
        const res = await gmailFetch(context, url, {
          method: 'POST',
          body: JSON.stringify({ raw }),
        });

        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Gmail send API ${res.status}: ${err.slice(0, 200)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        const json = (await res.json()) as Record<string, unknown>;
        return {
          success: true,
          data: json,
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'search') {
        const query = String(inputs.query ?? '').trim();
        const maxResultsRaw = inputs.maxResults ?? (inputs as Record<string, unknown>).max_results;
        let maxResults = Number(maxResultsRaw ?? 20);
        if (!Number.isFinite(maxResults) || maxResults <= 0) maxResults = 20;
        if (maxResults > 500) maxResults = 500;

        if (!query) {
          return {
            success: false,
            error: 'query is required',
            executionTimeMs: Date.now() - start,
          };
        }

        const params = new URLSearchParams({
          q: query,
          maxResults: String(maxResults),
        });
        const url = `${GMAIL_API_BASE}/users/me/messages?${params.toString()}`;
        const res = await gmailFetch(context, url);

        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Gmail search API ${res.status}: ${err.slice(0, 200)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        const json = (await res.json()) as Record<string, unknown>;
        return {
          success: true,
          data: json,
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'get_thread') {
        const threadId = String(inputs.threadId ?? (inputs as Record<string, unknown>).thread_id ?? '').trim();

        if (!threadId) {
          return {
            success: false,
            error: 'threadId is required',
            executionTimeMs: Date.now() - start,
          };
        }

        const encoded = encodeURIComponent(threadId);
        const url = `${GMAIL_API_BASE}/users/me/threads/${encoded}?format=full`;
        const res = await gmailFetch(context, url);

        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Gmail get_thread API ${res.status}: ${err.slice(0, 200)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        const json = (await res.json()) as Record<string, unknown>;
        return {
          success: true,
          data: json,
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'get_message') {
        const messageId = String(
          inputs.messageId ?? (inputs as Record<string, unknown>).message_id ?? ''
        ).trim();

        if (!messageId) {
          return {
            success: false,
            error: 'messageId is required',
            executionTimeMs: Date.now() - start,
          };
        }

        const encoded = encodeURIComponent(messageId);
        const url = `${GMAIL_API_BASE}/users/me/messages/${encoded}?format=full`;
        const res = await gmailFetch(context, url);

        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Gmail get_message API ${res.status}: ${err.slice(0, 200)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        const msg = (await res.json()) as {
          payload?: {
            headers?: { name: string; value: string }[];
            body?: { data?: string };
            parts?: Array<{ mimeType?: string; body?: { data?: string }; filename?: string }>;
          };
          snippet?: string;
        };

        const headers = (msg.payload?.headers ?? []) as { name: string; value: string }[];
        const getHeader = (n: string) =>
          headers.find((h) => h.name.toLowerCase() === n.toLowerCase())?.value ?? '';
        const subject = getHeader('Subject');
        const from = getHeader('From');
        const date = getHeader('Date');

        function decodePart(data?: string): string {
          if (!data) return '';
          try {
            return Buffer.from(data, 'base64url').toString('utf-8');
          } catch {
            return '';
          }
        }

        let body = '';
        const payload = msg.payload;
        if (payload?.body?.data) {
          body = decodePart(payload.body.data);
        } else if (Array.isArray(payload?.parts)) {
          for (const p of payload.parts) {
            if (p.mimeType === 'text/plain' && p.body?.data) {
              body = decodePart(p.body.data);
              break;
            }
            if (p.mimeType === 'text/html' && p.body?.data && !body) {
              body = decodePart(p.body.data).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
            }
          }
        }
        if (!body && msg.snippet) body = msg.snippet;

        const out = {
          subject,
          from,
          date,
          body: body.slice(0, 200000),
          snippet: msg.snippet ?? '',
        };

        return {
          success: true,
          data: out,
          executionTimeMs: Date.now() - start,
        };
      }

      return {
        success: false,
        error: `Unknown action: ${action.id}`,
        executionTimeMs: Date.now() - start,
      };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Gmail connector request failed',
        executionTimeMs: Date.now() - start,
      };
    }
  },

  async testConnection(context: ConnectorExecuteContext): Promise<{ success: boolean; error?: string }> {
    try {
      const url = `${GMAIL_API_BASE}/users/me/profile`;
      const res = await gmailFetch(context, url);
      if (!res.ok) {
        const err = await res.text();
        return {
          success: false,
          error: `Gmail profile API ${res.status}: ${err.slice(0, 200)}`,
        };
      }
      return { success: true };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Gmail testConnection failed',
      };
    }
  },
};

