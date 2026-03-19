/**
 * Pulse Projects Service — unit tests
 * Verifies soft-delete, query filtering (deleted_at IS NULL),
 * rowToProject mapping, and org scoping.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../database', () => ({
  query: vi.fn(),
}));

import { listProjects, getProject, deleteProject, updateProject } from './projects';
import { query } from '../database';

const mockQuery = query as ReturnType<typeof vi.fn>;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeProjectRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'proj-abc',
    user_id: 'user-1',
    org_id: null,
    name: 'Test Project',
    connector_id: 'gmail',
    connector_instance_id: 'ci-1',
    monitoring_email: null,
    config: '{"search_query":"is:inbox"}',
    status: 'active',
    last_ingested_at: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
    ...overrides,
  };
}

// ─── listProjects ─────────────────────────────────────────────────────────────

describe('listProjects', () => {
  beforeEach(() => vi.clearAllMocks());

  it('always includes deleted_at IS NULL in query', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await listProjects('user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('deleted_at IS NULL');
  });

  it('filters by user_id', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await listProjects('user-xyz');
    const params = mockQuery.mock.calls[0][1] as unknown[];
    expect(params).toContain('user-xyz');
  });

  it('adds org_id filter when orgId is provided', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await listProjects('user-1', 'org-999');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('org_id');
    const params = mockQuery.mock.calls[0][1] as unknown[];
    expect(params).toContain('org-999');
  });

  it('does not include org_id filter when orgId is undefined', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await listProjects('user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    // Should not have separate org filter — only base query
    expect(sql).not.toContain('org_id = ?');
  });

  it('maps DB rows to PulseProject objects with camelCase fields', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [makeProjectRow()] });
    const projects = await listProjects('user-1');
    expect(projects).toHaveLength(1);
    const p = projects[0];
    expect(p.id).toBe('proj-abc');
    expect(p.userId).toBe('user-1');
    expect(p.name).toBe('Test Project');
    expect(p.connectorId).toBe('gmail');
    expect(p.connectorInstanceId).toBe('ci-1');
    expect(p.status).toBe('active');
  });

  it('parses config JSON string into object', async () => {
    mockQuery.mockResolvedValueOnce({
      rows: [makeProjectRow({ config: '{"search_query":"test","max_emails_per_poll":50}' })],
    });
    const [p] = await listProjects('user-1');
    expect(p.config.search_query).toBe('test');
    expect(p.config.max_emails_per_poll).toBe(50);
  });

  it('handles empty config gracefully', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [makeProjectRow({ config: '{}' })] });
    const [p] = await listProjects('user-1');
    expect(p.config).toEqual({});
  });

  it('returns empty array when no projects exist', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const projects = await listProjects('user-1');
    expect(projects).toEqual([]);
  });

  it('orders results by created_at DESC', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await listProjects('user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('created_at DESC');
  });
});

// ─── getProject ───────────────────────────────────────────────────────────────

describe('getProject', () => {
  beforeEach(() => vi.clearAllMocks());

  it('always includes deleted_at IS NULL in query', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await getProject('proj-1', 'user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('deleted_at IS NULL');
  });

  it('returns null when project not found', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const result = await getProject('nonexistent', 'user-1');
    expect(result).toBeNull();
  });

  it('returns project when found', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [makeProjectRow()] });
    const p = await getProject('proj-abc', 'user-1');
    expect(p).not.toBeNull();
    expect(p?.id).toBe('proj-abc');
  });

  it('queries by both id AND user_id (authorization check)', async () => {
    mockQuery.mockResolvedValueOnce({ rows: [] });
    await getProject('proj-1', 'user-1');
    const params = mockQuery.mock.calls[0][1] as unknown[];
    expect(params).toContain('proj-1');
    expect(params).toContain('user-1');
  });
});

// ─── deleteProject (soft-delete) ──────────────────────────────────────────────

describe('deleteProject', () => {
  beforeEach(() => vi.clearAllMocks());

  it('uses UPDATE not DELETE statement (soft-delete)', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    await deleteProject('proj-1', 'user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('UPDATE');
    expect(sql).not.toContain('DELETE FROM');
  });

  it('sets deleted_at to current time', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    await deleteProject('proj-1', 'user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('deleted_at');
    expect(sql).toContain("datetime('now')");
  });

  it("sets status to 'deleted'", async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    await deleteProject('proj-1', 'user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain("status = 'deleted'");
  });

  it('only deletes if deleted_at IS NULL (idempotency)', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0 });
    await deleteProject('proj-1', 'user-1');
    const sql = mockQuery.mock.calls[0][0] as string;
    expect(sql).toContain('deleted_at IS NULL');
  });

  it('returns true when rowCount > 0 (project was deleted)', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    const result = await deleteProject('proj-1', 'user-1');
    expect(result).toBe(true);
  });

  it('returns false when rowCount is 0 (project not found or already deleted)', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 0 });
    const result = await deleteProject('nonexistent', 'user-1');
    expect(result).toBe(false);
  });

  it('passes project id and user id as parameters', async () => {
    mockQuery.mockResolvedValueOnce({ rowCount: 1 });
    await deleteProject('proj-xyz', 'user-abc');
    const params = mockQuery.mock.calls[0][1] as unknown[];
    expect(params).toContain('proj-xyz');
    expect(params).toContain('user-abc');
  });
});

// ─── updateProject ────────────────────────────────────────────────────────────

describe('updateProject', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns null when project does not exist', async () => {
    // getProject returns null
    mockQuery.mockResolvedValueOnce({ rows: [] });
    const result = await updateProject('nonexistent', 'user-1', { name: 'New Name' });
    expect(result).toBeNull();
  });

  it('updates name when provided', async () => {
    // First call: getProject inside updateProject
    mockQuery
      .mockResolvedValueOnce({ rows: [makeProjectRow()] }) // getProject
      .mockResolvedValueOnce({ rows: [] })                  // UPDATE
      .mockResolvedValueOnce({ rows: [makeProjectRow({ name: 'Updated Name' })] }); // getProject after update

    const p = await updateProject('proj-abc', 'user-1', { name: 'Updated Name' });
    expect(p?.name).toBe('Updated Name');

    const updateSql = mockQuery.mock.calls[1][0] as string;
    expect(updateSql).toContain('name = ?');
  });

  it('serializes config to JSON string when updating config', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [makeProjectRow()] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [makeProjectRow()] });

    const newConfig = { search_query: 'new query', mask_emails: true };
    await updateProject('proj-abc', 'user-1', { config: newConfig });

    const updateParams = mockQuery.mock.calls[1][1] as unknown[];
    const configJson = updateParams.find(p => typeof p === 'string' && (p as string).includes('search_query')) as string;
    expect(JSON.parse(configJson)).toEqual(newConfig);
  });

  it('always includes updated_at in SET clause', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [makeProjectRow()] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [makeProjectRow()] });

    await updateProject('proj-abc', 'user-1', { name: 'test' });
    const updateSql = mockQuery.mock.calls[1][0] as string;
    expect(updateSql).toContain('updated_at');
  });

  it('does not update unchanged fields', async () => {
    mockQuery
      .mockResolvedValueOnce({ rows: [makeProjectRow()] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [makeProjectRow()] });

    await updateProject('proj-abc', 'user-1', { name: 'only name' });
    const updateSql = mockQuery.mock.calls[1][0] as string;
    // Status, connector etc. should not appear in SET
    expect(updateSql).not.toContain('config = ?');
    expect(updateSql).not.toContain('status = ?');
  });
});
