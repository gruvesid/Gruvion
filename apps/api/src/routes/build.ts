/**
 * Phase 5.3 — Gruveon Build.
 * No-code app builder — Canvas, Data Sources, Logic, Deploy.
 */
import { Hono } from 'hono';
import { randomUUID, createHash } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';

const build = new Hono();

interface BuildApp {
  id: string;
  user_id: string;
  org_id: string | null;
  name: string;
  description: string | null;
  icon: string;
  status: 'draft' | 'published';
  canvas: string;
  data_sources: string;
  logic: string;
  settings: string;
  published_at: string | null;
  published_url: string | null;
  embed_key: string | null;
  created_at: string;
  updated_at: string;
}

interface CanvasComponent {
  id: string;
  type: 'text' | 'button' | 'input' | 'table' | 'chart' | 'container' | 'form' | 'image' | 'divider';
  x: number;
  y: number;
  width: number;
  height: number;
  props: Record<string, unknown>;
  children?: string[];
}

interface DataSourceBinding {
  id: string;
  type: 'connector' | 'workflow' | 'api';
  connectorId?: string;
  workflowId?: string;
  apiUrl?: string;
  query?: string;
  refreshInterval?: number;
}

interface LogicBlock {
  id: string;
  trigger: 'onClick' | 'onLoad' | 'onSubmit' | 'onChange' | 'scheduled';
  targetComponent?: string;
  actions: {
    type: 'runWorkflow' | 'setVariable' | 'navigate' | 'showNotification' | 'apiCall';
    config: Record<string, unknown>;
  }[];
}

function parseJson<T>(str: string | null | undefined, fallback: T): T {
  if (!str) return fallback;
  try {
    return JSON.parse(str) as T;
  } catch {
    return fallback;
  }
}

function formatApp(row: BuildApp) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    status: row.status,
    canvas: parseJson<CanvasComponent[]>(row.canvas, []),
    dataSources: parseJson<DataSourceBinding[]>(row.data_sources, []),
    logic: parseJson<LogicBlock[]>(row.logic, []),
    settings: parseJson<Record<string, unknown>>(row.settings, {}),
    publishedAt: row.published_at,
    publishedUrl: row.published_url,
    embedKey: row.embed_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** GET /v1/build/apps — List user's apps. */
build.get('/build/apps', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id') || null;

  let sql = 'SELECT * FROM build_apps WHERE user_id = ?';
  const params: unknown[] = [user.id];
  if (orgId) {
    sql += ' AND (org_id = ? OR org_id IS NULL)';
    params.push(orgId);
  }
  sql += ' ORDER BY updated_at DESC';

  const result = await query(sql, params);
  const apps = (result.rows as BuildApp[]).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    status: row.status,
    publishedUrl: row.published_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
  return c.json({ apps });
});

/** GET /v1/build/apps/:id — Get single app with full details. */
build.get('/build/apps/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const result = await query('SELECT * FROM build_apps WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!result.rows.length) return c.json({ error: 'App not found' }, 404);

  return c.json({ app: formatApp(result.rows[0] as BuildApp) });
});

/** POST /v1/build/apps — Create new app. */
build.post('/build/apps', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { name, description, icon, orgId } = body;

  if (!name?.trim()) return c.json({ error: 'name is required' }, 400);

  const id = randomUUID();
  await query(
    `INSERT INTO build_apps (id, user_id, org_id, name, description, icon)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, user.id, orgId || null, name.trim(), description?.trim() || null, icon || 'layout']
  );

  const result = await query('SELECT * FROM build_apps WHERE id = ?', [id]);
  return c.json({ app: formatApp(result.rows[0] as BuildApp) }, 201);
});

/** PUT /v1/build/apps/:id — Update app. */
build.put('/build/apps/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));

  const existing = await query('SELECT id FROM build_apps WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!existing.rows.length) return c.json({ error: 'App not found' }, 404);

  const updates: string[] = [];
  const params: unknown[] = [];

  if (body.name !== undefined) {
    updates.push('name = ?');
    params.push(body.name.trim());
  }
  if (body.description !== undefined) {
    updates.push('description = ?');
    params.push(body.description?.trim() || null);
  }
  if (body.icon !== undefined) {
    updates.push('icon = ?');
    params.push(body.icon);
  }
  if (body.canvas !== undefined) {
    updates.push('canvas = ?');
    params.push(JSON.stringify(body.canvas));
  }
  if (body.dataSources !== undefined) {
    updates.push('data_sources = ?');
    params.push(JSON.stringify(body.dataSources));
  }
  if (body.logic !== undefined) {
    updates.push('logic = ?');
    params.push(JSON.stringify(body.logic));
  }
  if (body.settings !== undefined) {
    updates.push('settings = ?');
    params.push(JSON.stringify(body.settings));
  }

  if (updates.length === 0) return c.json({ error: 'No fields to update' }, 400);

  updates.push("updated_at = datetime('now')");
  params.push(id);

  await query(`UPDATE build_apps SET ${updates.join(', ')} WHERE id = ?`, params);

  const result = await query('SELECT * FROM build_apps WHERE id = ?', [id]);
  return c.json({ app: formatApp(result.rows[0] as BuildApp) });
});

/** DELETE /v1/build/apps/:id — Delete app. */
build.delete('/build/apps/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const existing = await query('SELECT id FROM build_apps WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!existing.rows.length) return c.json({ error: 'App not found' }, 404);

  await query('DELETE FROM build_app_versions WHERE app_id = ?', [id]);
  await query('DELETE FROM build_apps WHERE id = ?', [id]);

  return c.json({ success: true });
});

/** POST /v1/build/apps/:id/publish — Publish app (generate URL and embed key). */
build.post('/build/apps/:id/publish', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const existing = await query('SELECT * FROM build_apps WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!existing.rows.length) return c.json({ error: 'App not found' }, 404);

  const app = existing.rows[0] as BuildApp;

  const embedKey = app.embed_key || `build_${randomUUID().replace(/-/g, '')}`;
  const publishedUrl = `/build/preview/${embedKey}`;

  const versionResult = await query(
    'SELECT MAX(version) as max_version FROM build_app_versions WHERE app_id = ?',
    [id]
  );
  const nextVersion = ((versionResult.rows[0] as { max_version: number | null })?.max_version || 0) + 1;

  await query(
    `INSERT INTO build_app_versions (id, app_id, version, canvas, data_sources, logic, settings)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [randomUUID(), id, nextVersion, app.canvas, app.data_sources, app.logic, app.settings]
  );

  await query(
    `UPDATE build_apps SET status = 'published', published_at = datetime('now'), published_url = ?, embed_key = ?, updated_at = datetime('now') WHERE id = ?`,
    [publishedUrl, embedKey, id]
  );

  const result = await query('SELECT * FROM build_apps WHERE id = ?', [id]);
  return c.json({
    app: formatApp(result.rows[0] as BuildApp),
    version: nextVersion,
  });
});

