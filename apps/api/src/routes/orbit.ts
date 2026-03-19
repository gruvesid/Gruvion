import { Hono } from 'hono';
import { randomUUID, createHash } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { orbitExpensiveRateLimit } from '../middleware/rateLimit';
import { query, getDb } from '../services/database';
import { AI_SERVICE_URL } from '../services/ai';
import { getDefaultLLMConfig } from '../services/llm';
import { encryptOrbitConfig, parseOrbitConfig } from '../utils/orbit-config';
import { runOrbitIndexing, getNextSyncAt } from '../services/orbit-indexer';
import { addOrbitIndexingJob } from '../services/orbit-indexing-queue';
import { createSalesforceClient, createSalesforceClientFromConnector } from '../services/salesforce';
import { logLLMUsage } from '../services/llm-usage';
import { emit, EventTypes } from '../services/events';
import { runOrbitAgent } from '../services/orbit-agent-run';
import {
  getMicrosoftAuthUrl,
  exchangeCodeForTokens,
} from '../services/microsoft-graph';

const orbit = new Hono();

orbit.use('*', orbitExpensiveRateLimit(60, 60000));

/**
 * Generate a unique Qdrant collection name for a data source.
 * One collection per source, named after the source for clarity (e.g. orbit_salesforce_data_a1b2c3d4).
 */
function orbitCollectionNameForSource(sourceName: string, sourceId: string): string {
  const slug = (sourceName || 'source')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 40) || 'source';
  const shortId = sourceId.replace(/-/g, '').slice(0, 8);
  return `orbit_${slug}_${shortId}`;
}

/**
 * Org-level Orbit collection name (Phase 2.4). One collection per org for Orbit app.
 * Use when org_id is available; matches get_collection_name(scope='app', org_id, app='orbit') in Python.
 */
function orbitCollectionNameForOrg(orgId: string): string {
  const safe = (orgId || '').replace(/-/g, '_').replace(/\s/g, '_').slice(0, 128);
  return safe ? `org_${safe}_orbit` : `orbit_${orgId}`;
}

/** Resolve default Orbit collection name for request: org-scoped when X-Org-Id or orgId query present, else user-based. */
function orbitDefaultCollectionName(c: { req: { header: (n: string) => string | undefined; query: (n: string) => string | undefined } }, userId: string): string {
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  if (orgId && String(orgId).trim()) return orbitCollectionNameForOrg(String(orgId).trim());
  return `orbit_${userId.replace(/-/g, '')}`;
}

/** Compute allowed source_ids for search/ask: by workspace (member + my sources in ws) or by explicit source_ids (owned). */
async function getAllowedSourceFilter(
  userId: string,
  body: { workspace_id?: string; source_ids?: string[] }
): Promise<{ source_ids?: string[] } | null> {
  const workspaceId = body.workspace_id && String(body.workspace_id).trim() ? body.workspace_id.trim() : undefined;
  const sourceIds = Array.isArray(body.source_ids) ? body.source_ids : undefined;

  if (workspaceId) {
    const member = await query(
      'SELECT 1 FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
      [workspaceId, userId]
    );
    if (!member.rows.length) return null;
    const wsSources = await query(
      'SELECT id FROM orbit_data_sources WHERE workspace_id = ? AND user_id = ?',
      [workspaceId, userId]
    );
    let allowed = (wsSources.rows as { id: string }[]).map((r) => r.id);
    if (sourceIds?.length) allowed = allowed.filter((id) => sourceIds.includes(id));
    return allowed.length ? { source_ids: allowed } : { source_ids: [] };
  }

  if (sourceIds?.length) {
    const placeholders = sourceIds.map(() => '?').join(',');
    const owned = await query(
      `SELECT id FROM orbit_data_sources WHERE id IN (${placeholders}) AND user_id = ?`,
      [...sourceIds, userId]
    );
    const allowed = (owned.rows as { id: string }[]).map((r) => r.id);
    return allowed.length ? { source_ids: allowed } : { source_ids: [] };
  }

  // No filter provided — search all user's sources (no restriction)
  return {};
}

// ---------- Data Sources ----------

orbit.get('/api/orbit/data-sources', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    'SELECT * FROM orbit_data_sources WHERE user_id = ? ORDER BY created_at DESC',
    [user.id]
  );
  const sources = result.rows.map((r: any) => ({ ...r, config: parseOrbitConfig(r.config) }));
  return c.json({ sources });
});

const ORBIT_FILE_MAX_BYTES = Math.min(
  100 * 1024 * 1024,
  parseInt(process.env.ORBIT_FILE_MAX_MB || '10', 10) * 1024 * 1024
);

orbit.post('/api/orbit/data-sources', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { name, source_type, config, workspace_id: bodyWorkspaceId, org_id: bodyOrgId } = body;

  if (!name || !source_type) {
    return c.json({ error: 'name and source_type are required' }, 400);
  }

  const orgId = bodyOrgId ?? c.req.header('X-Org-Id') ?? null;
  const effectiveOrgId = orgId && String(orgId).trim() ? String(orgId).trim() : null;

  let workspaceId: string | null = null;
  if (bodyWorkspaceId != null && String(bodyWorkspaceId).trim()) {
    const member = await query(
      'SELECT 1 FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
      [String(bodyWorkspaceId).trim(), user.id]
    );
    if (!member.rows.length) return c.json({ error: 'Workspace not found or access denied' }, 403);
    workspaceId = String(bodyWorkspaceId).trim();
  }

  if (source_type === 'file') {
    const b64 = config?.content_base64;
    if (b64 && typeof b64 === 'string') {
      const estimatedBytes = (b64.length * 3) / 4;
      if (estimatedBytes > ORBIT_FILE_MAX_BYTES) {
        return c.json(
          {
            error: `File too large. Maximum size is ${Math.round(ORBIT_FILE_MAX_BYTES / 1024 / 1024)}MB.`,
          },
          413
        );
      }
    }
  }

  const isMicrosoftOAuthSource = source_type === 'outlook' || source_type === 'sharepoint';
  if (isMicrosoftOAuthSource) {
    const sourceId = randomUUID();
    const collectionName = effectiveOrgId
      ? orbitCollectionNameForOrg(effectiveOrgId)
      : orbitCollectionNameForSource(name, sourceId);
    await query(
      `INSERT INTO orbit_data_sources (id, user_id, org_id, name, source_type, config, status, collection_name, workspace_id)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [sourceId, user.id, effectiveOrgId, name, source_type, encryptOrbitConfig(config || {}), collectionName, workspaceId ?? null]
    );
    const appUrl = (process.env.APP_URL || 'http://localhost:3001').replace(/\/$/, '');
    const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
    const clientId = process.env.AZURE_CLIENT_ID?.trim();
    const tenantId = (process.env.AZURE_TENANT_ID || 'common').trim();
    const redirectUri = `${apiUrl}/api/orbit/microsoft/callback`;
    const auth_url =
      clientId
        ? getMicrosoftAuthUrl({ sourceId, redirectUri, clientId, tenantId })
        : `${apiUrl}/api/orbit/microsoft/auth-url?source_id=${sourceId}`;
    return c.json({
      source: { id: sourceId },
      needs_oauth: true,
      auth_url,
      redirect_after_auth: `${appUrl}/orbit?microsoft=success`,
    }, 201);
  }

  const sourceId = randomUUID();
  const jobId = randomUUID();
  const collectionName = effectiveOrgId
    ? orbitCollectionNameForOrg(effectiveOrgId)
    : orbitCollectionNameForSource(name, sourceId);

  await query(
    `INSERT INTO orbit_data_sources (id, user_id, org_id, name, source_type, config, status, collection_name, workspace_id)
     VALUES (?, ?, ?, ?, ?, ?, 'indexing', ?, ?)`,
    [sourceId, user.id, effectiveOrgId, name, source_type, encryptOrbitConfig(config || {}), collectionName, workspaceId]
  );

  await query(
    `INSERT INTO orbit_indexing_jobs (id, user_id, source_id, status, started_at)
     VALUES (?, ?, ?, 'processing', datetime('now'))`,
    [jobId, user.id, sourceId]
  );

  // Queue indexing job (BullMQ) or fall back to direct run if Redis unavailable
  const llmCfgForIndex = await getDefaultLLMConfig(user.id).catch(() => null);
  const llmApiKeyForIndex = llmCfgForIndex?.provider?.toLowerCase() === 'openai' && llmCfgForIndex?.apiKey ? llmCfgForIndex.apiKey : null;
  const payload = {
    sourceId,
    jobId,
    sourceType: source_type,
    config: config || {},
    collectionName,
    sourceName: name,
    llmApiKey: llmApiKeyForIndex,
  };
  const queued = await addOrbitIndexingJob(payload);
  if (!queued) {
    runOrbitIndexing(payload).catch((e) =>
      console.error('[orbit] background indexing error:', e.message)
    );
  }

  return c.json({ source: { id: sourceId }, job: { id: jobId } }, 201);
});

orbit.get('/api/orbit/sources/:id/chunks', authMiddleware, async (c) => {
  const user = c.get('user');
  const sourceId = c.req.param('id');
  const src = await query(
    'SELECT id, collection_name, org_id FROM orbit_data_sources WHERE id = ? AND user_id = ?',
    [sourceId, user.id]
  );
  if (!src.rows.length) return c.json({ error: 'Not found' }, 404);
  const row = src.rows[0] as { collection_name: string; org_id?: string | null };
  const collectionName = row.collection_name
    || (row.org_id ? orbitCollectionNameForOrg(row.org_id) : null)
    || `orbit_${user.id.replace(/-/g, '')}`;
  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collection_name: collectionName,
        limit: 500,
        filter_payload: { source_ids: [sourceId] },
      }),
    });
    if (!aiRes.ok) {
      const err = (await aiRes.json().catch(() => ({}))) as { detail?: string };
      return c.json({ error: err.detail || 'Failed to fetch chunks' }, 500);
    }
    const data = (await aiRes.json()) as { chunks: any[]; count: number };
    return c.json({ chunks: data.chunks, count: data.count });
  } catch (e: any) {
    return c.json({ error: e?.message || 'Failed to fetch chunks' }, 500);
  }
});

orbit.delete('/api/orbit/data-sources/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const src = await query(
    'SELECT id, collection_name FROM orbit_data_sources WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!src.rows.length) return c.json({ error: 'Not found' }, 404);

  const collectionName = (src.rows[0] as { collection_name?: string }).collection_name;
  if (collectionName && AI_SERVICE_URL) {
    try {
      await fetch(`${AI_SERVICE_URL}/orbit/delete-by-source`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection_name: collectionName, source_id: id }),
      });
    } catch (e) {
      console.warn('[orbit] delete-by-source (vector cleanup) failed:', (e as Error).message);
    }
  }

  await query('DELETE FROM orbit_indexing_jobs WHERE source_id = ?', [id]);
  await query('DELETE FROM orbit_data_sources WHERE id = ?', [id]);

  return c.json({ success: true });
});

// ---------- Microsoft OAuth (Outlook / SharePoint) ----------

orbit.get('/api/orbit/microsoft/auth-url', authMiddleware, async (c) => {
  const user = c.get('user');
  const sourceId = c.req.query('source_id')?.trim();
  if (!sourceId) return c.json({ error: 'source_id is required' }, 400);

  const srcResult = await query(
    'SELECT id, source_type FROM orbit_data_sources WHERE id = ? AND user_id = ?',
    [sourceId, user.id]
  );
  if (!srcResult.rows.length) return c.json({ error: 'Source not found' }, 404);
  const src = srcResult.rows[0] as { source_type: string };
  if (src.source_type !== 'outlook' && src.source_type !== 'sharepoint') {
    return c.json({ error: 'Source is not an Outlook or SharePoint source' }, 400);
  }

  const clientId = process.env.AZURE_CLIENT_ID?.trim();
  const clientSecret = process.env.AZURE_CLIENT_SECRET?.trim();
  const tenantId = (process.env.AZURE_TENANT_ID || 'common').trim();
  const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const redirectUri = `${apiUrl}/api/orbit/microsoft/callback`;
  if (!clientId || !clientSecret) {
    return c.json({ error: 'Microsoft OAuth is not configured (AZURE_CLIENT_ID / AZURE_CLIENT_SECRET)' }, 503);
  }

  const url = getMicrosoftAuthUrl({
    sourceId,
    redirectUri,
    clientId,
    tenantId,
  });
  return c.json({ url });
});

orbit.get('/api/orbit/microsoft/callback', async (c) => {
  const code = c.req.query('code')?.trim();
  const state = c.req.query('state')?.trim(); // source_id
  const appUrl = (process.env.APP_URL || 'http://localhost:3001').replace(/\/$/, '');
  const redirectSuccess = `${appUrl}/orbit?microsoft=success`;
  const redirectError = `${appUrl}/orbit?microsoft=error`;

  if (!code || !state) {
    return c.redirect(redirectError + '&message=' + encodeURIComponent('Missing code or state'));
  }

  const clientId = process.env.AZURE_CLIENT_ID?.trim();
  const clientSecret = process.env.AZURE_CLIENT_SECRET?.trim();
  const tenantId = (process.env.AZURE_TENANT_ID || 'common').trim();
  const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const redirectUri = `${apiUrl}/api/orbit/microsoft/callback`;

  if (!clientId || !clientSecret) {
    return c.redirect(redirectError + '&message=' + encodeURIComponent('Microsoft OAuth not configured'));
  }

  const sourceResult = await query(
    'SELECT id, user_id, name, source_type, config, collection_name FROM orbit_data_sources WHERE id = ?',
    [state]
  );
  if (!sourceResult.rows.length) {
    return c.redirect(redirectError + '&message=' + encodeURIComponent('Source not found'));
  }
  const source = sourceResult.rows[0] as { id: string; user_id: string; name: string; source_type: string; config: string; collection_name: string };
  if (source.source_type !== 'outlook' && source.source_type !== 'sharepoint') {
    return c.redirect(redirectError + '&message=' + encodeURIComponent('Invalid source type'));
  }

  try {
    const tokens = await exchangeCodeForTokens({
      code,
      redirectUri,
      clientId,
      clientSecret,
      tenantId,
    });
    const expiresAt = new Date(Date.now() + tokens.expires_in * 1000).toISOString();
    const newConfig = {
      ...parseOrbitConfig(source.config),
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: expiresAt,
    };
    await query(
      `UPDATE orbit_data_sources SET config = ?, status = 'indexing', updated_at = datetime('now') WHERE id = ?`,
      [encryptOrbitConfig(newConfig), source.id]
    );

    const jobId = randomUUID();
    await query(
      `INSERT INTO orbit_indexing_jobs (id, user_id, source_id, status, started_at)
       VALUES (?, ?, ?, 'processing', datetime('now'))`,
      [jobId, source.user_id, source.id]
    );
    const config = parseOrbitConfig(source.config);
    config.access_token = tokens.access_token;
    config.refresh_token = tokens.refresh_token;
    config.expires_at = expiresAt;
    const msLlmCfg = await getDefaultLLMConfig(source.user_id).catch(() => null);
    const msLlmApiKey = msLlmCfg?.provider?.toLowerCase() === 'openai' && msLlmCfg?.apiKey ? msLlmCfg.apiKey : null;
    const payload = {
      sourceId: source.id,
      jobId,
      sourceType: source.source_type,
      config: { ...config },
      collectionName: source.collection_name,
      sourceName: source.name,
      llmApiKey: msLlmApiKey,
    };
    const queued = await addOrbitIndexingJob(payload);
    if (!queued) {
      runOrbitIndexing(payload).catch((e) =>
        console.error('[orbit] Microsoft indexing error:', e.message)
      );
    }
    return c.redirect(redirectSuccess);
  } catch (e: any) {
    console.error('[orbit] Microsoft callback error:', e.message);
    return c.redirect(redirectError + '&message=' + encodeURIComponent(e.message || 'Token exchange failed'));
  }
});

// ---------- Jobs ----------

orbit.get('/api/orbit/jobs', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    `SELECT j.id, j.user_id, j.source_id, j.status, j.processed_chunks, j.total_chunks,
            j.error_message, j.started_at, j.completed_at, j.created_at,
            s.name AS source_name
     FROM orbit_indexing_jobs j
     LEFT JOIN orbit_data_sources s ON s.id = j.source_id
     WHERE j.user_id = ? ORDER BY j.created_at DESC LIMIT 50`,
    [user.id]
  );
  return c.json({ jobs: result.rows });
});

orbit.get('/api/orbit/jobs/:jobId', authMiddleware, async (c) => {
  const user = c.get('user');
  const jobId = c.req.param('jobId');
  const result = await query(
    'SELECT * FROM orbit_indexing_jobs WHERE id = ? AND user_id = ?',
    [jobId, user.id]
  );
  if (!result.rows.length) return c.json({ error: 'Not found' }, 404);
  return c.json({ job: result.rows[0] });
});

// ---------- Collection Management (Phase 1.6) ----------

orbit.get('/api/orbit/collections', authMiddleware, async (c) => {
  const user = c.get('user');
  const collectionName = orbitDefaultCollectionName(c, user.id);
  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/collections`, { method: 'GET' });
    if (!aiRes.ok) {
      return c.json({ collections: [], collection_name: collectionName, exists: false });
    }
    const { collections } = (await aiRes.json()) as { collections: string[] };
    const exists = Array.isArray(collections) && collections.includes(collectionName);
    return c.json({ collections, collection_name: collectionName, exists });
  } catch {
    return c.json({ collections: [], collection_name: collectionName, exists: false });
  }
});

