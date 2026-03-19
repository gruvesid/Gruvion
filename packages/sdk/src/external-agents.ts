/**
 * Phase 5.5 — ExternalAgentClient for external API (API key auth).
 * Calls /v1/external/agents/* with Bearer gvn_xxx.
 */
import {
  GruveonError,
  RateLimitError,
  ScopeError,
  InvalidApiKeyError,
} from './errors';

export interface ExternalAgentSummary {
  id: string;
  name: string;
  description?: string;
  status?: string;
  created_at?: string;
}

export interface ExternalAgentRunResult {
  run_id: string;
  answer: string;
  steps?: unknown[];
  sources?: string[];
}

export interface ExternalAgentRunOptions {
  input?: string;
  message?: string;
  history?: unknown[];
}

export class ExternalAgentClient {
  constructor(
    private apiUrl: string,
    private apiKey: string
  ) {}

  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const base = this.apiUrl.replace(/\/$/, '');
    const url = path.startsWith('http') ? path : `${base}${path.startsWith('/') ? '' : '/'}${path}`;
    const res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
      },
    });
    const data = await res.json().catch(() => ({})) as { error?: string; retry_after_seconds?: number; required?: string };
    if (!res.ok) {
      if (res.status === 429) {
        throw new RateLimitError(data.error || 'Rate limit exceeded', data.retry_after_seconds);
      }
      if (res.status === 403 && data.required) {
        throw new ScopeError(data.error || 'Insufficient scope', data.required);
      }
      if (res.status === 401) {
        throw new InvalidApiKeyError(data.error);
      }
      throw new GruveonError(data.error || `Request failed: ${res.status}`, res.status);
    }
    return data as T;
  }

  /** List agents available via external API. */
  async list(): Promise<{ agents: ExternalAgentSummary[]; count: number }> {
    return this.request<{ agents: ExternalAgentSummary[]; count: number }>('/v1/external/agents');
  }

  /** Run an agent. */
  async run(agentId: string, input: string, options?: ExternalAgentRunOptions): Promise<ExternalAgentRunResult> {
    const body = {
      input: input || (options?.message ?? ''),
      message: options?.message ?? input,
      history: options?.history ?? [],
    };
    return this.request<ExternalAgentRunResult>(`/v1/external/agents/${agentId}/run`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /** Get agent run detail. */
  async getRun(agentId: string, runId: string): Promise<Record<string, unknown>> {
    return this.request<Record<string, unknown>>(`/v1/external/agents/${agentId}/runs/${runId}`);
  }
}
