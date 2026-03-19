/**
 * Phase 4.4 — Jira connector. API token auth, test + fetch.
 */
export interface JiraConfig {
  url: string;
  email: string;
  api_token: string;
}

export async function testJira(config: JiraConfig): Promise<{ success: boolean; error?: string }> {
  const baseUrl = (config.url || '').replace(/\/$/, '');
  if (!baseUrl || !config.email || !config.api_token) {
    return { success: false, error: 'url, email, and api_token are required' };
  }
  try {
    const auth = Buffer.from(`${config.email}:${config.api_token}`).toString('base64');
    const res = await fetch(`${baseUrl}/rest/api/3/myself`, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    });
    if (!res.ok) {
      const text = await res.text();
      let msg = `API returned ${res.status}`;
      try {
        const parsed = JSON.parse(text);
        msg = parsed.errorMessages?.[0] || parsed.errors?.baseAuth || msg;
      } catch {}
      return { success: false, error: msg };
    }
    return { success: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Connection failed';
    return { success: false, error: msg };
  }
}

export interface JiraDocument {
  id: string;
  key: string;
  summary: string;
  description?: string;
  type: string;
  status: string;
  project: string;
  created: string;
  updated: string;
}

/** Fetch Jira issues for indexing. Returns documents with id, content, metadata. */
export async function fetchJira(config: JiraConfig, options?: { jql?: string; maxResults?: number }): Promise<JiraDocument[]> {
  const baseUrl = (config.url || '').replace(/\/$/, '');
  const auth = Buffer.from(`${config.email}:${config.api_token}`).toString('base64');
  const jql = options?.jql || 'order by updated DESC';
  const maxResults = Math.min(options?.maxResults ?? 100, 100);

  const searchUrl = `${baseUrl}/rest/api/3/search?jql=${encodeURIComponent(jql)}&maxResults=${maxResults}&fields=summary,description,issuetype,status,project,created,updated`;
  const res = await fetch(searchUrl, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`Jira API error ${res.status}`);

  const data = (await res.json()) as { issues?: Array<{
    key: string;
    id: string;
    fields?: Record<string, unknown>;
  }> };
  const issues = data.issues || [];

  return issues.map((i) => {
    const fields = i.fields || {};
    const summary = (fields.summary as string) || i.key;
    const desc = fields.description as Record<string, string> | string | undefined;
    const descText = typeof desc === 'string' ? desc : (desc?.content as string) || '';
    const typeName = (fields.issuetype as { name?: string })?.name || 'Unknown';
    const statusName = (fields.status as { name?: string })?.name || 'Unknown';
    const projectName = (fields.project as { key?: string })?.key || '';
    return {
      id: i.id,
      key: i.key,
      summary,
      description: descText,
      type: typeName,
      status: statusName,
      project: projectName,
      created: (fields.created as string) || '',
      updated: (fields.updated as string) || '',
    };
  });
}