orbit.post('/api/orbit/export-dataset', authMiddleware, async (c) => {
  const user = c.get('user');
  const collectionName = orbitDefaultCollectionName(c, user.id);
  const body = await c.req.json().catch(() => ({}));
  const limit = Math.min(50000, Math.max(1, Number(body?.limit) || 10000));
  const sourceIds = Array.isArray(body?.source_ids) ? body.source_ids : undefined;
  const format = ['json', 'jsonl', 'csv'].includes(String(body?.format || 'json').toLowerCase())
    ? String(body.format).toLowerCase()
    : 'json';

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collection_name: collectionName,
        limit,
        filter_payload: sourceIds?.length ? { source_ids: sourceIds } : undefined,
      }),
    });
    if (!aiRes.ok) {
      const err = (await aiRes.json().catch(() => ({}))) as { detail?: string };
      return c.json({ error: err.detail || 'Export failed' }, 500);
    }
    const data = (await aiRes.json()) as { chunks: any[]; count: number };
    const chunks = data.chunks || [];

    if (format === 'json') {
      return c.json({ chunks, count: chunks.length });
    }

    if (format === 'jsonl') {
      const jsonl = chunks.map((ch: any) => JSON.stringify(ch)).join('\n');
      return new Response(jsonl, {
        headers: {
          'Content-Type': 'application/x-ndjson',
          'Content-Disposition': `attachment; filename="orbit-export-${Date.now()}.jsonl"`,
        },
      });
    }

    if (format === 'csv') {
      const headers = ['id', 'text', 'source_name', 'source_id', 'source_type'];
      const rows = chunks.map((ch: any) =>
        headers.map((h) => {
          const v = String(ch[h] ?? '');
          return v.includes(',') || v.includes('"') || v.includes('\n') ? `"${v.replace(/"/g, '""')}"` : v;
        }).join(',')
      );
      const csv = [headers.join(','), ...rows].join('\r\n');
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv',
          'Content-Disposition': `attachment; filename="orbit-export-${Date.now()}.csv"`,
        },
      });
    }

    return c.json({ chunks, count: chunks.length });
  } catch (e: any) {
    return c.json({ error: e?.message || 'Export failed' }, 500);
  }
});

orbit.delete('/api/orbit/collections', authMiddleware, async (c) => {
  const user = c.get('user');
  const collectionName = orbitDefaultCollectionName(c, user.id);
  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/collections/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ collection_name: collectionName }),
    });
    if (!aiRes.ok) {
      const err = (await aiRes.json().catch(() => ({}))) as { detail?: string };
      return c.json({ error: err.detail || 'Failed to delete collection' }, 500);
    }
    return c.json({ success: true, deleted: collectionName });
  } catch (e: any) {
    return c.json({ error: e?.message || 'Failed to delete collection' }, 500);
  }
});

// ---------- Workspaces (Phase 3) ----------

orbit.post('/api/orbit/workspaces', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { name } = body;
  if (!name?.trim()) return c.json({ error: 'name is required' }, 400);

  const workspaceId = randomUUID();
  await query(
    `INSERT INTO orbit_workspaces (id, name, owner_id) VALUES (?, ?, ?)`,
    [workspaceId, name.trim(), user.id]
  );
  await query(
    `INSERT INTO orbit_workspace_members (id, workspace_id, user_id, role) VALUES (?, ?, ?, 'admin')`,
    [randomUUID(), workspaceId, user.id]
  );

  const row = (await query('SELECT * FROM orbit_workspaces WHERE id = ?', [workspaceId])).rows[0];
  return c.json({ workspace: row }, 201);
});

orbit.get('/api/orbit/workspaces', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    `SELECT w.* FROM orbit_workspaces w
     INNER JOIN orbit_workspace_members m ON m.workspace_id = w.id
     WHERE m.user_id = ?
     ORDER BY w.updated_at DESC`,
    [user.id]
  );
  return c.json({ workspaces: result.rows });
});

orbit.get('/api/orbit/workspaces/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const membership = await query(
    'SELECT role FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!membership.rows.length) return c.json({ error: 'Workspace not found' }, 404);

  const ws = (await query('SELECT * FROM orbit_workspaces WHERE id = ?', [id])).rows[0];
  if (!ws) return c.json({ error: 'Workspace not found' }, 404);

  const members = await query(
    `SELECT m.user_id, m.role, u.email, u.name
     FROM orbit_workspace_members m
     LEFT JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = ?`,
    [id]
  );

  return c.json({
    workspace: ws,
    members: members.rows.map((r: any) => ({
      user_id: r.user_id,
      role: r.role,
      email: r.email,
      name: r.name,
    })),
  });
});

orbit.post('/api/orbit/workspaces/:id/members', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json();
  const { user_id, email, role = 'member' } = body;

  const membership = await query(
    'SELECT role FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!membership.rows.length) return c.json({ error: 'Workspace not found' }, 404);
  const myRole = (membership.rows[0] as any).role;
  if (myRole !== 'admin') return c.json({ error: 'Admin role required to add members' }, 403);

  let targetUserId = user_id;
  if (!targetUserId && email) {
    const u = (await query('SELECT id FROM users WHERE LOWER(email) = LOWER(?)', [email])).rows[0] as any;
    if (!u) return c.json({ error: 'User not found with that email' }, 404);
    targetUserId = u.id;
  }
  if (!targetUserId) return c.json({ error: 'user_id or email is required' }, 400);

  const validRoles = ['admin', 'member', 'viewer'];
  if (!validRoles.includes(role)) return c.json({ error: 'role must be admin, member, or viewer' }, 400);

  try {
    await query(
      `INSERT INTO orbit_workspace_members (id, workspace_id, user_id, role) VALUES (?, ?, ?, ?)`,
      [randomUUID(), id, targetUserId, role]
    );
  } catch (e: any) {
    if (e.message?.includes('UNIQUE')) return c.json({ error: 'User is already a member' }, 409);
    throw e;
  }

  const member = (await query(
    `SELECT m.user_id, m.role, u.email, u.name FROM orbit_workspace_members m LEFT JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND m.user_id = ?`,
    [id, targetUserId]
  )).rows[0];
  return c.json({ member }, 201);
});

orbit.delete('/api/orbit/workspaces/:id/members/:userId', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const targetUserId = c.req.param('userId');

  const membership = await query(
    'SELECT role FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!membership.rows.length) return c.json({ error: 'Workspace not found' }, 404);
  const myRole = (membership.rows[0] as any).role;

  if (targetUserId === user.id) {
  } else if (myRole !== 'admin') {
    return c.json({ error: 'Admin role required to remove members' }, 403);
  }

  await query(
    'DELETE FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
    [id, targetUserId]
  );
  return c.json({ success: true });
});

orbit.delete('/api/orbit/workspaces/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const ws = (await query('SELECT * FROM orbit_workspaces WHERE id = ?', [id])).rows[0] as any;
  if (!ws) return c.json({ error: 'Workspace not found' }, 404);
  if (ws.owner_id !== user.id) return c.json({ error: 'Only the owner can delete the workspace' }, 403);

  await query('DELETE FROM orbit_workspace_members WHERE workspace_id = ?', [id]);
  await query('DELETE FROM orbit_workspaces WHERE id = ?', [id]);
  return c.json({ success: true });
});

// ---------- Search ----------

