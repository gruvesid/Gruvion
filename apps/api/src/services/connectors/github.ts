/**
 * Phase 4.4 — GitHub connector. PAT auth, test + fetch.
 */
export interface GitHubConfig {
  api_token: string;
  base_url?: string; // GitHub Enterprise base, e.g. https://github.company.com/api/v3
}

const DEFAULT_BASE = 'https://api.github.com';

export async function testGitHub(config: GitHubConfig): Promise<{ success: boolean; error?: string }> {
  if (!config.api_token) return { success: false, error: 'api_token is required' };
  const base = (config.base_url || DEFAULT_BASE).replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/user`, {
      headers: {
        Authorization: `Bearer ${config.api_token}`,
        Accept: 'application/vnd.github.v3+json',
      },
    });
    if (!res.ok) {
      const text = await res.text();
      let msg = `API returned ${res.status}`;
      try {
        const parsed = JSON.parse(text);
        msg = parsed.message || msg;
      } catch {}
      return { success: false, error: msg };
    }
    return { success: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Connection failed';
    return { success: false, error: msg };
  }
}

export interface GitHubDocument {
  id: string;
  type: 'issue' | 'pr' | 'readme';
  title: string;
  body?: string;
  repo: string;
  state: string;
  created_at: string;
  updated_at: string;
}

/** Fetch GitHub issues/PRs for indexing. */
export async function fetchGitHub(
  config: GitHubConfig,
  options?: { owner?: string; repo?: string; type?: 'issues' | 'pulls'; maxResults?: number }
): Promise<GitHubDocument[]> {
  const base = (config.base_url || DEFAULT_BASE).replace(/\/$/, '');
  const owner = options?.owner;
  const repo = options?.repo;
  const type = options?.type || 'issues';
  const perPage = Math.min(options?.maxResults ?? 50, 100);

  if (!owner || !repo) {
    // Fallback: fetch user's repos and get issues from first few
    const reposRes = await fetch(`${base}/user/repos?per_page=10`, {
      headers: { Authorization: `Bearer ${config.api_token}`, Accept: 'application/vnd.github.v3+json' },
    });
    if (!reposRes.ok) throw new Error(`GitHub API error ${reposRes.status}`);
    const repos = (await reposRes.json()) as Array<{ full_name: string }>;
    const out: GitHubDocument[] = [];
    for (const r of repos.slice(0, 3)) {
      const [o, re] = r.full_name.split('/');
      const docs = await fetchGitHub(config, { owner: o, repo: re, type, maxResults: Math.floor(perPage / 3) });
      out.push(...docs);
    }
    return out;
  }

  const path = type === 'pulls' ? 'pulls' : 'issues';
  const url = `${base}/repos/${owner}/${repo}/${path}?state=all&per_page=${perPage}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${config.api_token}`, Accept: 'application/vnd.github.v3+json' },
  });
  if (!res.ok) throw new Error(`GitHub API error ${res.status}`);

  const items = (await res.json()) as Array<{
    id: number;
    number: number;
    title: string;
    body: string | null;
    state: string;
    created_at: string;
    updated_at: string;
    pull_request?: unknown;
  }>;

  return items.map((i) => ({
    id: String(i.id),
    type: i.pull_request ? 'pr' : 'issue',
    title: i.title,
    body: i.body || undefined,
    repo: `${owner}/${repo}`,
    state: i.state,
    created_at: i.created_at,
    updated_at: i.updated_at,
  }));
}
