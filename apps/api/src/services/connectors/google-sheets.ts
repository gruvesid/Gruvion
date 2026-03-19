/**
 * Google Sheets connector — Phase 2b.
 * OAuth2: set OAUTH_GOOGLE-SHEETS_CLIENT_ID and OAUTH_GOOGLE-SHEETS_CLIENT_SECRET
 * (or GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET for a shared Google OAuth app).
 * Implements get_range and append_row via Google Sheets API v4.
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

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4';

async function getAccessToken(context: ConnectorExecuteContext): Promise<string> {
  const data = context.credential.data as { accessToken?: string; refreshToken?: string };
  if (data.accessToken) return data.accessToken;
  throw new Error('Google Sheets credential has no access token. Reconnect the connector.');
}

async function sheetsFetch(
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
      googleSheetsConnectorDefinition,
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

export const googleSheetsConnectorDefinition: ConnectorDefinition = {
  id: 'google-sheets',
  name: 'Google Sheets',
  description: 'Read and write Google Sheets (append rows, get range). Connect with Google OAuth2.',
  version: '1.0.0',
  icon: 'table',
  category: 'storage',
  auth: {
    type: 'oauth2',
    fields: [],
    oauth2: {
      authorizationUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
      scopes: [
        'https://www.googleapis.com/auth/spreadsheets',
        'https://www.googleapis.com/auth/drive.readonly',
      ],
    },
  },
  triggers: [],
  actions: [
    {
      id: 'append_row',
      name: 'Append Row',
      description: 'Append a row to a sheet',
      inputFields: [
        { name: 'spreadsheetId', label: 'Spreadsheet ID', type: 'string', required: true },
        { name: 'range', label: 'Range (e.g. Sheet1!A:D)', type: 'string', required: true },
        { name: 'values', label: 'Values (JSON array)', type: 'json', required: true },
      ],
    },
    {
      id: 'get_range',
      name: 'Get Range',
      description: 'Read values from a range',
      inputFields: [
        { name: 'spreadsheetId', label: 'Spreadsheet ID', type: 'string', required: true },
        { name: 'range', label: 'Range (e.g. Sheet1!A1:D10)', type: 'string', required: true },
      ],
    },
  ],
};

export const googleSheetsConnector: ConnectorHandler = {
  definition: googleSheetsConnectorDefinition,
  async executeAction(
    action: ActionDefinition,
    inputs: Record<string, unknown>,
    context: ConnectorExecuteContext
  ): Promise<ConnectorActionResult> {
    const start = Date.now();
    const spreadsheetId = String(inputs.spreadsheetId ?? inputs.spreadsheet_id ?? '').trim();
    const range = String(inputs.range ?? '').trim();

    if (!spreadsheetId || !range) {
      return {
        success: false,
        error: 'spreadsheetId and range are required',
        executionTimeMs: Date.now() - start,
      };
    }

    try {
      if (action.id === 'get_range') {
        const encodedRange = encodeURIComponent(range);
        const url = `${SHEETS_API_BASE}/spreadsheets/${spreadsheetId}/values/${encodedRange}`;
        const res = await sheetsFetch(context, url);
        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Sheets API ${res.status}: ${err.slice(0, 200)}`,
            executionTimeMs: Date.now() - start,
          };
        }
        const json = (await res.json()) as { values?: unknown[] };
        return {
          success: true,
          data: { values: json.values ?? [] },
          executionTimeMs: Date.now() - start,
        };
      }

      if (action.id === 'append_row') {
        let values: unknown[] = [];
        const raw = inputs.values;
        if (Array.isArray(raw)) {
          values = raw;
        } else if (typeof raw === 'string') {
          try {
            const parsed = JSON.parse(raw);
            values = Array.isArray(parsed) ? parsed : [parsed];
          } catch {
            values = [[raw]];
          }
        } else {
          values = [[]];
        }
        const body = { values: Array.isArray(values[0]) ? values : [values] };
        const encodedRange = encodeURIComponent(range);
        const url = `${SHEETS_API_BASE}/spreadsheets/${spreadsheetId}/values/${encodedRange}:append?valueInputOption=USER_ENTERED`;
        const res = await sheetsFetch(context, url, {
          method: 'POST',
          body: JSON.stringify(body),
        });
        if (!res.ok) {
          const err = await res.text();
          return {
            success: false,
            error: `Sheets API ${res.status}: ${err.slice(0, 200)}`,
            executionTimeMs: Date.now() - start,
          };
        }
        const json = (await res.json()) as { updates?: { updatedRows?: number } };
        return {
          success: true,
          data: { updatedRows: json.updates?.updatedRows ?? 1 },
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
        error: e instanceof Error ? e.message : 'Google Sheets request failed',
        executionTimeMs: Date.now() - start,
      };
    }
  },
};