orbit.post('/api/orbit/search', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const searchQuery = body?.query ?? body?.q ?? '';
  const limit = Math.min(100, Math.max(1, Number(body?.limit) || 10));

  if (!String(searchQuery).trim()) return c.json({ results: [] });

  // Resolve which sources to search
  const filterPayload = await getAllowedSourceFilter(user.id, {
    workspace_id: body?.workspace_id,
    source_ids: body?.source_ids,
  });
  if (filterPayload === null) return c.json({ results: [], error: 'Workspace not found or access denied' }, 403);
  const hasExplicitFilter = body?.workspace_id || (Array.isArray(body?.source_ids) && body.source_ids.length > 0);
  if (hasExplicitFilter && filterPayload.source_ids?.length === 0) return c.json({ results: [] });

  try {
    // Each data source lives in its own Qdrant collection.
    // Build a map of collection_name → [source_ids] for all sources to search.
    let sourcesToSearch: { id: string; collection_name: string; org_id?: string | null }[] = [];

    if (filterPayload.source_ids?.length) {
      // Specific sources requested — look up their collections
      const placeholders = filterPayload.source_ids.map(() => '?').join(',');
      const rows = await query(
        `SELECT id, collection_name, org_id FROM orbit_data_sources WHERE id IN (${placeholders}) AND user_id = ? AND status = 'indexed'`,
        [...filterPayload.source_ids, user.id]
      );
      sourcesToSearch = rows.rows as { id: string; collection_name: string; org_id?: string | null }[];
    } else {
      // All sources — fetch every indexed source for this user
      const rows = await query(
        `SELECT id, collection_name, org_id FROM orbit_data_sources WHERE user_id = ? AND status = 'indexed'`,
        [user.id]
      );
      sourcesToSearch = rows.rows as { id: string; collection_name: string; org_id?: string | null }[];
    }

    if (!sourcesToSearch.length) return c.json({ results: [] });

    // Group sources by collection_name (multiple sources can share a collection in org mode)
    const collectionMap = new Map<string, string[]>();
    const defaultCollection = orbitDefaultCollectionName(c, user.id);
    for (const src of sourcesToSearch) {
      const col = src.collection_name
        || (src.org_id ? orbitCollectionNameForOrg(src.org_id) : null)
        || defaultCollection;
      if (!collectionMap.has(col)) collectionMap.set(col, []);
      collectionMap.get(col)!.push(src.id);
    }

    // Search each collection in parallel, fetch enough per collection to rank properly
    const searchLlmCfg = await getDefaultLLMConfig(user.id).catch(() => null);
    const searchLlmApiKey = searchLlmCfg?.provider?.toLowerCase() === 'openai' && searchLlmCfg?.apiKey ? searchLlmCfg.apiKey : null;
    const perCollectionLimit = Math.max(limit, Math.ceil(limit * 2 / collectionMap.size));
    const searchPromises = Array.from(collectionMap.entries()).map(([col, srcIds]) =>
      fetch(`${AI_SERVICE_URL}/orbit/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collection_name: col,
          query: String(searchQuery).trim(),
          limit: perCollectionLimit,
          filter_payload: { source_ids: srcIds },
          ...(searchLlmApiKey ? { llm_api_key: searchLlmApiKey } : {}),
        }),
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d: any) => (d.results as any[]) || [])
        .catch(() => [] as any[])
    );

    const allResultArrays = await Promise.all(searchPromises);
    // Merge and sort by score descending, take top `limit`
    const merged = ([] as any[])
      .concat(...allResultArrays)
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, limit);

    // Enrich results with source metadata from DB
    const resultSourceIds = [...new Set(merged.map((r: any) => r.source_id).filter(Boolean))];
    let sourcesMap: Record<string, any> = {};
    if (resultSourceIds.length) {
      const placeholders = resultSourceIds.map(() => '?').join(',');
      const srcs = await query(
        `SELECT id, name, source_type FROM orbit_data_sources WHERE id IN (${placeholders})`,
        resultSourceIds
      );
      for (const s of srcs.rows) sourcesMap[s.id] = s;
    }

    const enriched = merged.map((r: any) => ({
      ...r,
      source_name: sourcesMap[r.source_id]?.name ?? r.source_name ?? 'Unknown',
      source_type: sourcesMap[r.source_id]?.source_type ?? r.source_type ?? 'text',
    }));

    // Fire-and-forget: log the search query for analytics
    query(
      `INSERT INTO orbit_search_logs (id, user_id, query, result_count) VALUES (?, ?, ?, ?)`,
      [randomUUID(), user.id, String(searchQuery).trim(), enriched.length]
    ).catch(() => {});

    return c.json({ results: enriched });
  } catch {
    return c.json({ results: [], error: 'Search failed' });
  }
});

// ---------- Agents ----------

orbit.get('/api/orbit/agents', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    'SELECT * FROM orbit_agents WHERE user_id = ? ORDER BY created_at DESC',
    [user.id]
  );
  return c.json({ agents: result.rows });
});

orbit.post('/api/orbit/agents', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { name, description, instructions, tools, source_ids: bodySourceIds, salesforce_org_id: bodySalesforceOrgId, connector_instance_ids: bodyConnectorInstanceIds } = body;

  if (!name?.trim()) return c.json({ error: 'name is required' }, 400);

  const toolsJson = Array.isArray(tools) ? JSON.stringify(tools.filter((t: unknown) => typeof t === 'string')) : '[]';
  const sourceIds = Array.isArray(bodySourceIds) ? bodySourceIds.filter((id: unknown) => typeof id === 'string') : [];
  if (sourceIds.length > 0) {
    const placeholders = sourceIds.map(() => '?').join(',');
    const owned = await query(
      `SELECT id FROM orbit_data_sources WHERE id IN (${placeholders}) AND user_id = ?`,
      [...sourceIds, user.id]
    );
    if (owned.rows.length !== sourceIds.length) {
      return c.json({ error: 'One or more selected data sources not found or access denied' }, 400);
    }
  }
  const sourceIdsJson = JSON.stringify(sourceIds);

  let salesforceOrgId: string | null = typeof bodySalesforceOrgId === 'string' && bodySalesforceOrgId.trim() ? bodySalesforceOrgId.trim() : null;
  if (salesforceOrgId) {
    const orgCheck = await query('SELECT id FROM salesforce_orgs WHERE id = ? AND user_id = ?', [salesforceOrgId, user.id]);
    if (!orgCheck.rows.length) {
      return c.json({ error: 'Selected connected org not found or access denied' }, 400);
    }
  }

  let connectorInstanceIdsJson: string | null = null;
  if (bodyConnectorInstanceIds && typeof bodyConnectorInstanceIds === 'object') {
    const valid: Record<string, string> = {};
    for (const [connectorId, instId] of Object.entries(bodyConnectorInstanceIds)) {
      if (connectorId && typeof instId === 'string' && instId.trim()) {
        const instCheck = await query('SELECT id FROM gruveon_connector_instances WHERE id = ? AND user_id = ?', [instId.trim(), user.id]);
        if (instCheck.rows.length) valid[connectorId] = instId.trim();
      }
    }
    if (Object.keys(valid).length) connectorInstanceIdsJson = JSON.stringify(valid);
  }

  const agentId = randomUUID();
  await query(
    `INSERT INTO orbit_agents (id, user_id, name, description, instructions, tools, source_ids, salesforce_org_id, connector_instance_ids, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')`,
    [agentId, user.id, name.trim(), description ?? '', instructions ?? '', toolsJson, sourceIdsJson, salesforceOrgId, connectorInstanceIdsJson]
  );

  const result = await query('SELECT * FROM orbit_agents WHERE id = ?', [agentId]);
  return c.json({ agent: result.rows[0] }, 201);
});

orbit.put('/api/orbit/agents/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json();
  const { name, description, instructions, status, tools, source_ids: bodySourceIds, salesforce_org_id: bodySalesforceOrgId, connector_instance_ids: bodyConnectorInstanceIds } = body;

  const existing = await query(
    'SELECT id FROM orbit_agents WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);

  const toolsJson = tools !== undefined
    ? (Array.isArray(tools) ? JSON.stringify(tools.filter((t: unknown) => typeof t === 'string')) : '[]')
    : undefined;

  let sourceIdsJson: string | undefined;
  if (bodySourceIds !== undefined) {
    const sourceIds = Array.isArray(bodySourceIds) ? bodySourceIds.filter((sid: unknown) => typeof sid === 'string') : [];
    if (sourceIds.length > 0) {
      const placeholders = sourceIds.map(() => '?').join(',');
      const owned = await query(
        `SELECT id FROM orbit_data_sources WHERE id IN (${placeholders}) AND user_id = ?`,
        [...sourceIds, user.id]
      );
      if (owned.rows.length !== sourceIds.length) {
        return c.json({ error: 'One or more selected data sources not found or access denied' }, 400);
      }
    }
    sourceIdsJson = JSON.stringify(sourceIds);
  }

  const updates: string[] = [
    'name = COALESCE(?, name)',
    'description = COALESCE(?, description)',
    'instructions = COALESCE(?, instructions)',
    'status = COALESCE(?, status)',
    "updated_at = datetime('now')",
  ];
  const params: unknown[] = [name ?? null, description ?? null, instructions ?? null, status ?? null];
  if (toolsJson !== undefined) {
    updates.push('tools = ?');
    params.push(toolsJson);
  }
  if (sourceIdsJson !== undefined) {
    updates.push('source_ids = ?');
    params.push(sourceIdsJson);
  }
  if (bodySalesforceOrgId !== undefined) {
    let salesforceOrgId: string | null = typeof bodySalesforceOrgId === 'string' && bodySalesforceOrgId.trim() ? bodySalesforceOrgId.trim() : null;
    if (salesforceOrgId) {
      const orgCheck = await query('SELECT id FROM salesforce_orgs WHERE id = ? AND user_id = ?', [salesforceOrgId, user.id]);
      if (!orgCheck.rows.length) {
        return c.json({ error: 'Selected connected org not found or access denied' }, 400);
      }
    }
    updates.push('salesforce_org_id = ?');
    params.push(salesforceOrgId);
  }
  if (bodyConnectorInstanceIds !== undefined) {
    let connectorInstanceIdsJson: string | null = null;
    if (bodyConnectorInstanceIds && typeof bodyConnectorInstanceIds === 'object') {
      const valid: Record<string, string> = {};
      for (const [connectorId, instId] of Object.entries(bodyConnectorInstanceIds)) {
        if (connectorId && typeof instId === 'string' && instId.trim()) {
          const instCheck = await query('SELECT id FROM gruveon_connector_instances WHERE id = ? AND user_id = ?', [instId.trim(), user.id]);
          if (instCheck.rows.length) valid[connectorId] = instId.trim();
        }
      }
      if (Object.keys(valid).length) connectorInstanceIdsJson = JSON.stringify(valid);
    }
    updates.push('connector_instance_ids = ?');
    params.push(connectorInstanceIdsJson);
  }
  params.push(id);

  await query(
    `UPDATE orbit_agents SET ${updates.join(', ')} WHERE id = ?`,
    params
  );

  const result = await query('SELECT * FROM orbit_agents WHERE id = ?', [id]);
  return c.json({ agent: result.rows[0] });
});

orbit.delete('/api/orbit/agents/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const existing = await query(
    'SELECT id FROM orbit_agents WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);

  await query('DELETE FROM orbit_agent_runs WHERE agent_id = ?', [id]);
  await query('DELETE FROM orbit_agents WHERE id = ?', [id]);

  return c.json({ success: true });
});

// ---------- Agent Runs ----------

orbit.get('/api/orbit/agents/:id/runs', authMiddleware, async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');

  const agentCheck = await query(
    'SELECT id FROM orbit_agents WHERE id = ? AND user_id = ?',
    [agentId, user.id]
  );
  if (!agentCheck.rows.length) return c.json({ error: 'Not found' }, 404);

  const result = await query(
    'SELECT * FROM orbit_agent_runs WHERE agent_id = ? ORDER BY created_at DESC LIMIT 50',
    [agentId]
  );
  return c.json({ runs: result.rows });
});

orbit.post('/api/orbit/agents/:id/run', authMiddleware, async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const message = body.message ?? body.input;
  const history = body.history ?? [];

  if (!message?.trim()) return c.json({ error: 'message is required' }, 400);

  const agentResult = await query(
    'SELECT * FROM orbit_agents WHERE id = ? AND user_id = ?',
    [agentId, user.id]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found' }, 404);
  const agent = agentResult.rows[0] as Record<string, unknown>;

  const result = await runOrbitAgent(agent, user.id, {
    message: String(message).trim(),
    history: Array.isArray(history) ? history : [],
    org_id: body.org_id ?? c.req.header('X-Org-Id'),
  });

  if ('error' in result) return c.json({ error: result.error }, result.status);
  return c.json(result);
});

// Streaming agent run (legacy search-then-LLM only; tool-calling agents use non-streaming)
orbit.post('/api/orbit/agents/:id/run/stream', authMiddleware, async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const body = await c.req.json();
  const { message, history = [] } = body;

  if (!message?.trim()) return c.json({ error: 'message is required' }, 400);

  const agentResult = await query(
    'SELECT * FROM orbit_agents WHERE id = ? AND user_id = ?',
    [agentId, user.id]
  );
  if (!agentResult.rows.length) return c.json({ error: 'Agent not found' }, 404);
  const agent = agentResult.rows[0];

  const llmConfig = await getDefaultLLMConfig(user.id);
  if (!llmConfig) {
    return c.json({ error: 'No LLM configured. Please add an LLM provider in Settings.' }, 400);
  }

  let tools: string[] = [];
  try {
    const toolsRaw = agent.tools;
    if (toolsRaw && typeof toolsRaw === 'string') {
      const parsed = JSON.parse(toolsRaw);
      tools = Array.isArray(parsed) ? parsed.filter((t: unknown) => typeof t === 'string') : [];
    }
  } catch { /* ignore */ }
  const useTools = tools.length > 0 && tools.some((t: string) => ['search', 'http', 'salesforce', 'jira', 'github'].includes(t));

  const reqOrgId = body.org_id ?? c.req.header('X-Org-Id');
  let collectionName: string;
  let filterPayload: { source_ids: string[] } | undefined;
  try {
    const agentSourceIdsRaw = (agent as any).source_ids;
    const agentSourceIds = Array.isArray(agentSourceIdsRaw)
      ? agentSourceIdsRaw
      : typeof agentSourceIdsRaw === 'string'
        ? (() => { try { return JSON.parse(agentSourceIdsRaw); } catch { return []; } })()
        : [];
    if (agentSourceIds.length > 0) {
      const firstId = agentSourceIds[0];
      const srcRow = await query(
        'SELECT id, collection_name, org_id FROM orbit_data_sources WHERE id = ? AND user_id = ?',
        [firstId, user.id]
      );
      if (srcRow.rows.length) {
        const row = srcRow.rows[0] as { collection_name: string; org_id?: string | null };
        collectionName = row.collection_name
          || (row.org_id ? orbitCollectionNameForOrg(row.org_id) : null)
          || (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null)
          || `orbit_${user.id.replace(/-/g, '')}`;
        filterPayload = { source_ids: agentSourceIds };
      } else {
        collectionName = (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null)
          || `orbit_${user.id.replace(/-/g, '')}`;
      }
    } else {
      collectionName = (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null)
        || `orbit_${user.id.replace(/-/g, '')}`;
    }
  } catch {
    collectionName = (reqOrgId && String(reqOrgId).trim() ? orbitCollectionNameForOrg(String(reqOrgId).trim()) : null)
      || `orbit_${user.id.replace(/-/g, '')}`;
  }

  let agentInstructions = (agent as any).instructions ?? '';

  // For tool agents: resolve Salesforce orgs + connector instances
  let salesforceOrgs: { id: string; org_name: string }[] = [];
  let connectorInstances: Record<string, string> = {};
  const hasSalesforce = tools.includes('salesforce');
  const hasJira = tools.includes('jira');
  const hasGitHub = tools.includes('github');
  const nodeApiUrl = (process.env.API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET?.trim() || '';

  if (hasSalesforce) {
    const agentOrgId = (agent as any).salesforce_org_id;
    try {
      if (agentOrgId) {
        const one = await query('SELECT id, org_id, org_name FROM salesforce_orgs WHERE id = ? AND user_id = ?', [agentOrgId, user.id]);
        if (one.rows.length) {
          const r = one.rows[0] as { id: string; org_id?: string; org_name?: string };
          salesforceOrgs = [{ id: r.id, org_name: r.org_name || r.org_id || 'Org' }];
        }
      }
      if (!salesforceOrgs.length) {
        const orgsRes = await query('SELECT id, org_id, org_name FROM salesforce_orgs WHERE user_id = ?', [user.id]);
        salesforceOrgs = (orgsRes.rows as { id: string; org_id?: string; org_name?: string }[]).map(r => ({ id: r.id, org_name: r.org_name || r.org_id || 'Org' }));
      }
    } catch { /* ignore */ }
  }
  try {
    const raw = (agent as any).connector_instance_ids;
    if (raw && typeof raw === 'string') {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed.jira && hasJira) connectorInstances.jira = parsed.jira;
      if (parsed.github && hasGitHub) connectorInstances.github = parsed.github;
    }
  } catch { /* ignore */ }

  const pythonEndpoint = useTools ? '/orbit/agent/run/stream/tools' : '/orbit/agent/run/stream';
  const aiRes = await fetch(`${AI_SERVICE_URL}${pythonEndpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      history,
      collection_name: collectionName,
      agent_instructions: agentInstructions,
      tools: useTools ? tools : [],
      llm_provider: llmConfig.provider,
      llm_api_key: llmConfig.apiKey,
      llm_model: llmConfig.model,
      filter_payload: filterPayload,
      ...(useTools && {
        user_id: user.id,
        node_api_url: nodeApiUrl,
        internal_secret: internalSecret,
        salesforce_orgs: salesforceOrgs.length ? salesforceOrgs : undefined,
        connector_instances: Object.keys(connectorInstances).length ? connectorInstances : undefined,
      }),
    }),
  });

  if (!aiRes.ok) {
    const errText = await aiRes.text();
    return c.json({ error: `AI service error ${aiRes.status}: ${errText}` }, 500);
  }

  return new Response(aiRes.body, {
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
});

// ---------- Agent API Keys (for embed) ----------

function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

orbit.post('/api/orbit/agents/:id/api-keys', authMiddleware, async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const name = body?.name || 'Embed';

  const agentCheck = await query(
    'SELECT id FROM orbit_agents WHERE id = ? AND user_id = ?',
    [agentId, user.id]
  );
  if (!agentCheck.rows.length) return c.json({ error: 'Agent not found' }, 404);

  const rawKey = `orbit_${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const keyHash = hashApiKey(rawKey);
  const keyId = randomUUID();

  await query(
    `INSERT INTO orbit_agent_api_keys (id, agent_id, key_hash, name) VALUES (?, ?, ?, ?)`,
    [keyId, agentId, keyHash, name]
  );

  return c.json({
    id: keyId,
    name,
    api_key: rawKey,
    created_at: new Date().toISOString(),
  }, 201);
});

orbit.get('/api/orbit/agents/:id/api-keys', authMiddleware, async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');

  const agentCheck = await query(
    'SELECT id FROM orbit_agents WHERE id = ? AND user_id = ?',
    [agentId, user.id]
  );
  if (!agentCheck.rows.length) return c.json({ error: 'Agent not found' }, 404);

  const result = await query(
    'SELECT id, name, created_at FROM orbit_agent_api_keys WHERE agent_id = ? ORDER BY created_at DESC',
    [agentId]
  );

  return c.json({ api_keys: result.rows });
});

orbit.delete('/api/orbit/agents/:id/api-keys/:keyId', authMiddleware, async (c) => {
  const user = c.get('user');
  const agentId = c.req.param('id');
  const keyId = c.req.param('keyId');

  const agentCheck = await query(
    'SELECT id FROM orbit_agents WHERE id = ? AND user_id = ?',
    [agentId, user.id]
  );
  if (!agentCheck.rows.length) return c.json({ error: 'Agent not found' }, 404);

  await query('DELETE FROM orbit_agent_api_keys WHERE id = ? AND agent_id = ?', [keyId, agentId]);

  return c.json({ success: true });
});

// ---------- Public Embed Chat (no auth — API key in header) ----------

orbit.options('/api/public/orbit/chat', (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');
  return c.text('', 204);
});

