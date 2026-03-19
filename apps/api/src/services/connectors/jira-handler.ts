/**
 * Jira connector - ConnectorHandler for Orbit.
 * Auth: url + email + api_token (Basic). Actions: search_issues.
 */
import type {
  ConnectorDefinition,
  ConnectorHandler,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';
import { fetchJira, testJira } from './jira';

function getConfig(credential: { data: Record<string, unknown> }) {
  const d = credential.data;
  return {
    url: String(d.url || d.baseUrl || ''),
    email: String(d.email || d.username || ''),
    api_token: String(d.api_token || d.apiToken || d.password || ''),
  };
}

export const jiraConnectorDefinition: ConnectorDefinition = {
  id: 'jira',
  name: 'Jira',
  description: 'Query and manage Jira issues, projects, and workflows',
  version: '1.0.0',
  icon: 'globe',
  category: 'custom',
  auth: {
    type: 'basic',
    fields: [
      { name: 'url', label: 'Jira URL', type: 'url', required: true, placeholder: 'https://yourorg.atlassian.net' },
      { name: 'email', label: 'Email', type: 'email', required: true },
      { name: 'api_token', label: 'API Token', type: 'password', required: true, description: 'Atlassian API token' },
    ],
  },
  triggers: [],
  actions: [
    {
      id: 'search_issues',
      name: 'Search Issues',
      description: 'Search Jira issues by JQL',
      inputFields: [
        { name: 'jql', label: 'JQL', type: 'string', required: false, default: 'order by updated DESC' },
        { name: 'maxResults', label: 'Max Results', type: 'number', required: false, default: 20 },
      ],
    },
  ],
};

export const jiraConnector: ConnectorHandler = {
  definition: jiraConnectorDefinition,
  async executeAction(action, inputs, context): Promise<ConnectorActionResult> {
    const start = Date.now();
    if (action.id !== 'search_issues') {
      return { success: false, error: 'Unknown action', executionTimeMs: Date.now() - start };
    }
    try {
      const config = getConfig(context.credential);
      const jql = String(inputs.jql ?? 'order by updated DESC');
      const maxResults = Math.min(Number(inputs.maxResults) || 20, 100);
      const docs = await fetchJira(config, { jql, maxResults });
      return { success: true, data: { issues: docs, totalSize: docs.length }, executionTimeMs: Date.now() - start };
    } catch (e) {
      return { success: false, error: e instanceof Error ? e.message : 'Jira failed', executionTimeMs: Date.now() - start };
    }
  },
  async testConnection(context) {
    return testJira(getConfig(context.credential));
  },
};
