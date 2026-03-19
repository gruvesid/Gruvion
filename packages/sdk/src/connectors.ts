/**
 * ConnectorClient — list and resolve connectors (LLM/vector) by type.
 */
export interface ConnectorSummary {
  id: string;
  orgId?: string;
  name: string;
  type: string;
  category: 'llm' | 'vector';
  status?: string;
  lastTested?: string;
  isDefault: boolean;
  createdAt?: string;
}

export class ConnectorClient {
  constructor(
    private apiUrl: string,
    private token: string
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
   * List connectors. Optional category (llm | vector) and orgId (or use X-Org-Id header).
   */
  async list(options?: { category?: 'llm' | 'vector'; orgId?: string }): Promise<{ connectors: ConnectorSummary[] }> {
    const params = new URLSearchParams();
    if (options?.category) params.set('category', options.category);
    if (options?.orgId) params.set('orgId', options.orgId);
    const qs = params.toString();
    return this.request<{ connectors: ConnectorSummary[] }>(`/v1/connectors${qs ? `?${qs}` : ''}`);
  }

  /**
   * Get a connector by id (metadata only; config may be redacted).
   */
  async get(id: string, orgId?: string): Promise<ConnectorSummary & Record<string, unknown>> {
    const params = orgId ? `?orgId=${encodeURIComponent(orgId)}` : '';
    return this.request(`/v1/connectors/${id}${params}`);
  }
}