orbit.post('/api/public/orbit/chat', async (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');

  if (c.req.method === 'OPTIONS') return c.text('', 204);

  const body = await c.req.json().catch(() => ({}));
  const apiKey = (c.req.header('X-Api-Key') || body?.api_key || '').trim();
  if (!apiKey) return c.json({ error: 'Missing X-Api-Key header' }, 401);

  const keyHash = hashApiKey(apiKey.trim());
  const keyRow = await query(
    'SELECT k.agent_id, a.user_id, a.instructions, a.tools FROM orbit_agent_api_keys k JOIN orbit_agents a ON a.id = k.agent_id WHERE k.key_hash = ?',
    [keyHash]
  );
  if (!keyRow.rows.length) return c.json({ error: 'Invalid API key' }, 401);

  const { agent_id: agentId, user_id: userId, instructions, tools: toolsRaw } = keyRow.rows[0];

  const message = body?.message?.trim();
  const history = body?.history || [];

  if (!message) return c.json({ error: 'message is required' }, 400);

  const agentResult = await query('SELECT * FROM orbit_agents WHERE id = ?', [agentId]);
  const agent = agentResult.rows[0];
  if (!agent || agent.status !== 'active') return c.json({ error: 'Agent not available' }, 400);

  const llmConfig = await getDefaultLLMConfig(userId);
  if (!llmConfig) return c.json({ error: 'Agent configuration error' }, 500);

  const collectionName = `orbit_${userId.replace(/-/g, '')}`;

  let tools: string[] = [];
  try {
    const t = toolsRaw ?? agent.tools;
    if (t && typeof t === 'string') {
      const parsed = JSON.parse(t);
      tools = Array.isArray(parsed) ? parsed.filter((x: unknown) => typeof x === 'string') : [];
    }
  } catch { /* ignore */ }

  const hasSalesforce = tools.includes('salesforce');
  let salesforceOrgs: { id: string; org_name: string }[] = [];
  if (hasSalesforce) {
    const agentOrgId = (agent as any).salesforce_org_id;
    try {
      if (agentOrgId && typeof agentOrgId === 'string') {
        const one = await query(
          'SELECT id, org_id, org_name FROM salesforce_orgs WHERE id = ? AND user_id = ?',
          [agentOrgId.trim(), userId]
        );
        if (one.rows.length) {
          const r = one.rows[0] as any;
          salesforceOrgs = [{ id: r.id, org_name: r.org_name || r.org_id || 'Org' }];
        }
      }
      if (salesforceOrgs.length === 0) {
        const orgsRes = await query(
          'SELECT id, org_id, org_name FROM salesforce_orgs WHERE user_id = ?',
          [userId]
        );
        salesforceOrgs = orgsRes.rows.map((r: any) => ({ id: r.id, org_name: r.org_name || r.org_id || 'Org' }));
      }
    } catch { /* ignore */ }
  }

  const nodeApiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET || 'orbit-internal-dev';

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/agent/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history,
        collection_name: collectionName,
        agent_instructions: instructions ?? agent.instructions ?? '',
        tools: tools.length ? tools : undefined,
        user_id: hasSalesforce ? userId : undefined,
        node_api_url: hasSalesforce ? nodeApiUrl : undefined,
        internal_secret: hasSalesforce ? internalSecret : undefined,
        salesforce_orgs: hasSalesforce && salesforceOrgs.length ? salesforceOrgs : undefined,
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      return c.json({ error: `AI service error: ${errText}` }, 500);
    }

    const data = (await aiRes.json()) as {
      answer: string;
      steps: any[];
      sources: string[];
      usage?: { input_tokens?: number; output_tokens?: number; model?: string };
    };

    if (data.usage && (data.usage.input_tokens || data.usage.output_tokens)) {
      logLLMUsage({
        userId,
        orgId: null,
        callType: 'orbit_agent_run',
        provider: llmConfig.provider,
        model: data.usage.model || llmConfig.model,
        inputTokens: data.usage.input_tokens ?? 0,
        outputTokens: data.usage.output_tokens ?? 0,
        metadata: { agent_id: agentId, source: 'embed' },
      }).catch(() => {});
    }

    return c.json({ answer: data.answer, steps: data.steps ?? [], sources: data.sources ?? [] });
  } catch (e: any) {
    return c.json({ error: e.message || 'Chat failed' }, 500);
  }
});

// ---------- Public streaming chat endpoint (used by embed widget) ----------

orbit.options('/api/public/orbit/chat/stream', (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');
  return c.text('', 204);
});

orbit.post('/api/public/orbit/chat/stream', async (c) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('Access-Control-Allow-Methods', 'POST, OPTIONS');
  c.header('Access-Control-Allow-Headers', 'Content-Type, X-Api-Key');

  const body = await c.req.json().catch(() => ({}));
  const apiKey = (c.req.header('X-Api-Key') || body?.api_key || '').trim();
  if (!apiKey) return c.json({ error: 'Missing X-Api-Key header' }, 401);

  const keyHash = hashApiKey(apiKey.trim());
  const keyRow = await query(
    'SELECT k.agent_id, a.user_id, a.instructions, a.tools FROM orbit_agent_api_keys k JOIN orbit_agents a ON a.id = k.agent_id WHERE k.key_hash = ?',
    [keyHash]
  );
  if (!keyRow.rows.length) return c.json({ error: 'Invalid API key' }, 401);

  const { agent_id: agentId, user_id: userId, instructions, tools: toolsRaw } = keyRow.rows[0];

  const message = body?.message?.trim();
  const history = body?.history || [];
  if (!message) return c.json({ error: 'message is required' }, 400);

  const agentResult = await query('SELECT * FROM orbit_agents WHERE id = ?', [agentId]);
  const agent = agentResult.rows[0];
  if (!agent || agent.status !== 'active') return c.json({ error: 'Agent not available' }, 400);

  const llmConfig = await getDefaultLLMConfig(userId);
  if (!llmConfig) return c.json({ error: 'Agent configuration error' }, 500);

  const collectionName = `orbit_${userId.replace(/-/g, '')}`;

  let tools: string[] = [];
  try {
    const t = toolsRaw ?? agent.tools;
    if (t && typeof t === 'string') {
      const parsed = JSON.parse(t);
      tools = Array.isArray(parsed) ? parsed.filter((x: unknown) => typeof x === 'string') : [];
    }
  } catch { /* ignore */ }

  const useTools = tools.length > 0 && tools.some((t: string) => ['search', 'http', 'salesforce', 'jira', 'github'].includes(t));
  const hasSalesforce = tools.includes('salesforce');
  const hasJira = tools.includes('jira');
  const hasGitHub = tools.includes('github');
  const nodeApiUrl = (process.env.API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET || 'orbit-internal-dev';

  let salesforceOrgs: { id: string; org_name: string }[] = [];
  if (hasSalesforce) {
    const agentOrgId = (agent as any).salesforce_org_id;
    try {
      if (agentOrgId) {
        const one = await query('SELECT id, org_id, org_name FROM salesforce_orgs WHERE id = ? AND user_id = ?', [agentOrgId, userId]);
        if (one.rows.length) {
          const r = one.rows[0] as any;
          salesforceOrgs = [{ id: r.id, org_name: r.org_name || r.org_id || 'Org' }];
        }
      }
      if (!salesforceOrgs.length) {
        const orgsRes = await query('SELECT id, org_id, org_name FROM salesforce_orgs WHERE user_id = ?', [userId]);
        salesforceOrgs = orgsRes.rows.map((r: any) => ({ id: r.id, org_name: r.org_name || r.org_id || 'Org' }));
      }
    } catch { /* ignore */ }
  }

  let connectorInstances: Record<string, string> = {};
  try {
    const raw = (agent as any).connector_instance_ids;
    if (raw && typeof raw === 'string') {
      const parsed = JSON.parse(raw) as Record<string, string>;
      if (parsed.jira && hasJira) connectorInstances.jira = parsed.jira;
      if (parsed.github && hasGitHub) connectorInstances.github = parsed.github;
    }
  } catch { /* ignore */ }

  const pythonEndpoint = useTools ? '/orbit/agent/run/stream/tools' : '/orbit/agent/run/stream';

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}${pythonEndpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        history,
        collection_name: collectionName,
        agent_instructions: instructions ?? agent.instructions ?? '',
        tools: useTools ? tools : [],
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
        ...(useTools && {
          user_id: userId,
          node_api_url: nodeApiUrl,
          internal_secret: internalSecret,
          salesforce_orgs: salesforceOrgs.length ? salesforceOrgs : undefined,
          connector_instances: Object.keys(connectorInstances).length ? connectorInstances : undefined,
        }),
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      return c.json({ error: `AI service error: ${errText}` }, 500);
    }

    return new Response(aiRes.body, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
        'Access-Control-Allow-Origin': '*',
      },
    });
  } catch (e: any) {
    return c.json({ error: e.message || 'Stream failed' }, 500);
  }
});

// ---------- Workflows ----------

function sanitizeWorkflow(w: any) {
  if (!w) return w;
  const { webhook_secret, ...rest } = w;
  return { ...rest, webhook_enabled: !!webhook_secret };
}

/** Resolve agent_id in workflow steps: fetch agent instructions for multi-agent flows */
async function resolveAgentSteps(userId: string, steps: any[]): Promise<any[]> {
  if (!Array.isArray(steps)) return steps;
  const resolved = [];
  for (const s of steps) {
    if (s.type === 'agent' && s.config?.agent_id) {
      const agentRow = await query(
        'SELECT instructions FROM orbit_agents WHERE id = ? AND user_id = ?',
        [s.config.agent_id, userId]
      );
      const instructions = agentRow.rows[0]?.instructions ?? '';
      resolved.push({
        ...s,
        config: { ...s.config, instructions, agent_id: s.config.agent_id },
      });
    } else {
      resolved.push(s);
    }
  }
  return resolved;
}

/** Collect workflow_id from steps that have type === 'workflow' */
function collectWorkflowIdsFromSteps(steps: any[]): string[] {
  if (!Array.isArray(steps)) return [];
  const ids: string[] = [];
  for (const s of steps) {
    if (s?.type === 'workflow' && s?.config?.workflow_id) {
      ids.push(String(s.config.workflow_id).trim());
    }
  }
  return [...new Set(ids)];
}

/** Build workflows map for subflows: fetch nested workflows (same user) up to depth 2 and resolve steps */
async function buildWorkflowsMap(
  userId: string,
  mainSteps: any[],
  depthLimit = 2
): Promise<Record<string, any[]>> {
  const map: Record<string, any[]> = {};
  let toFetch = new Set<string>(collectWorkflowIdsFromSteps(mainSteps));
  let depth = 0;
  while (depth < depthLimit && toFetch.size > 0) {
    const nextIds = new Set<string>();
    for (const wfId of toFetch) {
      if (map[wfId]) continue;
      const rows = await query(
        'SELECT id, steps FROM orbit_workflows WHERE id = ? AND user_id = ?',
        [wfId, userId]
      );
      if (!rows.rows.length) continue;
      const wf = rows.rows[0] as { id: string; steps: string };
      let childSteps: any[];
      try {
        childSteps = JSON.parse(wf.steps || '[]');
      } catch {
        childSteps = [];
      }
      if (!Array.isArray(childSteps)) childSteps = [];
      childSteps = await resolveAgentSteps(userId, childSteps);
      map[wfId] = childSteps;
      for (const id of collectWorkflowIdsFromSteps(childSteps)) {
        if (!map[id]) nextIds.add(id);
      }
    }
    toFetch = nextIds;
    depth++;
  }
  return map;
}

orbit.get('/api/orbit/workflows', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    'SELECT * FROM orbit_workflows WHERE user_id = ? ORDER BY created_at DESC',
    [user.id]
  );
  return c.json({ workflows: result.rows.map(sanitizeWorkflow) });
});

orbit.post('/api/orbit/workflows', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { name, description, steps = [], trigger_type = 'manual' } = body;

  if (!name?.trim()) return c.json({ error: 'name is required' }, 400);
  if (!Array.isArray(steps)) return c.json({ error: 'steps must be an array' }, 400);

  const workflowId = randomUUID();
  await query(
    `INSERT INTO orbit_workflows (id, user_id, name, description, trigger_type, steps, status)
     VALUES (?, ?, ?, ?, ?, ?, 'active')`,
    [workflowId, user.id, name.trim(), description ?? '', trigger_type, JSON.stringify(steps)]
  );

  const result = await query('SELECT * FROM orbit_workflows WHERE id = ?', [workflowId]);
  return c.json({ workflow: sanitizeWorkflow(result.rows[0]) }, 201);
});

orbit.put('/api/orbit/workflows/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json();
  const { name, description, steps, status, schedule_type, schedule_time, error_workflow_id } = body;

  const existing = await query(
    'SELECT id FROM orbit_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);

  const validSchedules = ['none', 'hourly', 'daily', 'weekly'];
  const schedType = validSchedules.includes(schedule_type) ? schedule_type : undefined;
  const schedTime = schedule_time && /^\d{1,2}:\d{2}$/.test(String(schedule_time)) ? String(schedule_time) : undefined;
  const nextRunAt = schedType && schedType !== 'none' ? getNextWorkflowRunAt(schedType, schedTime || '09:00') : null;

  const stepsJson = steps !== undefined ? JSON.stringify(steps) : null;
  const errWfId = error_workflow_id !== undefined
    ? (error_workflow_id === null || error_workflow_id === '' ? null : (error_workflow_id || null))
    : undefined;
  const updateErrWf = errWfId !== undefined;
  await query(
    updateErrWf
      ? `UPDATE orbit_workflows
         SET name = COALESCE(?, name),
             description = COALESCE(?, description),
             steps = COALESCE(?, steps),
             status = COALESCE(?, status),
             schedule_type = COALESCE(?, schedule_type, 'none'),
             schedule_time = COALESCE(?, schedule_time),
             next_run_at = ?,
             error_workflow_id = ?,
             updated_at = datetime('now')
         WHERE id = ?`
      : `UPDATE orbit_workflows
         SET name = COALESCE(?, name),
             description = COALESCE(?, description),
             steps = COALESCE(?, steps),
             status = COALESCE(?, status),
             schedule_type = COALESCE(?, schedule_type, 'none'),
             schedule_time = COALESCE(?, schedule_time),
             next_run_at = ?,
             updated_at = datetime('now')
         WHERE id = ?`,
    updateErrWf
      ? [name ?? null, description ?? null, stepsJson, status ?? null, schedType ?? null, schedTime ?? null, nextRunAt, errWfId, id]
      : [name ?? null, description ?? null, stepsJson, status ?? null, schedType ?? null, schedTime ?? null, nextRunAt, id]
  );

  const result = await query('SELECT * FROM orbit_workflows WHERE id = ?', [id]);
  return c.json({ workflow: sanitizeWorkflow(result.rows[0]) });
});

