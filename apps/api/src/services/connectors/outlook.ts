/**
 * Outlook connector — Microsoft Graph API for reading emails.
 *
 * Env:
 *   OAUTH_OUTLOOK_CLIENT_ID
 *   OAUTH_OUTLOOK_CLIENT_SECRET
 *
 * Actions:
 *   - search:      search messages via $search OData query
 *   - get_message: fetch a single message and normalize to ingest format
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

const GRAPH_API_BASE = 'https://graph.microsoft.com/v1.0';

async function graphFetch(
  context: ConnectorExecuteContext,
  url: string,
  options: RequestInit = {}
): Promise<Response> {
  const data = context.credential.data as { accessToken?: string; refreshToken?: string };
  let token = data.accessToken;
  if (!token) throw new Error('Outlook credential has no access token. Reconnect the connector.');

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
      outlookConnectorDefinition,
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

function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

export const outlookConnectorDefinition: ConnectorDefinition = {
  id: 'outlook',
  name: 'Outlook',
  description: 'Read Outlook / Microsoft 365 emails via Microsoft Graph API.',
  version: '1.0.0',
  icon: 'mail',
  category: 'email',
  auth: {
    type: 'oauth2',
    fields: [],
    oauth2: {
      authorizationUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
      tokenUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
      scopes: [
        'https://graph.microsoft.com/Mail.Read',
        'https://graph.microsoft.com/Mail.Send',
        'offline_access',
      ],
    },
  },
  triggers: [],
  actions: [
    {
      id: 'search',
      name: 'Search Messages',
      description: 'Search Outlook messages using OData $search or $filter',
      inputFields: [
        {
          name: 'query',
          label: 'Search Query',
          type: 'string',
          required: true,
          description: 'Free-text search term (e.g. "project update") or leave blank for recent inbox',
        },
        { name: 'maxResults', label: 'Max results', type: 'number', required: false, default: 20 },
        { name: 'folder', label: 'Folder', type: 'string', required: false, default: 'inbox' },
      ],
    },
    {
      id: 'get_message',
      name: 'Get Message',
      description: 'Get a single message by ID (normalized for Pulse ingestion)',
      inputFields: [{ name: 'messageId', label: 'Message ID', type: 'string', required: true }],
    },
    {
      id: 'send',
      name: 'Send Email',
      description: 'Send an email via Outlook / Microsoft 365',
      inputFields: [
        { name: 'to', label: 'To', type: 'string', required: true },
        { name: 'subject', label: 'Subject', type: 'string', required: true },
        { name: 'body', label: 'Body (plain text)', type: 'string', required: false },
        { name: 'bodyHtml', label: 'Body (HTML)', type: 'string', required: false },
      ],
    },
  ],
};

export const outlookConnector: ConnectorHandler = {
  definition: outlookConnectorDefinition,

  async executeAction(
    action: ActionDefinition,
    inputs: Record<string, unknown>,
    context: ConnectorExecuteContext
  ): Promise<ConnectorActionResult> {
    const start = Date.now();

    try {
      if (action.id === 'search') {
        const searchQuery = String(inputs.query ?? '').trim();
        const maxResultsRaw = inputs.maxResults ?? (inputs as Record<string, unknown>).max_results;
        let maxResults = Number(maxResultsRaw ?? 20);
        if (!Number.isFinite(maxResults) || maxResults <= 0) maxResults = 20;
        if (maxResults > 200) maxResults = 200;
        const folder = String(inputs.folder ?? 'inbox').toLowerCase().trim() || 'inbox';

        const select = '$select=id';
        const top = `$top=${maxResults}`;
        const orderby = '$orderby=receivedDateTime desc';

        let url: string;
        if (searchQuery) {
          const encoded = encodeURIComponent(`"${searchQuery}"`);
          url = `${GRAPH_API_BASE}/me/mailFolders/${folder}/messages?${select}&${top}&$search=${encoded}`;
        } else {
          url = `${GRAPH_API_BASE}/me/mailFolders/${folder}/messages?${select}&${top}&${orderby}`;
        }

        const res = await graphFetch(context, url);
        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Outlook search API ${res.status}: ${err.slice(0, 300)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        const json = (await res.json()) as { value?: { id: string }[] };
        const messages = (json.value ?? []).map((m) => ({ id: m.id }));
        return {
          success: true,
          data: { messages },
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

        const select =
          '$select=subject,from,receivedDateTime,body,conversationId,toRecipients,bodyPreview';
        const encoded = encodeURIComponent(messageId);
        const url = `${GRAPH_API_BASE}/me/messages/${encoded}?${select}`;

        const res = await graphFetch(context, url);
        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Outlook get_message API ${res.status}: ${err.slice(0, 300)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        const msg = (await res.json()) as {
          subject?: string;
          from?: { emailAddress?: { name?: string; address?: string } };
          receivedDateTime?: string;
          body?: { contentType?: string; content?: string };
          bodyPreview?: string;
          conversationId?: string;
          toRecipients?: { emailAddress?: { address?: string } }[];
        };

        const fromAddr = msg.from?.emailAddress?.address ?? '';
        const fromName = msg.from?.emailAddress?.name ?? '';
        const fromStr = fromName ? `${fromName} <${fromAddr}>` : fromAddr;

        let body = '';
        if (msg.body?.contentType === 'html' && msg.body?.content) {
          body = stripHtml(msg.body.content);
        } else if (msg.body?.content) {
          body = msg.body.content;
        } else if (msg.bodyPreview) {
          body = msg.bodyPreview;
        }

        const toAddresses = (msg.toRecipients ?? [])
          .map((r) => r.emailAddress?.address)
          .filter(Boolean)
          .join(', ');

        const out = {
          subject: msg.subject ?? '',
          from: fromStr,
          date: msg.receivedDateTime ?? new Date().toISOString(),
          body: body.slice(0, 200000),
          threadId: msg.conversationId ?? null,
          to: toAddresses || null,
        };

        return {
          success: true,
          data: out,
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'send') {
        const to = String(inputs.to ?? '').trim();
        const subject = String(inputs.subject ?? '').trim();
        const bodyHtml =
          inputs.bodyHtml != null
            ? String(inputs.bodyHtml)
            : (inputs as Record<string, unknown>).body_html != null
              ? String((inputs as Record<string, unknown>).body_html)
              : '';
        const bodyText = inputs.body != null ? String(inputs.body) : '';

        if (!to || !subject) {
          return {
            success: false,
            error: 'to and subject are required',
            executionTimeMs: Date.now() - start,
          };
        }

        const payload = {
          message: {
            subject,
            body: {
              contentType: bodyHtml ? 'HTML' : 'Text',
              content: bodyHtml || bodyText,
            },
            toRecipients: [{ emailAddress: { address: to } }],
          },
        };

        const url = `${GRAPH_API_BASE}/me/sendMail`;
        const res = await graphFetch(context, url, {
          method: 'POST',
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Outlook send API ${res.status}: ${err.slice(0, 300)}`,
            executionTimeMs: Date.now() - start,
          };
        }

        return { success: true, data: { sent: true }, executionTimeMs: Date.now() - start };
      }

      return {
        success: false,
        error: `Unknown action: ${action.id}`,
        executionTimeMs: Date.now() - start,
      };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Outlook connector request failed',
        executionTimeMs: Date.now() - start,
      };
    }
  },

  async testConnection(
    context: ConnectorExecuteContext
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const res = await graphFetch(context, `${GRAPH_API_BASE}/me/mailFolders/inbox`);
      if (!res.ok) {
        const err = await res.text();
        return {
          success: false,
          error: `Outlook API ${res.status}: ${err.slice(0, 200)}`,
        };
      }
      return { success: true };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'Outlook testConnection failed',
      };
    }
  },
};
