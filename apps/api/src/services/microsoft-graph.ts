/**
 * Microsoft Graph API helpers for Orbit Outlook and SharePoint connectors.
 * Uses OAuth2 authorization code flow; tokens stored per source in encrypted config.
 */

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const LOGIN_BASE = 'https://login.microsoftonline.com';

export function getMicrosoftAuthUrl(options: {
  sourceId: string;
  redirectUri: string;
  clientId: string;
  tenantId: string;
  scope?: string;
}): string {
  const { sourceId, redirectUri, clientId, tenantId, scope } = options;
  const scopes =
    scope ||
    'openid profile email Mail.Read User.Read Files.ReadAll Sites.Read.All offline_access';
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: scopes,
    response_mode: 'query',
    state: sourceId,
    prompt: 'consent',
  });
  return `${LOGIN_BASE}/${tenantId}/oauth2/v2.0/authorize?${params.toString()}`;
}

export async function exchangeCodeForTokens(options: {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  tenantId: string;
}): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in: number;
}> {
  const { code, redirectUri, clientId, clientSecret, tenantId } = options;
  const res = await fetch(`${LOGIN_BASE}/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Microsoft token exchange failed: ${res.status} ${err}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  if (!data.access_token) throw new Error('No access_token in response');
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || '',
    expires_in: data.expires_in || 3600,
  };
}

export async function refreshMicrosoftTokens(options: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
  tenantId: string;
}): Promise<{
  access_token: string;
  refresh_token: string;
  expires_in: number;
}> {
  const { refreshToken, clientId, clientSecret, tenantId } = options;
  const res = await fetch(`${LOGIN_BASE}/${tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      client_secret: clientSecret,
    }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Microsoft token refresh failed: ${res.status} ${err}`);
  }
  const data = (await res.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || options.refreshToken,
    expires_in: data.expires_in || 3600,
  };
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchOutlookEmails(options: {
  accessToken: string;
  maxMessages?: number;
  folder?: string;
}): Promise<Array<{ id: string; subject: string; body: string; from: string; received: string }>> {
  const { accessToken, maxMessages = 500, folder = 'Inbox' } = options;
  const messages: Array<{ id: string; subject: string; body: string; from: string; received: string }> = [];
  let url = `${GRAPH_BASE}/me/mailFolders/${folder}/messages?$top=100&$orderby=receivedDateTime desc&$select=id,subject,body,from,receivedDateTime`;

  while (messages.length < maxMessages) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Graph API error ${res.status}: ${err.slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      value?: Array<{
        id: string;
        subject: string;
        body?: { content?: string; contentType?: string };
        from?: { emailAddress?: { address?: string; name?: string } };
        receivedDateTime?: string;
      }>;
      '@odata.nextLink'?: string;
    };
    const list = data.value || [];
    for (const m of list) {
      const body =
        m.body?.contentType === 'html'
          ? stripHtml(m.body?.content || '')
          : (m.body?.content || '');
      const from =
        m.from?.emailAddress?.name || m.from?.emailAddress?.address || '';
      messages.push({
        id: m.id,
        subject: m.subject || '(No subject)',
        body,
        from,
        received: m.receivedDateTime || '',
      });
      if (messages.length >= maxMessages) break;
    }
    if (!data['@odata.nextLink'] || list.length === 0) break;
    url = data['@odata.nextLink'];
  }
  return messages;
}

export async function fetchOneDriveFiles(options: {
  accessToken: string;
  folderPath?: string;
  maxFiles?: number;
}): Promise<
  Array<{
    id: string;
    name: string;
    webUrl: string;
    size: number;
    mimeType?: string;
    contentUrl: string;
  }>
> {
  const { accessToken, folderPath = '', maxFiles = 200 } = options;
  const pathSegment = folderPath
    ? `/me/drive/root:/${encodeURIComponent(folderPath)}`
    : '/me/drive/root';
  const url = `${GRAPH_BASE}${pathSegment}/children?$top=200&$select=id,name,webUrl,size,file,@microsoft.graph.downloadUrl`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Graph API error ${res.status}: ${err.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    value?: Array<{
      id: string;
      name: string;
      webUrl?: string;
      size?: number;
      file?: { mimeType?: string };
      ['@microsoft.graph.downloadUrl']?: string;
    }>;
  };
  const items = (data.value || []).filter(
    (i) => i['@microsoft.graph.downloadUrl'] || i.file
  );
  return items.slice(0, maxFiles).map((i) => ({
    id: i.id,
    name: i.name,
    webUrl: i.webUrl || '',
    size: i.size || 0,
    mimeType: i.file?.mimeType,
    contentUrl: i['@microsoft.graph.downloadUrl'] || '',
  }));
}

export async function downloadFileContent(
  contentUrl: string,
  accessToken: string
): Promise<Buffer> {
  const res = await fetch(contentUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) throw new Error(`Download failed ${res.status}`);
  const arrayBuffer = await res.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

export async function fetchSharePointSites(options: {
  accessToken: string;
}): Promise<Array<{ id: string; name: string; webUrl: string }>> {
  const res = await fetch(
    `${GRAPH_BASE}/me/followedSites?$select=id,name,webUrl`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Graph API sites error ${res.status}: ${err.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    value?: Array<{ id: string; name: string; webUrl: string }>;
  };
  return data.value || [];
}

export async function fetchSharePointDriveItems(options: {
  accessToken: string;
  siteId: string;
  folderPath?: string;
  maxFiles?: number;
}): Promise<
  Array<{
    id: string;
    name: string;
    webUrl: string;
    size: number;
    mimeType?: string;
    contentUrl: string;
  }>
> {
  const { accessToken, siteId, folderPath = '', maxFiles = 200 } = options;
  const pathSegment = folderPath
    ? `/sites/${siteId}/drive/root:/${encodeURIComponent(folderPath)}`
    : `/sites/${siteId}/drive/root`;
  const url = `${GRAPH_BASE}${pathSegment}/children?$top=200&$select=id,name,webUrl,size,file,@microsoft.graph.downloadUrl`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Graph API SharePoint error ${res.status}: ${err.slice(0, 300)}`);
  }
  const data = (await res.json()) as {
    value?: Array<{
      id: string;
      name: string;
      webUrl?: string;
      size?: number;
      file?: { mimeType?: string };
      ['@microsoft.graph.downloadUrl']?: string;
    }>;
  };
  const items = (data.value || []).filter(
    (i) => i['@microsoft.graph.downloadUrl'] || i.file
  );
  return items.slice(0, maxFiles).map((i) => ({
    id: i.id,
    name: i.name,
    webUrl: i.webUrl || '',
    size: i.size || 0,
    mimeType: i.file?.mimeType,
    contentUrl: i['@microsoft.graph.downloadUrl'] || '',
  }));
}