// Webhook trigger — no JWT; auth via X-Webhook-Secret header
// Query ?respond=body or header X-Webhook-Respond: body → return final_output as response body (for Respond to Webhook)
orbit.post('/api/orbit/workflows/:id/webhook', async (c) => {
  const workflowId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const secret = c.req.header('X-Webhook-Secret') || body.secret;
  const respondBody =
    c.req.query('respond') === 'body' || c.req.header('X-Webhook-Respond') === 'body';
  if (!secret?.trim()) {
    return c.json({ error: 'Missing X-Webhook-Secret header or body.secret' }, 401);
  }

  const wfResult = await query(
    'SELECT * FROM orbit_workflows WHERE id = ? AND webhook_secret IS NOT NULL AND webhook_secret = ?',
    [workflowId, String(secret).trim()]
  );
  if (!wfResult.rows.length) {
    return c.json({ error: 'Workflow not found or invalid webhook secret' }, 404);
  }
  const workflow = wfResult.rows[0];
  const userId = workflow.user_id;

  const input = body.input ?? body.trigger_input ?? '';

  const rawSteps = JSON.parse(workflow.steps || '[]');
  if (!rawSteps.length) return c.json({ error: 'Workflow has no steps' }, 400);
  const steps = await resolveAgentSteps(userId, rawSteps);
  const workflowsMap = await buildWorkflowsMap(userId, steps);

  const llmConfig = await getDefaultLLMConfig(userId);
  if (!llmConfig) {
    return c.json({ error: 'No LLM configured for workflow owner' }, 400);
  }

  const runId = randomUUID();
  const collectionName = `orbit_${userId.replace(/-/g, '')}`;

  await query(
    `INSERT INTO orbit_workflow_runs (id, user_id, workflow_id, trigger_input, status, started_at)
     VALUES (?, ?, ?, ?, 'running', datetime('now'))`,
    [runId, userId, workflowId, input]
  );

  const nodeApiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET || 'orbit-internal-dev';

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/workflow/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        steps,
        trigger_input: input,
        collection_name: collectionName,
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
        user_id: userId,
        node_api_url: nodeApiUrl,
        internal_secret: internalSecret,
        workflows: Object.keys(workflowsMap).length ? workflowsMap : undefined,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI service error ${aiRes.status}: ${errText}`);
    }

    const data = (await aiRes.json()) as {
      step_outputs: any[];
      final_output: string;
      usage?: { input_tokens?: number; output_tokens?: number; model?: string };
    };

    if (data.usage && (data.usage.input_tokens || data.usage.output_tokens)) {
      logLLMUsage({
        userId,
        orgId: null,
        callType: 'orbit_workflow_run',
        provider: llmConfig.provider,
        model: data.usage.model || llmConfig.model,
        inputTokens: data.usage.input_tokens ?? 0,
        outputTokens: data.usage.output_tokens ?? 0,
        metadata: { workflow_id: workflowId },
      }).catch(() => {});
    }

    await query(
      `UPDATE orbit_workflow_runs
       SET status = 'completed', step_outputs = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [JSON.stringify(data.step_outputs ?? []), runId]
    );

    query(
      `INSERT INTO orbit_audit_log (id, user_id, action, resource_type, resource_id, details)
       VALUES (?, ?, 'workflow_run', 'workflow', ?, ?)`,
      [randomUUID(), userId, workflowId, JSON.stringify({ run_id: runId, workflow_name: workflow.name })]
    ).catch(() => {});

    if (respondBody) {
      const output = data.final_output ?? '';
      try {
        const parsed = JSON.parse(output);
        return c.json(parsed, 200);
      } catch {
        return c.text(output, 200, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
    }

    return c.json({
      run_id: runId,
      step_outputs: data.step_outputs ?? [],
      final_output: data.final_output ?? '',
    });
  } catch (e: any) {
    await query(
      `UPDATE orbit_workflow_runs
       SET status = 'failed', error_message = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [e.message, runId]
    );
    return c.json({ error: e.message }, 500);
  }
});

orbit.delete('/api/orbit/workflows/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const existing = await query(
    'SELECT id FROM orbit_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);

  await query('DELETE FROM orbit_workflow_runs WHERE workflow_id = ?', [id]);
  await query('DELETE FROM orbit_workflows WHERE id = ?', [id]);

  return c.json({ success: true });
});

// Enable, disable, or regenerate webhook secret for workflow
orbit.patch('/api/orbit/workflows/:id/webhook', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const { enable, regenerate } = body;

  const wf = await query(
    'SELECT id FROM orbit_workflows WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!wf.rows.length) return c.json({ error: 'Not found' }, 404);

  if (enable === false) {
    await query(
      `UPDATE orbit_workflows SET webhook_secret = NULL, updated_at = datetime('now') WHERE id = ?`,
      [id]
    );
    return c.json({ webhook_enabled: false });
  }

  if (regenerate || enable) {
    const newSecret = randomUUID().replace(/-/g, '') + randomUUID().replace(/-/g, '').slice(0, 16);
    await query(
      `UPDATE orbit_workflows SET webhook_secret = ?, updated_at = datetime('now') WHERE id = ?`,
      [newSecret, id]
    );
    const apiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
    return c.json({
      webhook_enabled: true,
      webhook_url: `${apiUrl}/api/orbit/workflows/${id}/webhook`,
      webhook_secret: newSecret,
      message: 'Save webhook_secret securely — you will need it to trigger this workflow.',
    });
  }

  return c.json({ error: 'Body: enable (true|false) or regenerate: true' }, 400);
});

// ---------- Workflow Runs ----------

orbit.get('/api/orbit/workflows/:id/runs', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');

  const wfCheck = await query(
    'SELECT id FROM orbit_workflows WHERE id = ? AND user_id = ?',
    [workflowId, user.id]
  );
  if (!wfCheck.rows.length) return c.json({ error: 'Not found' }, 404);

  const result = await query(
    'SELECT * FROM orbit_workflow_runs WHERE workflow_id = ? ORDER BY created_at DESC LIMIT 20',
    [workflowId]
  );
  return c.json({ runs: result.rows });
});

orbit.post('/api/orbit/workflows/:id/run', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const { input = '' } = body;

  const wfResult = await query(
    'SELECT * FROM orbit_workflows WHERE id = ? AND user_id = ?',
    [workflowId, user.id]
  );
  if (!wfResult.rows.length) return c.json({ error: 'Workflow not found' }, 404);
  const workflow = wfResult.rows[0];

  let rawSteps: any[];
  try {
    rawSteps = JSON.parse(workflow.steps || '[]');
  } catch {
    return c.json({ error: 'Workflow steps are invalid JSON' }, 400);
  }
  if (!Array.isArray(rawSteps) || !rawSteps.length) return c.json({ error: 'Workflow has no steps' }, 400);
  const steps = await resolveAgentSteps(user.id, rawSteps);
  const workflowsMap = await buildWorkflowsMap(user.id, steps);

  const llmStepTypes = new Set(['transform', 'agent', 'search', 'rag_chat']);
  const needsLLM = rawSteps.some((s: any) => llmStepTypes.has(s.type));
  const llmConfig = needsLLM ? await getDefaultLLMConfig(user.id) : null;
  if (needsLLM && !llmConfig) {
    return c.json({ error: 'No LLM configured. Please add an LLM provider in Settings.' }, 400);
  }

  const runId = randomUUID();
  const collectionName = orbitDefaultCollectionName(c, user.id);

  // Build source_collection_map: source_id -> collection_name for all indexed sources
  // This allows the AI service search step to route to the correct per-source collection
  const allSources = await query(
    `SELECT id, collection_name, org_id FROM orbit_data_sources WHERE user_id = ? AND status = 'indexed'`,
    [user.id]
  );
  const sourceCollectionMap: Record<string, string> = {};
  for (const src of allSources.rows as { id: string; collection_name: string; org_id?: string | null }[]) {
    const col = src.collection_name
      || (src.org_id ? orbitCollectionNameForOrg(src.org_id) : null)
      || collectionName;
    sourceCollectionMap[src.id] = col;
  }

  await query(
    `INSERT INTO orbit_workflow_runs (id, user_id, workflow_id, trigger_input, status, started_at)
     VALUES (?, ?, ?, ?, 'running', datetime('now'))`,
    [runId, user.id, workflowId, input]
  );

  const nodeApiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET || 'orbit-internal-dev';

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/workflow/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        steps,
        trigger_input: input,
        collection_name: collectionName,
        llm_provider: llmConfig?.provider ?? '',
        llm_api_key: llmConfig?.apiKey ?? '',
        llm_model: llmConfig?.model ?? '',
        user_id: user.id,
        node_api_url: nodeApiUrl,
        internal_secret: internalSecret,
        workflows: Object.keys(workflowsMap).length ? workflowsMap : undefined,
        source_collection_map: Object.keys(sourceCollectionMap).length ? sourceCollectionMap : undefined,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI service error ${aiRes.status}: ${errText}`);
    }

    const data = (await aiRes.json()) as {
      step_outputs: any[];
      final_output: string;
      usage?: { input_tokens?: number; output_tokens?: number; model?: string };
    };

    if (llmConfig && data.usage && (data.usage.input_tokens || data.usage.output_tokens)) {
      logLLMUsage({
        userId: user.id,
        orgId: null,
        callType: 'orbit_workflow_run',
        provider: llmConfig.provider,
        model: data.usage.model || llmConfig.model,
        inputTokens: data.usage.input_tokens ?? 0,
        outputTokens: data.usage.output_tokens ?? 0,
        metadata: { workflow_id: workflowId },
      }).catch(() => {});
    }

    await query(
      `UPDATE orbit_workflow_runs
       SET status = 'completed', step_outputs = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [JSON.stringify(data.step_outputs ?? []), runId]
    );

    query(
      `INSERT INTO orbit_audit_log (id, user_id, action, resource_type, resource_id, details)
       VALUES (?, ?, 'workflow_run', 'workflow', ?, ?)`,
      [randomUUID(), user.id, workflowId, JSON.stringify({ run_id: runId, workflow_name: workflow.name })]
    ).catch(() => {});

    return c.json({
      run_id: runId,
      step_outputs: data.step_outputs ?? [],
      final_output: data.final_output ?? '',
    });
  } catch (e: any) {
    await query(
      `UPDATE orbit_workflow_runs
       SET status = 'failed', error_message = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [e.message, runId]
    );
    return c.json({ error: e.message }, 500);
  }
});

// SSE streaming run — proxies /orbit/workflow/run/stream from Python AI service
orbit.post('/api/orbit/workflows/:id/run/stream', authMiddleware, async (c) => {
  const user = c.get('user');
  const workflowId = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const { input = '' } = body;

  const wfResult = await query(
    'SELECT * FROM orbit_workflows WHERE id = ? AND user_id = ?',
    [workflowId, user.id]
  );
  if (!wfResult.rows.length) return c.json({ error: 'Workflow not found' }, 404);
  const workflow = wfResult.rows[0];

  let rawSteps: any[];
  try { rawSteps = JSON.parse(workflow.steps || '[]'); } catch { return c.json({ error: 'Invalid steps' }, 400); }
  if (!rawSteps.length) return c.json({ error: 'Workflow has no steps' }, 400);

  const llmStepTypes = new Set(['transform', 'agent', 'search', 'rag_chat']);
  const needsLLM = rawSteps.some((s: any) => llmStepTypes.has(s.type));
  const llmConfig = needsLLM ? await getDefaultLLMConfig(user.id) : null;
  if (needsLLM && !llmConfig) return c.json({ error: 'No LLM configured. Please add an LLM provider in Settings.' }, 400);

  const steps = await resolveAgentSteps(user.id, rawSteps);
  const workflowsMap = await buildWorkflowsMap(user.id, steps);
  const collectionName = orbitDefaultCollectionName(c, user.id);
  const nodeApiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET || 'orbit-internal-dev';
  const allSources = await query(
    `SELECT id, collection_name, org_id FROM orbit_data_sources WHERE user_id = ? AND status = 'indexed'`,
    [user.id]
  );
  const sourceCollectionMap: Record<string, string> = {};
  for (const src of allSources.rows as { id: string; collection_name: string; org_id?: string | null }[]) {
    sourceCollectionMap[src.id] = src.collection_name || collectionName;
  }

  const runId = randomUUID();
  await query(
    `INSERT INTO orbit_workflow_runs (id, user_id, workflow_id, trigger_input, status, started_at)
     VALUES (?, ?, ?, ?, 'running', datetime('now'))`,
    [runId, user.id, workflowId, input]
  );

  // Open SSE stream to Python, proxy events to client
  const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/workflow/run/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      steps,
      trigger_input: input,
      collection_name: collectionName,
      llm_provider: llmConfig?.provider ?? '',
      llm_api_key: llmConfig?.apiKey ?? '',
      llm_model: llmConfig?.model ?? '',
      user_id: user.id,
      node_api_url: nodeApiUrl,
      internal_secret: internalSecret,
      workflows: Object.keys(workflowsMap).length ? workflowsMap : undefined,
      source_collection_map: Object.keys(sourceCollectionMap).length ? sourceCollectionMap : undefined,
    }),
  });

  if (!aiRes.ok || !aiRes.body) {
    await query(`UPDATE orbit_workflow_runs SET status = 'failed', completed_at = datetime('now') WHERE id = ?`, [runId]);
    return c.json({ error: `AI service error ${aiRes.status}` }, 500);
  }

  // Stream SSE through to the client
  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();

  // Inject run_id as first event
  writer.write(encoder.encode(`data: ${JSON.stringify({ __run_id: runId })}\n\n`));

  // Pipe Python SSE → client, intercept __done to update DB
  (async () => {
    const reader = aiRes.body!.getReader();
    const dec = new TextDecoder();
    let finalOutput = '';
    let stepOutputs: any[] = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = dec.decode(value);
        writer.write(encoder.encode(chunk));
        // Parse completed steps to update DB
        for (const line of chunk.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          try {
            const evt = JSON.parse(line.slice(6));
            if (evt.__done) { finalOutput = evt.final_output ?? ''; }
            if (evt.step !== undefined && !evt.__starting && !evt.__done && !evt.__error) stepOutputs.push(evt);
          } catch { /* ignore parse errors */ }
        }
      }
      await query(
        `UPDATE orbit_workflow_runs SET status = 'completed', step_outputs = ?, completed_at = datetime('now') WHERE id = ?`,
        [JSON.stringify(stepOutputs), runId]
      );
    } catch {
      await query(`UPDATE orbit_workflow_runs SET status = 'failed', completed_at = datetime('now') WHERE id = ?`, [runId]);
    } finally {
      writer.close();
    }
  })();

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
});

// ---------- Knowledge Base Articles ----------

orbit.get('/api/orbit/articles', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    'SELECT * FROM orbit_articles WHERE user_id = ? ORDER BY created_at DESC',
    [user.id]
  );
  return c.json({ articles: result.rows });
});

orbit.post('/api/orbit/articles', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { title, content = '', tags = [] } = body;
  if (!title?.trim()) return c.json({ error: 'title is required' }, 400);

  const articleId = randomUUID();
  await query(
    `INSERT INTO orbit_articles (id, user_id, title, content, tags, status)
     VALUES (?, ?, ?, ?, ?, 'draft')`,
    [articleId, user.id, title.trim(), content, JSON.stringify(tags)]
  );
  const result = await query('SELECT * FROM orbit_articles WHERE id = ?', [articleId]);
  return c.json({ article: result.rows[0] }, 201);
});

orbit.put('/api/orbit/articles/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json();
  const { title, content, tags, status } = body;

  const existing = await query(
    'SELECT id FROM orbit_articles WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);

  const tagsJson = tags !== undefined ? JSON.stringify(tags) : null;
  await query(
    `UPDATE orbit_articles
     SET title = COALESCE(?, title),
         content = COALESCE(?, content),
         tags = COALESCE(?, tags),
         status = COALESCE(?, status),
         vector_indexed = CASE WHEN ? IS NOT NULL THEN 0 ELSE vector_indexed END,
         updated_at = datetime('now')
     WHERE id = ?`,
    [title ?? null, content ?? null, tagsJson, status ?? null, content ?? null, id]
  );
  const result = await query('SELECT * FROM orbit_articles WHERE id = ?', [id]);
  return c.json({ article: result.rows[0] });
});

