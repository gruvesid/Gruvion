/**
 * AuditClient — list and get audit log entries (read-only).
 */
export interface AuditEntry {
  id: string;
  userId: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  sourceApp: string | null;
  metadata: Record<string, unknown> | null;
  ipAddress: string | null;
  severity: string;
  createdAt: string;
}

export interface ListAuditOptions {
  source_app?: string;
  action?: string;
  severity?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export class AuditClient {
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
   * List audit entries with optional filters.
   */
  async list(options?: ListAuditOptions): Promise<{ entries: AuditEntry[] }> {
    const params = new URLSearchParams();
    if (options?.source_app) params.set('source_app', options.source_app);
    if (options?.action) params.set('action', options.action);
    if (options?.severity) params.set('severity', options.severity);
    if (options?.from) params.set('from', options.from);
    if (options?.to) params.set('to', options.to);
    if (options?.limit != null) params.set('limit', String(options.limit));
    if (options?.offset != null) params.set('offset', String(options.offset));
    const qs = params.toString();
    return this.request<{ entries: AuditEntry[] }>(`/v1/audit${qs ? `?${qs}` : ''}`);
  }

  /**
   * Get a single audit entry by id.
   */
  async get(id: string): Promise<AuditEntry> {
    return this.request<AuditEntry>(`/v1/audit/${id}`);
  }
}
