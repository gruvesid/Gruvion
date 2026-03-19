/**
 * AgentClient — run and list published agents (Phase 3.2 platform API).
 */
export interface AgentSummary {
  id: string;
  name: string;
  description?: string;
  status?: string;
  org_id?: string;
  callable_by?: string;
  created_at?: string;
}

export interface AgentRunResult {
  run_id: string;
  answer: string;
  steps: unknown[];
  sources: string[];
}

export interface AgentRunOptions {
  input?: string;
  message?: string;
  history?: unknown[];
  context?: Record<string, unknown>;
  caller_app?: string;
  org_id?: string;
}

export class AgentClient {
  constructor(
    private apiUrl: string,
    private token: string,
    private callerApp: string = 'orbit'
  ) {}

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const base = this.apiUrl.replace(/\/$/, '');
    const url = path.startsWith('http') ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
      },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((data as { error?: string }).error || `Request failed: ${res.status}`);
    return data as T;
  }

  /**
   * List published agents for an org. Pass orgId (or set X-Org-Id header when using fetch).
   */
  async list(filter?: { org_id?: string; callable_by?: string }): Promise<{ agents: AgentSummary[] }> {
    const params = new URLSearchParams();
    if (filter?.org_id) params.set('orgId', filter.org_id);
    if (filter?.callable_by) params.set('callable_by', filter.callable_by);
    const qs = params.toString();
    return this.request<{ agents: AgentSummary[] }>(`/v1/agents${qs ? `?${qs}` : ''}`);
  }

  /**
   * Run an agent by id. Uses input or message; optional history and context.
   */
  async run(agentId: string, input: string, options?: AgentRunOptions): Promise<AgentRunResult> {
    const body = {
      input: input || (options?.message ?? ''),
      message: options?.message ?? input,
      history: options?.history ?? [],
      context: options?.context,
      caller_app: options?.caller_app ?? this.callerApp,
      org_id: options?.org_id,
    };
    return this.request<AgentRunResult>(`/v1/agents/${agentId}/run`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * Get execution history for an agent.
   */
  async runs(agentId: string): Promise<{ runs: Array<{ id: string; status: string; started_at?: string; completed_at?: string }> }> {
    return this.request(`/v1/agents/${agentId}/runs`);
  }

  /**
   * Get a single run by id.
   */
  async getRun(agentId: string, runId: string): Promise<Record<string, unknown>> {
    return this.request(`/v1/agents/${agentId}/runs/${runId}`);
  }
}