orbit.delete('/api/orbit/articles/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const existing = await query(
    'SELECT id FROM orbit_articles WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);
  await query('DELETE FROM orbit_articles WHERE id = ?', [id]);
  return c.json({ success: true });
});

// AI-generate article from a topic
orbit.post('/api/orbit/articles/generate', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json();
  const { topic, use_knowledge_base = true } = body;
  if (!topic?.trim()) return c.json({ error: 'topic is required' }, 400);

  const llmConfig = await getDefaultLLMConfig(user.id);
  if (!llmConfig) {
    return c.json({ error: 'No LLM configured. Please add an LLM provider in Settings.' }, 400);
  }

  const collectionName = orbitDefaultCollectionName(c, user.id);

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/article/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: topic.trim(),
        use_knowledge_base,
        collection_name: collectionName,
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI service error ${aiRes.status}: ${errText}`);
    }

    const data = (await aiRes.json()) as { title: string; content: string };
    return c.json({ title: data.title, content: data.content });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// Publish article → index into vector store so it's searchable
orbit.post('/api/orbit/articles/:id/publish', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const result = await query(
    'SELECT * FROM orbit_articles WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!result.rows.length) return c.json({ error: 'Not found' }, 404);
  const article = result.rows[0];

  if (!article.content?.trim()) {
    return c.json({ error: 'Article has no content to index' }, 400);
  }

  const collectionName = orbitDefaultCollectionName(c, user.id);

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/parse-and-index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        collection_name: collectionName,
        filename: `${article.title}.txt`,
        content_base64: Buffer.from(article.content, 'utf-8').toString('base64'),
        source_name: `KB: ${article.title}`,
        source_id: `article_${id}`,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`Indexing failed: ${errText}`);
    }

    await query(
      `UPDATE orbit_articles SET status = 'published', vector_indexed = 1, updated_at = datetime('now') WHERE id = ?`,
      [id]
    );

    const updated = await query('SELECT * FROM orbit_articles WHERE id = ?', [id]);
    return c.json({ article: updated.rows[0] });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// ---------- Ask (RAG Q&A) ----------

orbit.post('/api/orbit/ask', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const askQuery = body?.query ?? body?.q ?? '';
  const limit = Math.min(20, Math.max(1, Number(body?.limit) || 6));
  const history = Array.isArray(body?.history) ? body.history : [];

  if (!String(askQuery).trim()) return c.json({ error: 'query is required' }, 400);

  const llmConfig = await getDefaultLLMConfig(user.id);
  if (!llmConfig) {
    return c.json({ error: 'No LLM configured. Please add an LLM provider in Settings.' }, 400);
  }

  const collectionName = orbitDefaultCollectionName(c, user.id);
  const filterPayload = await getAllowedSourceFilter(user.id, {
    workspace_id: body?.workspace_id,
    source_ids: body?.source_ids,
  });
  if (filterPayload === null) {
    return c.json(
      {
        answer: 'Workspace not found or access denied.',
        sources: [],
        chunks: [],
        chunks_used: 0,
        suggestions: [],
      },
      403
    );
  }
  const hasExplicitFilter = body?.workspace_id || (Array.isArray(body?.source_ids) && body.source_ids.length > 0);
  if (hasExplicitFilter && filterPayload.source_ids?.length === 0) {
    return c.json({
      answer: 'No sources selected are accessible. Please select sources you own or add sources to this workspace.',
      sources: [],
      chunks: [],
      chunks_used: 0,
      suggestions: [],
    });
  }
  const filter = filterPayload.source_ids?.length ? filterPayload : undefined;

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/ask`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: String(askQuery).trim(),
        collection_name: collectionName,
        limit,
        history,
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
        filter_payload: filter,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI service error ${aiRes.status}: ${errText}`);
    }

    const data = (await aiRes.json()) as {
      answer: string;
      sources: string[];
      chunks: any[];
      chunks_used: number;
      suggestions: string[];
      usage?: { input_tokens?: number; output_tokens?: number; model?: string };
    };

    // Log token usage for Ask
    if (data.usage && (data.usage.input_tokens || data.usage.output_tokens)) {
      logLLMUsage({
        userId: user.id,
        orgId: null,
        callType: 'orbit_ask',
        provider: llmConfig.provider,
        model: data.usage.model || llmConfig.model,
        inputTokens: data.usage.input_tokens ?? 0,
        outputTokens: data.usage.output_tokens ?? 0,
      }).catch(() => {});
    }

    // Log to search analytics
    query(
      `INSERT INTO orbit_search_logs (id, user_id, query, result_count) VALUES (?, ?, ?, ?)`,
      [randomUUID(), user.id, askQuery.trim(), data.chunks_used || 0]
    ).catch(() => {});

    return c.json(data);
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

orbit.post('/api/orbit/ask/stream', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const askQuery = body?.query ?? body?.q ?? '';
  const limit = Math.min(20, Math.max(1, Number(body?.limit) || 6));
  const history = Array.isArray(body?.history) ? body.history : [];

  if (!String(askQuery).trim()) return c.json({ error: 'query is required' }, 400);

  const llmConfig = await getDefaultLLMConfig(user.id);
  if (!llmConfig) {
    return c.json({ error: 'No LLM configured. Please add an LLM provider in Settings.' }, 400);
  }

  const collectionName = orbitDefaultCollectionName(c, user.id);
  const filterPayload = await getAllowedSourceFilter(user.id, { workspace_id: body?.workspace_id, source_ids: body?.source_ids });
  if (filterPayload === null) {
    return c.json({ answer: 'Workspace not found or access denied.', sources: [], chunks: [], chunks_used: 0, suggestions: [] }, 403);
  }
  const hasExplicitFilter = body?.workspace_id || (Array.isArray(body?.source_ids) && body.source_ids.length > 0);
  if (hasExplicitFilter && filterPayload.source_ids?.length === 0) {
    return c.json({ answer: 'No sources accessible.', sources: [], chunks: [], chunks_used: 0, suggestions: [] });
  }
  const filter = filterPayload.source_ids?.length ? filterPayload : undefined;

  const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/ask/stream`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query: String(askQuery).trim(),
      collection_name: collectionName,
      limit,
      history,
      llm_provider: llmConfig.provider,
      llm_api_key: llmConfig.apiKey,
      llm_model: llmConfig.model,
      filter_payload: filter,
    }),
  });

  if (!aiRes.ok) {
    const errText = await aiRes.text();
    return c.json({ error: errText || 'AI service error' }, aiRes.status);
  }

  const userId = user.id;
  const provider = llmConfig.provider;
  const model = llmConfig.model;
  let sseBuffer = '';

  const stream = aiRes.body!.pipeThrough(
    new TransformStream({
      transform(chunk, controller) {
        const text = new TextDecoder().decode(chunk);
        sseBuffer += text;
        const events = sseBuffer.split('\n\n');
        sseBuffer = events.pop() ?? '';
        for (const ev of events) {
          const line = ev.split('\n').find((l) => l.startsWith('data: '));
          if (line) {
            try {
              const payload = JSON.parse(line.slice(6).trim());
              if (payload.type === 'done' && payload.usage) {
                const u = payload.usage;
                logLLMUsage({
                  userId,
                  orgId: null,
                  callType: 'orbit_ask',
                  provider,
                  model: u.model || model,
                  inputTokens: u.input_tokens ?? 0,
                  outputTokens: u.output_tokens ?? 0,
                }).catch(() => {});
              }
            } catch {
              /* ignore */
            }
          }
        }
        controller.enqueue(chunk);
      },
    })
  );

  return new Response(stream, {
    headers: {
      'Content-Type': aiRes.headers.get('content-type') || 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  });
});

// ---------- Analytics ----------

