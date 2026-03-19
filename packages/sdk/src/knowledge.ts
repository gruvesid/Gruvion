/**
 * KnowledgeClient — cross-app knowledge search (Phase 3.3).
 */
export interface KnowledgeSearchResult {
  content: string;
  source_name?: string;
  source_id?: string;
  source_type?: string;
  score?: number;
}

export interface KnowledgeSearchOptions {
  caller_app?: string;
  org_id?: string;
  namespaces?: string[];
  limit?: number;
  filter_payload?: Record<string, unknown>;
}

export class KnowledgeClient {
  constructor(
    private apiUrl: string,
    private token: string,
    private defaultCallerApp: string = 'orbit'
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
   * Search knowledge across shared + caller-app collections.
   */
  async search(
    query: string,
    options?: KnowledgeSearchOptions
  ): Promise<{ results: KnowledgeSearchResult[]; collections_queried?: string[] }> {
    const body = {
      query,
      org_id: options?.org_id,
      caller_app: options?.caller_app ?? this.defaultCallerApp,
      namespaces: options?.namespaces ?? [],
      limit: options?.limit ?? 10,
      filter_payload: options?.filter_payload ?? {},
    };
    return this.request<{ results: KnowledgeSearchResult[]; collections_queried?: string[] }>(
      '/v1/knowledge/search',
      {
        method: 'POST',
        body: JSON.stringify(body),
      }
    );
  }
}
