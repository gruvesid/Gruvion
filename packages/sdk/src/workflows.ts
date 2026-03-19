/**
 * Phase 5.5 — WorkflowClient for external API (trigger, list, poll).
 */
import {
  GruveonError,
  RateLimitError,
  ScopeError,
  InvalidApiKeyError,
} from './errors';

export interface WorkflowSummary {
  id: string;
  name: string;
  description?: string;
  trigger_type?: string;
  status?: string;
  created_at?: string;
}

export interface WorkflowTriggerResult {
  run_id: string;
  workflow_id: string;
  status: string;
  poll_url: string;
}

export interface WorkflowRunResult {
  run_id: string;
  workflow_id: string;
  status: string;
  trigger_input?: string;
  step_outputs?: unknown[];
  error_message?: string;
  started_at?: string;
  completed_at?: string;
}

export class WorkflowClient {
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

  /** List workflows owned by the API key creator. */
  async list(): Promise<{ workflows: WorkflowSummary[]; count: number }> {
    return this.request<{ workflows: WorkflowSummary[]; count: number }>('/v1/external/workflows');
  }

  /** Trigger a workflow. */
  async trigger(
    workflowId: string,
    input?: string | Record<string, unknown>
  ): Promise<WorkflowTriggerResult> {
    const inputStr = typeof input === 'string' ? input : (input ? JSON.stringify(input) : '');
    const body = { input: inputStr };
    return this.request<WorkflowTriggerResult>(`/v1/external/workflows/${workflowId}/trigger`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /** Get workflow run status. */
  async getRun(runId: string): Promise<WorkflowRunResult> {
    return this.request<WorkflowRunResult>(`/v1/external/workflows/runs/${runId}`);
  }
}