/** POST /v1/build/apps/:id/unpublish — Unpublish app. */
build.post('/build/apps/:id/unpublish', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const existing = await query('SELECT id FROM build_apps WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!existing.rows.length) return c.json({ error: 'App not found' }, 404);

  await query(
    `UPDATE build_apps SET status = 'draft', published_at = NULL, updated_at = datetime('now') WHERE id = ?`,
    [id]
  );

  const result = await query('SELECT * FROM build_apps WHERE id = ?', [id]);
  return c.json({ app: formatApp(result.rows[0] as BuildApp) });
});

/** GET /v1/build/apps/:id/versions — List app versions. */
build.get('/build/apps/:id/versions', authMiddleware, async (c) => {
  const user = c.get('user');
  const id = c.req.param('id');

  const existing = await query('SELECT id FROM build_apps WHERE id = ? AND user_id = ?', [id, user.id]);
  if (!existing.rows.length) return c.json({ error: 'App not found' }, 404);

  const result = await query(
    'SELECT id, version, created_at FROM build_app_versions WHERE app_id = ? ORDER BY version DESC',
    [id]
  );
  return c.json({
    versions: result.rows.map((v: any) => ({
      id: v.id,
      version: v.version,
      createdAt: v.created_at,
    })),
  });
});

/** GET /v1/build/preview/:embedKey — Public preview (no auth for iframe embed). */
build.get('/build/preview/:embedKey', async (c) => {
  const embedKey = c.req.param('embedKey');

  const result = await query(
    "SELECT * FROM build_apps WHERE embed_key = ? AND status = 'published'",
    [embedKey]
  );
  if (!result.rows.length) return c.json({ error: 'App not found or not published' }, 404);

  const app = result.rows[0] as BuildApp;
  return c.json({
    app: {
      id: app.id,
      name: app.name,
      canvas: parseJson<CanvasComponent[]>(app.canvas, []),
      dataSources: parseJson<DataSourceBinding[]>(app.data_sources, []),
      logic: parseJson<LogicBlock[]>(app.logic, []),
      settings: parseJson<Record<string, unknown>>(app.settings, {}),
    },
  });
});

/** GET /v1/build/components — List available component types. */
build.get('/build/components', authMiddleware, async (c) => {
  const components = [
    { type: 'text', name: 'Text', icon: 'type', category: 'basic', defaultProps: { content: 'Text content', fontSize: 14, fontWeight: 'normal' } },
    { type: 'button', name: 'Button', icon: 'mouse-pointer', category: 'basic', defaultProps: { label: 'Click me', variant: 'primary' } },
    { type: 'input', name: 'Text Input', icon: 'text-cursor-input', category: 'form', defaultProps: { placeholder: 'Enter value...', label: 'Input' } },
    { type: 'table', name: 'Table', icon: 'table', category: 'data', defaultProps: { columns: [], dataSource: null } },
    { type: 'chart', name: 'Chart', icon: 'bar-chart-2', category: 'data', defaultProps: { chartType: 'bar', dataSource: null } },
    { type: 'container', name: 'Container', icon: 'square', category: 'layout', defaultProps: { padding: 16, background: 'transparent' } },
    { type: 'form', name: 'Form', icon: 'clipboard-list', category: 'form', defaultProps: { fields: [], submitLabel: 'Submit' } },
    { type: 'image', name: 'Image', icon: 'image', category: 'basic', defaultProps: { src: '', alt: 'Image' } },
    { type: 'divider', name: 'Divider', icon: 'minus', category: 'layout', defaultProps: { thickness: 1, color: '#e5e7eb' } },
  ];
  return c.json({ components });
});

export default build;