orbit.get('/api/orbit/analytics', authMiddleware, async (c) => {
  const user = c.get('user');

  // Source stats
  const srcStats = await query(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'indexed' THEN 1 ELSE 0 END) AS indexed,
       SUM(CASE WHEN status = 'indexing' THEN 1 ELSE 0 END) AS indexing,
       SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) AS error_count,
       SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending,
       COALESCE(SUM(document_count), 0) AS total_chunks
     FROM orbit_data_sources WHERE user_id = ?`,
    [user.id]
  );

  // Source type breakdown
  const typeBreakdown = await query(
    `SELECT source_type, COUNT(*) AS cnt, COALESCE(SUM(document_count), 0) AS chunks
     FROM orbit_data_sources WHERE user_id = ?
     GROUP BY source_type ORDER BY cnt DESC`,
    [user.id]
  );

  // Agents + workflows + articles counts
  const counts = await query(
    `SELECT
       (SELECT COUNT(*) FROM orbit_agents WHERE user_id = ?) AS agents,
       (SELECT COUNT(*) FROM orbit_workflows WHERE user_id = ?) AS workflows,
       (SELECT COUNT(*) FROM orbit_articles WHERE user_id = ?) AS articles,
       (SELECT COUNT(*) FROM orbit_articles WHERE user_id = ? AND status = 'published') AS published_articles`,
    [user.id, user.id, user.id, user.id]
  );

  // Search activity: last 30 days daily counts
  const dailySearches = await query(
    `SELECT DATE(created_at) AS date, COUNT(*) AS count
     FROM orbit_search_logs
     WHERE user_id = ? AND created_at >= datetime('now', '-30 days')
     GROUP BY DATE(created_at) ORDER BY date ASC`,
    [user.id]
  );

  // Top 10 queries in last 30 days
  const topQueries = await query(
    `SELECT query, COUNT(*) AS count,
            ROUND(AVG(result_count), 1) AS avg_results
     FROM orbit_search_logs
     WHERE user_id = ? AND created_at >= datetime('now', '-30 days')
     GROUP BY LOWER(TRIM(query))
     ORDER BY count DESC LIMIT 10`,
    [user.id]
  );

  // Zero-result queries (last 30 days) — queries that returned no results
  const zeroResultQueries = await query(
    `SELECT query, COUNT(*) AS count
     FROM orbit_search_logs
     WHERE user_id = ? AND created_at >= datetime('now', '-30 days') AND (result_count = 0 OR result_count IS NULL)
     GROUP BY LOWER(TRIM(query))
     ORDER BY count DESC LIMIT 10`,
    [user.id]
  );

  // Token/cost usage for Orbit (Ask + workflow runs) — last 30 days
  const tokenUsage = await query(
    `SELECT
       COALESCE(SUM(input_tokens), 0) AS input_tokens,
       COALESCE(SUM(output_tokens), 0) AS output_tokens,
       COALESCE(SUM(total_tokens), 0) AS total_tokens,
       COALESCE(SUM(cost_usd), 0) AS cost_usd,
       COUNT(*) AS call_count
     FROM llm_usage_logs
     WHERE user_id = ? AND call_type IN ('orbit_ask', 'orbit_workflow_run', 'orbit_agent_run', 'glean_ask', 'glean_workflow_run', 'glean_agent_run')
       AND created_at >= datetime('now', '-30 days')`,
    [user.id]
  );

  // Total searches 24h / 7d / 30d
  const searchCounts = await query(
    `SELECT
       SUM(CASE WHEN created_at >= datetime('now', '-1 day') THEN 1 ELSE 0 END) AS last_24h,
       SUM(CASE WHEN created_at >= datetime('now', '-7 days') THEN 1 ELSE 0 END) AS last_7d,
       COUNT(*) AS last_30d
     FROM orbit_search_logs
     WHERE user_id = ? AND created_at >= datetime('now', '-30 days')`,
    [user.id]
  );

  // Recent indexing jobs (last 10)
  const recentJobs = await query(
    `SELECT j.id, j.status, j.processed_chunks, j.total_chunks, j.error_message,
            j.started_at, j.completed_at, s.name AS source_name, s.source_type
     FROM orbit_indexing_jobs j
     LEFT JOIN orbit_data_sources s ON s.id = j.source_id
     WHERE j.user_id = ?
     ORDER BY j.created_at DESC LIMIT 10`,
    [user.id]
  );

  const src = srcStats.rows[0] ?? {};
  const sc = searchCounts.rows[0] ?? {};
  const ct = counts.rows[0] ?? {};

  return c.json({
    sources: {
      total: Number(src.total) || 0,
      indexed: Number(src.indexed) || 0,
      indexing: Number(src.indexing) || 0,
      error: Number(src.error_count) || 0,
      pending: Number(src.pending) || 0,
      total_chunks: Number(src.total_chunks) || 0,
      by_type: typeBreakdown.rows.map((r: any) => ({
        type: r.source_type,
        count: Number(r.cnt),
        chunks: Number(r.chunks),
      })),
    },
    platform: {
      agents: Number(ct.agents) || 0,
      workflows: Number(ct.workflows) || 0,
      articles: Number(ct.articles) || 0,
      published_articles: Number(ct.published_articles) || 0,
    },
    searches: {
      last_24h: Number(sc.last_24h) || 0,
      last_7d: Number(sc.last_7d) || 0,
      last_30d: Number(sc.last_30d) || 0,
      daily: dailySearches.rows.map((r: any) => ({ date: r.date, count: Number(r.count) })),
      top_queries: topQueries.rows.map((r: any) => ({
        query: r.query,
        count: Number(r.count),
        avg_results: Number(r.avg_results),
      })),
      zero_result_queries: zeroResultQueries.rows.map((r: any) => ({
        query: r.query,
        count: Number(r.count),
      })),
    },
    token_usage: (() => {
      const row = tokenUsage.rows[0] as any;
      return {
        input_tokens: Number(row?.input_tokens) || 0,
        output_tokens: Number(row?.output_tokens) || 0,
        total_tokens: Number(row?.total_tokens) || 0,
        cost_usd: Number(row?.cost_usd) || 0,
        call_count: Number(row?.call_count) || 0,
      };
    })(),
    recent_jobs: recentJobs.rows,
  });
});

orbit.get('/api/orbit/activity', authMiddleware, async (c) => {
  const user = c.get('user');
  const result = await query(
    `SELECT id, action, resource_type, resource_id, details, created_at
     FROM orbit_audit_log
     WHERE user_id = ?
     ORDER BY created_at DESC
     LIMIT 50`,
    [user.id]
  );
  const activities = result.rows.map((r: any) => ({
    id: r.id,
    action: r.action,
    resource_type: r.resource_type,
    resource_id: r.resource_id,
    details: r.details ? (() => { try { return JSON.parse(r.details); } catch { return {}; } })() : {},
    created_at: r.created_at,
  }));
  return c.json({ activities });
});

// ---------- Re-sync ----------

orbit.post('/api/orbit/data-sources/:id/sync', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const srcResult = await query(
    'SELECT * FROM orbit_data_sources WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!srcResult.rows.length) return c.json({ error: 'Not found' }, 404);
  const source = srcResult.rows[0];

  if (source.status === 'indexing') {
    return c.json({ error: 'Source is already being indexed' }, 409);
  }

  const jobId = randomUUID();

  await query(
    `UPDATE orbit_data_sources SET status = 'indexing', updated_at = datetime('now') WHERE id = ?`,
    [id]
  );
  await query(
    `INSERT INTO orbit_indexing_jobs (id, user_id, source_id, status, started_at)
     VALUES (?, ?, ?, 'processing', datetime('now'))`,
    [jobId, user.id, id]
  );

  const config = parseOrbitConfig(source.config);
  const resyncLlmCfg = await getDefaultLLMConfig(user.id).catch(() => null);
  const resyncLlmApiKey = resyncLlmCfg?.provider?.toLowerCase() === 'openai' && resyncLlmCfg?.apiKey ? resyncLlmCfg.apiKey : null;
  const payload = {
    sourceId: id,
    jobId,
    sourceType: source.source_type,
    config,
    collectionName: source.collection_name,
    sourceName: source.name,
    llmApiKey: resyncLlmApiKey,
  };
  const queued = await addOrbitIndexingJob(payload);
  if (!queued) {
    runOrbitIndexing(payload).catch((e) =>
      console.error('[orbit] re-sync error:', e.message)
    );
  }

  return c.json({ source: { id, status: 'indexing' }, job: { id: jobId } });
});

// ---------- Update Schedule ----------

orbit.patch('/api/orbit/data-sources/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json();
  const { sync_schedule, workspace_id: bodyWorkspaceId } = body;

  const srcResult = await query(
    'SELECT id FROM orbit_data_sources WHERE id = ? AND user_id = ?',
    [id, user.id]
  );
  if (!srcResult.rows.length) return c.json({ error: 'Not found' }, 404);

  let workspaceId: string | null = null;
  let setWorkspace = false;
  if (bodyWorkspaceId !== undefined) {
    setWorkspace = true;
    if (bodyWorkspaceId == null || String(bodyWorkspaceId).trim() === '') {
      workspaceId = null;
    } else {
      const member = await query(
        'SELECT 1 FROM orbit_workspace_members WHERE workspace_id = ? AND user_id = ?',
        [String(bodyWorkspaceId).trim(), user.id]
      );
      if (!member.rows.length) return c.json({ error: 'Workspace not found or access denied' }, 403);
      workspaceId = String(bodyWorkspaceId).trim();
    }
  }

  const updates: string[] = [];
  const values: any[] = [];
  if (sync_schedule !== undefined) {
    const validSchedules = ['none', 'daily', 'weekly'];
    if (!validSchedules.includes(sync_schedule)) {
      return c.json({ error: `sync_schedule must be one of: ${validSchedules.join(', ')}` }, 400);
    }
    const nextSyncAt = getNextSyncAt(sync_schedule);
    updates.push('sync_schedule = ?', 'next_sync_at = ?');
    values.push(sync_schedule, nextSyncAt);
  }
  if (setWorkspace) {
    updates.push('workspace_id = ?');
    values.push(workspaceId);
  }
  if (updates.length === 0) {
    const updated = await query('SELECT * FROM orbit_data_sources WHERE id = ?', [id]);
    const row = updated.rows[0] as any;
    return c.json({ source: row ? { ...row, config: parseOrbitConfig(row.config) } : null });
  }
  updates.push("updated_at = datetime('now')");
  values.push(id);

  await query(
    `UPDATE orbit_data_sources SET ${updates.join(', ')} WHERE id = ?`,
    values
  );

  const updated = await query('SELECT * FROM orbit_data_sources WHERE id = ?', [id]);
  const row = updated.rows[0] as any;
  return c.json({ source: row ? { ...row, config: parseOrbitConfig(row.config) } : null });
});

// ---------- Salesforce Connector ----------

orbit.get('/api/orbit/salesforce-orgs/:orgId/objects/:objectName/fields', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgIdParam = c.req.param('orgId');
  const objectName = c.req.param('objectName');

  if (orgIdParam.startsWith('conn:')) {
    const instanceId = orgIdParam.slice(5);
    try {
      const { executeConnectorAction } = await import('../services/connectors/index');
      const result = await executeConnectorAction(
        instanceId,
        'describe_object',
        { objectType: objectName },
        user.id
      );
      if (!result.success || !result.data) return c.json({ error: result.error || 'Failed to describe object' }, 500);
      const describe = result.data as { fields?: Array<{ name: string; label: string; type?: string }> };
      const fields = (describe.fields || []).map((f) => ({
        name: f.name,
        label: f.label || f.name,
        type: f.type || 'string',
      }));
      return c.json({ fields });
    } catch (e: any) {
      return c.json({ error: e.message || 'Failed to fetch fields' }, 500);
    }
  }

  const orgId = orgIdParam;
  const orgCheck = await query(
    'SELECT id FROM salesforce_orgs WHERE id = ? AND user_id = ?',
    [orgId, user.id]
  );
  if (!orgCheck.rows.length) return c.json({ error: 'Org not found' }, 404);

  // Prefer cached field_schema from org_synced_data (if object was synced)
  const synced = await query(
    'SELECT field_schema_json FROM org_synced_data WHERE org_id = ? AND object_api_name = ?',
    [orgId, objectName]
  );
  if (synced.rows.length && synced.rows[0].field_schema_json) {
    try {
      const schema = JSON.parse(synced.rows[0].field_schema_json);
      const labels = schema.labels || {};
      const types = schema.types || {};
      const names = new Set([...Object.keys(labels), ...Object.keys(types)]);
      const fields = [...names]
        .filter((n) => n && !n.includes('.'))
        .map((name) => ({
          name,
          label: labels[name] || name,
          type: types[name] || 'string',
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
      return c.json({ fields });
    } catch {
      /* fall through to describe */
    }
  }

  try {
    const client = await createSalesforceClient(orgId);
    const describe = await client.describeObject(objectName);
    const fields = (describe.fields || []).map((f: any) => ({
      name: f.name,
      label: f.label || f.name,
      type: f.type || 'string',
    }));
    return c.json({ fields });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to fetch object fields' }, 500);
  }
});

orbit.get('/api/orbit/salesforce-orgs', authMiddleware, async (c) => {
  const user = c.get('user');

  const orgsResult = await query(
    `SELECT id, org_id, org_name, instance_url
     FROM salesforce_orgs WHERE user_id = ? ORDER BY COALESCE(org_name, org_id)`,
    [user.id]
  );

  const orgs: Array<{
    id: string;
    org_name: string;
    instance_url?: string;
    objects: Array<{ object_api_name: string; object_label: string; record_count: number }>;
    source: 'shift' | 'connector';
  }> = [];

  for (const org of orgsResult.rows) {
    const orgName = org.org_name || org.org_id;
    const objectsResult = await query(
      `SELECT object_api_name, object_label, json_array_length(records_json) AS record_count
       FROM org_synced_data WHERE org_id = ? ORDER BY COALESCE(object_label, object_api_name)`,
      [org.id]
    );
    orgs.push({
      id: org.id,
      org_name: `${orgName} (Shift)`,
      instance_url: org.instance_url,
      objects: objectsResult.rows.map((o: any) => ({
        object_api_name: o.object_api_name,
        object_label: o.object_label || o.object_api_name,
        record_count: Number(o.record_count) || 0,
      })),
      source: 'shift',
    });
  }

  const { listConnectorInstances } = await import('../services/connectors/index');
  const sfInstances = await listConnectorInstances(user.id, user.org_id, 'salesforce');
  for (const inst of sfInstances) {
    if (!inst.isActive) continue;
    orgs.push({
      id: `conn:${inst.id}`,
      org_name: `${inst.name} (Connector)`,
      instance_url: undefined,
      objects: [],
      source: 'connector',
    });
  }

  return c.json({ orgs });
});

orbit.get('/api/orbit/connector-instances/:instanceId/salesforce-objects', authMiddleware, async (c) => {
  const user = c.get('user');
  const instanceId = c.req.param('instanceId');
  try {
    const { listSalesforceObjectsForConnector } = await import('../services/salesforce-connector-data');
    const objects = await listSalesforceObjectsForConnector(instanceId, user.id, user.org_id);
    return c.json({ objects });
  } catch (e: any) {
    return c.json({ error: e.message || 'Failed to fetch objects' }, 500);
  }
});

// Internal endpoint for workflow Salesforce steps (called by AI service)
orbit.post('/api/orbit/internal/execute-salesforce', async (c) => {
  const secret = c.req.header('X-Internal-Secret');
  const expected = process.env.ORBIT_INTERNAL_SECRET?.trim();
  // Allow if: no secret configured, secret matches, or request is from loopback (local AI service)
  const remoteIp = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  const isLoopback = !remoteIp || remoteIp === '127.0.0.1' || remoteIp === '::1';
  if (expected && secret !== expected && !isLoopback) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const { user_id, org_id, action, object: objectName, record_id, soql, data } = body;
  if (!user_id || !org_id || !action || !objectName) {
    return c.json({ error: 'user_id, org_id, action, object required' }, 400);
  }

  // Resolve the Salesforce client — supports three modes:
  //  1. org_id = "conn:<instanceId>"  → connector-based (gruveon_connector_instances)
  //  2. org_id = regular UUID         → salesforce_orgs (Shift orgs)
  //     2a. If that org is needs_reauth → auto-fallback to active connector for same user
  let resolvedClient: Awaited<ReturnType<typeof createSalesforceClient>>;

  try {
    if (org_id.startsWith('conn:')) {
      const instanceId = org_id.slice(5);
      resolvedClient = await createSalesforceClientFromConnector(instanceId);
    } else {
      // Validate ownership
      const orgCheck = await query(
        'SELECT id, connection_status FROM salesforce_orgs WHERE id = ? AND user_id = ?',
        [org_id, user_id]
      );
      if (!orgCheck.rows.length) {
        return c.json({ error: 'Org not found or access denied' }, 404);
      }

      const orgStatus = orgCheck.rows[0].connection_status as string;
      if (orgStatus === 'needs_reauth') {
        // Auto-fallback: find an active connector instance for this user
        const db = getDb();
        const fallback = db.prepare(
          `SELECT id, name FROM gruveon_connector_instances
           WHERE connector_id = 'salesforce' AND user_id = ?
           ORDER BY is_active DESC, last_used_at DESC, updated_at DESC LIMIT 1`
        ).get(user_id) as { id: string; name: string } | undefined;

        if (fallback) {
          console.log(`[execute-salesforce] Org ${org_id} needs_reauth → auto-fallback to connector "${fallback.name}"`);
          resolvedClient = await createSalesforceClientFromConnector(fallback.id);
        } else {
          return c.json({
            error: `Salesforce org needs re-authentication. Go to Connectors → Salesforce → Reconnect.`,
          }, 503);
        }
      } else {
        resolvedClient = await createSalesforceClient(org_id);
      }
    }
  } catch (initErr: any) {
    return c.json({ error: initErr.message || 'Failed to connect to Salesforce' }, 500);
  }

  try {
    const client = resolvedClient;
    let result: string;
    if (action === 'query') {
      const q = (soql || 'SELECT Id FROM ' + objectName + ' LIMIT 10').trim();
      const records = await client.querySoql(q, 100);
      result = JSON.stringify({ records, totalSize: records.length });
    } else if (action === 'get') {
      if (!record_id) return c.json({ error: 'record_id required for get' }, 400);
      const q = `SELECT Id FROM ${objectName} WHERE Id = '${record_id.replace(/'/g, "\\'")}' LIMIT 1`;
      const records = await client.querySoql(q, 1);
      result = JSON.stringify(records[0] ?? null);
    } else if (action === 'create') {
      const d = typeof data === 'string' ? JSON.parse(data || '{}') : data || {};
      const created = await client.createRecord(objectName, d);
      result = JSON.stringify({ id: created.id, success: true });
    } else if (action === 'update') {
      if (!record_id) return c.json({ error: 'record_id required for update' }, 400);
      const d = typeof data === 'string' ? JSON.parse(data || '{}') : data || {};
      await client.updateRecord(objectName, record_id, d);
      result = JSON.stringify({ success: true });
    } else if (action === 'delete') {
      if (!record_id) return c.json({ error: 'record_id required for delete' }, 400);
      await client.deleteRecord(objectName, record_id);
      result = JSON.stringify({ success: true });
    } else {
      return c.json({ error: 'Invalid action' }, 400);
    }
    return c.json({ output: result });
  } catch (e: any) {
    return c.json({ error: e.message || 'Salesforce operation failed' }, 500);
  }
});

// Internal endpoint for connector actions (called by AI service for Jira/GitHub agent tools)
orbit.post('/api/orbit/internal/execute-connector', async (c) => {
  const secret = c.req.header('X-Internal-Secret');
  const expected = process.env.ORBIT_INTERNAL_SECRET?.trim();
  const remoteIp = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  const isLoopback = !remoteIp || remoteIp === '127.0.0.1' || remoteIp === '::1';
  if (expected && secret !== expected && !isLoopback) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const { user_id: userId, instance_id: instanceId, action_id: actionId, inputs } = body;
  if (!userId || !instanceId || !actionId) {
    return c.json({ error: 'user_id, instance_id, action_id required' }, 400);
  }
  try {
    const { executeConnectorAction } = await import('../services/connectors');
    const result = await executeConnectorAction(
      instanceId,
      actionId,
      typeof inputs === 'object' ? inputs : {},
      userId
    );
    if (!result.success) {
      return c.json({ error: result.error || 'Connector action failed' }, 500);
    }
    return c.json({ output: JSON.stringify(result.data ?? result) });
  } catch (e: any) {
    return c.json({ error: e.message || 'Connector execution failed' }, 500);
  }
});

// Internal endpoint for workflow Code steps (called by AI service)
orbit.post('/api/orbit/internal/execute-code', async (c) => {
  const secret = c.req.header('X-Internal-Secret');
  const expected = process.env.ORBIT_INTERNAL_SECRET?.trim();
  const remoteIp = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  const isLoopback = !remoteIp || remoteIp === '127.0.0.1' || remoteIp === '::1';
  if (expected && secret !== expected && !isLoopback) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const { code, input: rawInput, steps: prevSteps, timeout } = body;
  if (!code || typeof code !== 'string') {
    return c.json({ error: 'code required' }, 400);
  }
  try {
    const { executeCode } = await import('../services/code-sandbox');
    let input: unknown = rawInput;
    try {
      if (typeof rawInput === 'string' && rawInput.trim()) {
        input = JSON.parse(rawInput);
      }
    } catch {
      /* keep as string */
    }
    const context = {
      input,
      $input: input,   // alias so code can use either $input or input
      previousSteps: prevSteps || [],
      steps: (prevSteps || []).map((s: { output?: unknown }) => s?.output),
    };
    const timeoutMs = Math.min(60000, Math.max(1000, parseInt(String(timeout || 30), 10) * 1000));
    const result = await executeCode(code, context, { timeout: timeoutMs, allowAsync: true });
    if (!result.success) {
      return c.json({ error: result.error || 'Code execution failed' }, 500);
    }
    const output =
      result.output === undefined || result.output === null
        ? ''
        : typeof result.output === 'string'
          ? result.output
          : JSON.stringify(result.output);
    return c.json({ output });
  } catch (e: any) {
    return c.json({ error: e.message || 'Code execution failed' }, 500);
  }
});

