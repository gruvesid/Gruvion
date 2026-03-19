/**
 * GitHub connector — ConnectorHandler for Orbit.
 * Auth: api_token (Bearer). Actions: fetch_issues, fetch_pulls.
 */
import type {
  ConnectorDefinition,
  ConnectorHandler,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';
import { fetchGitHub, testGitHub } from './github';

export const githubConnectorDefinition: ConnectorDefinition = {
  id: 'github',
  name: 'GitHub',
  description: 'Access GitHub repos, issues, and pull requests',
  version: '1.0.0',
  icon: 'globe',
  category: 'custom',
  auth: {
    type: 'api_key',
    fields: [
      { name: 'api_token', label: 'Personal Access Token', type: 'password', required: true, description: 'GitHub PAT with repo scope' },
      { name: 'base_url', label: 'Base URL (optional)', type: 'url', required: false, placeholder: 'https://api.github.com', description: 'For GitHub Enterprise' },
    ],
  },
  triggers: [],
  actions: [
    {
      id: 'fetch_issues',
      name: 'Fetch Issues',
      description: 'Fetch issues from a GitHub repository',
      inputFields: [
        { name: 'owner', label: 'Owner', type: 'string', required: true, placeholder: 'owner' },
        { name: 'repo', label: 'Repo', type: 'string', required: true, placeholder: 'repo' },
        { name: 'maxResults', label: 'Max Results', type: 'number', required: false, default: 20 },
      ],
    },
    {
      id: 'fetch_pulls',
      name: 'Fetch Pull Requests',
      description: 'Fetch pull requests from a GitHub repository',
      inputFields: [
        { name: 'owner', label: 'Owner', type: 'string', required: true },
        { name: 'repo', label: 'Repo', type: 'string', required: true },
        { name: 'maxResults', label: 'Max Results', type: 'number', required: false, default: 20 },
      ],
    },
  ],
};

function getConfig(credential: { data: Record<string, unknown> }): { api_token: string; base_url?: string } {
  const d = credential.data;
  return {
    api_token: String(d.api_token || d.apiToken || d.bearerToken || d.accessToken || ''),
    base_url: d.base_url ? String(d.base_url) : undefined,
  };
}

export const githubConnector: ConnectorHandler = {
  definition: githubConnectorDefinition,
  async executeAction(action, inputs, context): Promise<ConnectorActionResult> {
    const start = Date.now();
    const config = getConfig(context.credential);
    const owner = String(inputs.owner ?? '');
    const repo = String(inputs.repo ?? '');
    const maxResults = Math.min(Number(inputs.maxResults) || 20, 100);
    if (!owner || !repo) {
      return { success: false, error: 'owner and repo required', executionTimeMs: Date.now() - start };
    }
    try {
      if (action.id === 'fetch_issues') {
        const docs = await fetchGitHub(config, { owner, repo, type: 'issues', maxResults });
        return { success: true, data: { issues: docs, totalSize: docs.length }, executionTimeMs: Date.now() - start };
      }
      if (action.id === 'fetch_pulls') {
        const docs = await fetchGitHub(config, { owner, repo, type: 'pulls', maxResults });
        return { success: true, data: { pulls: docs, totalSize: docs.length }, executionTimeMs: Date.now() - start };
      }
      return { success: false, error: `Unknown action: ${action.id}`, executionTimeMs: Date.now() - start };
    } catch (e) {
      return {
        success: false,
        error: e instanceof Error ? e.message : 'GitHub request failed',
        executionTimeMs: Date.now() - start,
      };
    }
  },
  async testConnection(context): Promise<{ success: boolean; error?: string }> {
    return testGitHub(getConfig(context.credential));
  },
};
