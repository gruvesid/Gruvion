import { Hono } from 'hono';
import { randomUUID } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';

const fieldMapping = new Hono();

// Ensure table exists on module load
(async () => {
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS field_mappings (
        id TEXT PRIMARY KEY,
        org_id TEXT NOT NULL UNIQUE,
        mapping_json TEXT NOT NULL,
        fetched_at TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      )
    `);
    console.log('[field-mapping] field_mappings table ready');
  } catch (err) {
    console.error('[field-mapping] Failed to create field_mappings table:', (err as Error).message);
  }
})();

/**
 * GET /api/orgs/:orgId/field-mapping
 * Return stored field mapping for an org.
 */
fieldMapping.get('/api/orgs/:orgId/field-mapping', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');

    // Verify org ownership
    const orgCheck = await query(
      `SELECT id FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgCheck.rows.length === 0) {
      return c.json({ error: 'Org not found or access denied' }, 404);
    }

    const result = await query(
      `SELECT id, org_id, mapping_json, fetched_at, created_at, updated_at FROM field_mappings WHERE org_id = $1`,
      [orgId]
    );

    if (result.rows.length === 0) {
      return c.json({ mapping: null });
    }

    const row = result.rows[0] as {
      id: string;
      org_id: string;
      mapping_json: string;
      fetched_at: string;
      created_at: string;
      updated_at: string;
    };

    let mapping: unknown = null;
    try {
      mapping = JSON.parse(row.mapping_json);
    } catch {
      mapping = row.mapping_json;
    }

    return c.json({
      mapping,
      fetchedAt: row.fetched_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    });
  } catch (err) {
    console.error('[field-mapping] GET error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * POST /api/orgs/:orgId/field-mapping
 * Save (upsert) field mapping for an org.
 * Body: { mapping: object, fetchedAt?: string }
 */
fieldMapping.post('/api/orgs/:orgId/field-mapping', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');
    const body = await c.req.json() as { mapping?: unknown; fetchedAt?: string };

    if (!body.mapping) {
      return c.json({ error: 'mapping is required' }, 400);
    }

    // Verify org ownership
    const orgCheck = await query(
      `SELECT id FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgCheck.rows.length === 0) {
      return c.json({ error: 'Org not found or access denied' }, 404);
    }

    const mappingJson = typeof body.mapping === 'string'
      ? body.mapping
      : JSON.stringify(body.mapping);

    const fetchedAt = body.fetchedAt ?? new Date().toISOString();
    const now = new Date().toISOString();

    // Check if a record already exists for this org
    const existing = await query(
      `SELECT id FROM field_mappings WHERE org_id = $1`,
      [orgId]
    );

    if (existing.rows.length > 0) {
      await query(
        `UPDATE field_mappings SET mapping_json = $1, fetched_at = $2, updated_at = $3 WHERE org_id = $4`,
        [mappingJson, fetchedAt, now, orgId]
      );
    } else {
      const id = randomUUID();
      await query(
        `INSERT INTO field_mappings (id, org_id, mapping_json, fetched_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, orgId, mappingJson, fetchedAt, now, now]
      );
    }

    return c.json({ success: true, message: 'Field mapping saved' });
  } catch (err) {
    console.error('[field-mapping] POST error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * DELETE /api/orgs/:orgId/field-mapping
 * Clear (delete) the field mapping for an org.
 */
fieldMapping.delete('/api/orgs/:orgId/field-mapping', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');

    // Verify org ownership
    const orgCheck = await query(
      `SELECT id FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgCheck.rows.length === 0) {
      return c.json({ error: 'Org not found or access denied' }, 404);
    }

    await query(`DELETE FROM field_mappings WHERE org_id = $1`, [orgId]);

    return c.json({ success: true, message: 'Field mapping cleared' });
  } catch (err) {
    console.error('[field-mapping] DELETE error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

export default fieldMapping;