// Internal endpoint for workflow Send Email steps (called by AI service)
orbit.post('/api/orbit/internal/execute-email', async (c) => {
  const secret = c.req.header('X-Internal-Secret');
  const expected = process.env.ORBIT_INTERNAL_SECRET?.trim();
  const remoteIp = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  const isLoopback = !remoteIp || remoteIp === '127.0.0.1' || remoteIp === '::1';
  if (expected && secret !== expected && !isLoopback) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const { to, subject, body: bodyText } = body;
  if (!to || typeof to !== 'string') {
    return c.json({ error: 'to required' }, 400);
  }
  try {
    const { sendNotificationEmail } = await import('../services/otp');
    const html = (bodyText || '').replace(/\n/g, '<br>');
    const result = await sendNotificationEmail(to, subject || '(no subject)', html || '(no body)');
    return c.json({ output: result.sent ? 'Email sent' : 'Email not sent (check SMTP config)' });
  } catch (e: any) {
    return c.json({ error: e.message || 'Email send failed' }, 500);
  }
});

// Internal endpoint for workflow Send Slack steps (called by AI service)
orbit.post('/api/orbit/internal/execute-slack', async (c) => {
  const secret = c.req.header('X-Internal-Secret');
  const expected = process.env.ORBIT_INTERNAL_SECRET?.trim();
  const remoteIp = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  const isLoopback = !remoteIp || remoteIp === '127.0.0.1' || remoteIp === '::1';
  if (expected && secret !== expected && !isLoopback) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const { user_id, channel, message } = body;
  if (!user_id || !channel || !message) {
    return c.json({ error: 'user_id, channel, message required' }, 400);
  }
  try {
    const { listConnectorInstances, executeConnectorAction } = await import('../services/connectors/index');
    const instances = await listConnectorInstances(user_id, undefined, 'slack');
    const slackInstance = instances.find((i) => i.isActive);
    if (!slackInstance) {
      return c.json({ error: 'No active Slack connector found for user. Connect Slack in Connectors first.' }, 400);
    }
    const result = await executeConnectorAction(slackInstance.id, 'send_message', { channel, text: message }, user_id);
    if (!result.success) {
      return c.json({ error: result.error || 'Slack send failed' }, 500);
    }
    return c.json({ output: JSON.stringify(result.data || { ok: true }) });
  } catch (e: any) {
    return c.json({ error: e.message || 'Slack send failed' }, 500);
  }
});

// Internal endpoint for workflow Search steps (called by AI service http step)
// Performs multi-collection search using the per-source collection routing.
orbit.post('/api/orbit/internal/execute-search', async (c) => {
  const secret = c.req.header('X-Internal-Secret');
  const expected = process.env.ORBIT_INTERNAL_SECRET?.trim();
  const remoteIp = c.req.header('x-forwarded-for') || c.req.header('x-real-ip') || '';
  const isLoopback = !remoteIp || remoteIp === '127.0.0.1' || remoteIp === '::1';
  if (expected && secret !== expected && !isLoopback) {
    return c.json({ error: 'Unauthorized' }, 401);
  }
  const body = await c.req.json().catch(() => ({}));
  const { user_id, query: searchQuery, limit: rawLimit, source_ids: rawSourceIds } = body;
  if (!user_id || !searchQuery?.trim()) {
    return c.json({ output: '(no results — query or user_id missing)' });
  }
  const limit = Math.min(20, Math.max(1, Number(rawLimit) || 5));
  const requestedSourceIds: string[] = Array.isArray(rawSourceIds) ? rawSourceIds : [];

  try {
    // Fetch all user's indexed sources (or specific ones if source_ids provided)
    let sourcesToSearch: { id: string; collection_name: string; org_id?: string | null }[] = [];
    if (requestedSourceIds.length) {
      const placeholders = requestedSourceIds.map(() => '?').join(',');
      const rows = await query(
        `SELECT id, collection_name, org_id FROM orbit_data_sources WHERE id IN (${placeholders}) AND user_id = ? AND status = 'indexed'`,
        [...requestedSourceIds, user_id]
      );
      sourcesToSearch = rows.rows as any[];
    } else {
      const rows = await query(
        `SELECT id, collection_name, org_id FROM orbit_data_sources WHERE user_id = ? AND status = 'indexed'`,
        [user_id]
      );
      sourcesToSearch = rows.rows as any[];
    }
    if (!sourcesToSearch.length) return c.json({ output: '(no indexed sources found)' });

    // Group by collection
    const collectionMap = new Map<string, string[]>();
    for (const src of sourcesToSearch) {
      const col = src.collection_name
        || (src.org_id ? orbitCollectionNameForOrg(src.org_id) : null)
        || `orbit_${String(user_id).replace(/-/g, '')}`;
      if (!collectionMap.has(col)) collectionMap.set(col, []);
      collectionMap.get(col)!.push(src.id);
    }

    // Search each collection in parallel
    const internalSearchLlmCfg = await getDefaultLLMConfig(user_id).catch(() => null);
    const internalSearchLlmApiKey = internalSearchLlmCfg?.provider?.toLowerCase() === 'openai' && internalSearchLlmCfg?.apiKey ? internalSearchLlmCfg.apiKey : null;
    const perLimit = Math.max(limit, Math.ceil(limit * 2 / collectionMap.size));
    const searchPromises = Array.from(collectionMap.entries()).map(([col, srcIds]) =>
      fetch(`${AI_SERVICE_URL}/orbit/search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collection_name: col, query: searchQuery.trim(), limit: perLimit, filter_payload: { source_ids: srcIds }, ...(internalSearchLlmApiKey ? { llm_api_key: internalSearchLlmApiKey } : {}) }),
      })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((d: any) => (d.results as any[]) || [])
        .catch(() => [] as any[])
    );
    const allResults = ([] as any[])
      .concat(...(await Promise.all(searchPromises)))
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, limit);

    const snippets = allResults
      .filter((r) => r.content)
      .map((r) => `[${r.source_name || 'Source'}] ${(r.content || '').slice(0, 500)}`);

    return c.json({ output: snippets.length ? snippets.join('\n\n') : '(no results)' });
  } catch (e: any) {
    return c.json({ output: `(search error: ${e.message})` });
  }
});

export default orbit;

// ---------- Scheduled sync helpers ----------
// (indexSource moved to services/orbit-indexer.ts)

/**
 * Returns SQLite datetime for next workflow run. schedule_time format: "HH:mm".
 */
export function getNextWorkflowRunAt(scheduleType: string, scheduleTime: string): string | null {
  if (!scheduleType || scheduleType === 'none') return null;
  const now = new Date();
  const [h, m] = (scheduleTime || '09:00').split(':').map(Number);

  if (scheduleType === 'hourly') {
    now.setMinutes(now.getMinutes() + 60, 0, 0);
  } else if (scheduleType === 'daily') {
    now.setDate(now.getDate() + 1);
    now.setHours(h, m || 0, 0, 0);
  } else if (scheduleType === 'weekly') {
    now.setDate(now.getDate() + 7);
    now.setHours(h, m || 0, 0, 0);
  } else {
    return null;
  }

  return now.toISOString().replace('T', ' ').split('.')[0];
}

/**
 * Starts a background interval that checks for data sources due for scheduled re-indexing
 * every 15 minutes. Call once at app startup.
 */
export function startOrbitScheduler() {
  const INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

  const runScheduler = async () => {
    try {
      const due = await query(
        `SELECT * FROM orbit_data_sources
         WHERE sync_schedule != 'none'
           AND next_sync_at IS NOT NULL
           AND next_sync_at <= datetime('now')
           AND status != 'indexing'`
      );

      for (const source of due.rows) {
        const jobId = randomUUID();
        const config = parseOrbitConfig(source.config);

        await query(
          `UPDATE orbit_data_sources SET status = 'indexing', updated_at = datetime('now') WHERE id = ?`,
          [source.id]
        );
        await query(
          `INSERT INTO orbit_indexing_jobs (id, user_id, source_id, status, started_at)
           VALUES (?, ?, ?, 'processing', datetime('now'))`,
          [jobId, source.user_id, source.id]
        );

        const schedLlmCfg = await getDefaultLLMConfig(source.user_id).catch(() => null);
        const schedLlmApiKey = schedLlmCfg?.provider?.toLowerCase() === 'openai' && schedLlmCfg?.apiKey ? schedLlmCfg.apiKey : null;
        const payload = {
          sourceId: source.id,
          jobId,
          sourceType: source.source_type,
          config,
          collectionName: source.collection_name,
          sourceName: source.name,
          llmApiKey: schedLlmApiKey,
        };
        const queued = await addOrbitIndexingJob(payload);
        if (!queued) {
          runOrbitIndexing(payload).catch((e) =>
            console.error('[orbit-scheduler] indexSource error:', e.message)
          );
        }

        console.log(`[orbit-scheduler] Triggered scheduled sync for source "${source.name}" (${source.id})`);
      }
    } catch (e: any) {
      console.error('[orbit-scheduler] Scheduler tick error:', e.message);
    }
  };

  // Run immediately on start (catches any missed syncs), then on interval
  runScheduler();
  const timer = setInterval(runScheduler, INTERVAL_MS);
  console.log('[orbit-scheduler] Scheduled sync started (every 15 minutes)');
  return timer;
}

/**
 * Runs a workflow (used by /run, webhook, and schedule). Returns { runId, success, error? }.
 */
async function runWorkflowInternal(
  workflow: any,
  userId: string,
  input: string
): Promise<{ runId: string; success: boolean; error?: string }> {
  const rawSteps = JSON.parse(workflow.steps || '[]');
  if (!rawSteps.length) return { runId: '', success: false, error: 'Workflow has no steps' };
  const steps = await resolveAgentSteps(userId, rawSteps);
  const workflowsMap = await buildWorkflowsMap(userId, steps);

  const llmConfig = await getDefaultLLMConfig(userId);
  if (!llmConfig) {
    return { runId: '', success: false, error: 'No LLM configured' };
  }

  const runId = randomUUID();
  const collectionName = `orbit_${userId.replace(/-/g, '')}`;

  await query(
    `INSERT INTO orbit_workflow_runs (id, user_id, workflow_id, trigger_input, status, started_at)
     VALUES (?, ?, ?, ?, 'running', datetime('now'))`,
    [runId, userId, workflow.id, input]
  );

  const nodeApiUrl = (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001').replace(/\/$/, '');
  const internalSecret = process.env.ORBIT_INTERNAL_SECRET || 'orbit-internal-dev';

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/orbit/workflow/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        steps,
        trigger_input: input,
        collection_name: collectionName,
        llm_provider: llmConfig.provider,
        llm_api_key: llmConfig.apiKey,
        llm_model: llmConfig.model,
        user_id: userId,
        node_api_url: nodeApiUrl,
        internal_secret: internalSecret,
        workflows: Object.keys(workflowsMap).length ? workflowsMap : undefined,
      }),
    });

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      throw new Error(`AI service error ${aiRes.status}: ${errText}`);
    }

    const data = (await aiRes.json()) as {
      step_outputs: any[];
      final_output: string;
      usage?: { input_tokens?: number; output_tokens?: number; model?: string };
    };

    if (data.usage && (data.usage.input_tokens || data.usage.output_tokens)) {
      logLLMUsage({
        userId,
        orgId: null,
        callType: 'orbit_workflow_run',
        provider: llmConfig.provider,
        model: data.usage.model || llmConfig.model,
        inputTokens: data.usage.input_tokens ?? 0,
        outputTokens: data.usage.output_tokens ?? 0,
        metadata: { workflow_id: workflow.id },
      }).catch(() => {});
    }

    await query(
      `UPDATE orbit_workflow_runs
       SET status = 'completed', step_outputs = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [JSON.stringify(data.step_outputs ?? []), runId]
    );
    emit({
      type: EventTypes.ORBIT_WORKFLOW_COMPLETED,
      source_app: 'orbit',
      org_id: (workflow as { org_id?: string }).org_id ?? '',
      user_id: userId,
      payload: { workflow_id: workflow.id, run_id: runId, status: 'completed', output: data.final_output },
    }).catch(() => {});
    query(
      `INSERT INTO orbit_audit_log (id, user_id, action, resource_type, resource_id, details)
       VALUES (?, ?, 'workflow_run', 'workflow', ?, ?)`,
      [randomUUID(), userId, workflow.id, JSON.stringify({ run_id: runId, workflow_name: workflow.name })]
    ).catch(() => {});
    return { runId, success: true };
  } catch (e: any) {
    await query(
      `UPDATE orbit_workflow_runs
       SET status = 'failed', error_message = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [e.message, runId]
    );
    emit({
      type: EventTypes.ORBIT_WORKFLOW_COMPLETED,
      source_app: 'orbit',
      org_id: (workflow as { org_id?: string }).org_id ?? '',
      user_id: userId,
      payload: { workflow_id: workflow.id, run_id: runId, status: 'failed', error: e.message },
    }).catch(() => {});

    const errWfId = workflow.error_workflow_id;
    if (errWfId && errWfId !== workflow.id) {
      const errWfResult = await query('SELECT * FROM orbit_workflows WHERE id = ? AND user_id = ?', [errWfId, userId]);
      const errWorkflow = errWfResult.rows[0];
      if (errWorkflow) {
        const errorInput = JSON.stringify({
          type: 'workflow_error',
          failed_workflow_id: workflow.id,
          failed_run_id: runId,
          error: e.message,
          original_input: input,
        });
        const errResult = await runWorkflowInternal(errWorkflow, userId, errorInput);
        if (errResult.success) {
          return { runId, success: false, error: e.message };
        }
      }
    }
    return { runId, success: false, error: e.message };
  }
}

/**
 * Run a workflow by id (used by scheduler and webhook). Exported for Phase 1.4 scheduler.
 */
export async function runWorkflowById(
  workflowId: string,
  userId: string,
  input: string
): Promise<{ runId: string; success: boolean; error?: string }> {
  const wfResult = await query('SELECT * FROM orbit_workflows WHERE id = ? AND user_id = ?', [workflowId, userId]);
  const workflow = wfResult.rows[0];
  if (!workflow) return { runId: '', success: false, error: 'Workflow not found' };
  return runWorkflowInternal(workflow, userId, input);
}

/**
 * Starts a background interval that checks for workflows due for scheduled runs
 * every 5 minutes. Call once at app startup.
 */
export function startOrbitWorkflowScheduler() {
  const INTERVAL_MS = 5 * 60 * 1000; // 5 minutes

  const runScheduler = async () => {
    try {
      const due = await query(
        `SELECT * FROM orbit_workflows
         WHERE schedule_type != 'none' AND schedule_type IS NOT NULL
           AND next_run_at IS NOT NULL
           AND next_run_at <= datetime('now')
           AND status = 'active'`
      );

      for (const wf of due.rows) {
        const result = await runWorkflowInternal(wf, wf.user_id, '');
        const nextRun = getNextWorkflowRunAt(wf.schedule_type, wf.schedule_time || '09:00');
        await query(
          `UPDATE orbit_workflows SET next_run_at = ?, updated_at = datetime('now') WHERE id = ?`,
          [nextRun, wf.id]
        );
        console.log(
          `[workflow-scheduler] Ran "${wf.name}" (${wf.id}) — next: ${nextRun || 'none'}`
        );
        if (result.error) {
          console.error(`[workflow-scheduler] Error: ${result.error}`);
        }
      }
    } catch (e: any) {
      console.error('[workflow-scheduler] Scheduler tick error:', e.message);
    }
  };

  runScheduler();
  const timer = setInterval(runScheduler, INTERVAL_MS);
  console.log('[workflow-scheduler] Started (every 5 minutes)');
  return timer;
}
