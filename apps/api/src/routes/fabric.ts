import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import { encrypt, decrypt } from '../utils/encryption';

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';

const fabric = new Hono();

// Run the fabric_config column migration on first load
(async () => {
  try {
    await query(`ALTER TABLE salesforce_orgs ADD COLUMN fabric_config TEXT`);
    console.log('[fabric] Added fabric_config column to salesforce_orgs');
  } catch {
    // Column already exists — safe to ignore
  }
})();

/**
 * POST /api/fabric/test
 * Validate all required fields, encrypt and persist config, return success.
 */
fabric.post('/api/fabric/test', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json() as {
      orgId?: string;
      tenantId?: string;
      servicePrincipalId?: string;
      servicePrincipalSecret?: string;
      sqlEndpoint?: string;
      databaseName?: string;
    };

    const { orgId, tenantId, servicePrincipalId, servicePrincipalSecret, sqlEndpoint, databaseName } = body;

    if (!orgId || !tenantId || !servicePrincipalId || !servicePrincipalSecret || !sqlEndpoint || !databaseName) {
      return c.json(
        { success: false, message: 'All fields are required: orgId, tenantId, servicePrincipalId, servicePrincipalSecret, sqlEndpoint, databaseName' },
        400
      );
    }

    // Verify the org belongs to the requesting user
    const orgResult = await query(
      `SELECT id FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgResult.rows.length === 0) {
      return c.json({ success: false, message: 'Org not found or access denied' }, 404);
    }

    // Encrypt the full config payload before persisting
    const configPayload = JSON.stringify({
      tenantId,
      servicePrincipalId,
      servicePrincipalSecret,
      sqlEndpoint,
      databaseName,
    });
    const encryptedConfig = encrypt(configPayload);

    await query(
      `UPDATE salesforce_orgs SET fabric_config = $1 WHERE id = $2`,
      [encryptedConfig, orgId]
    );

    return c.json({ success: true, message: 'Fabric config saved' });
  } catch (err) {
    console.error('[fabric] POST /api/fabric/test error:', (err as Error).message);
    return c.json({ success: false, message: 'Internal server error' }, 500);
  }
});

/**
 * GET /api/orgs/:orgId/fabric-status
 * Return whether Fabric is configured and masked endpoint/database info.
 */
fabric.get('/api/orgs/:orgId/fabric-status', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');

    const result = await query(
      `SELECT fabric_config FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );

    if (result.rows.length === 0) {
      return c.json({ error: 'Org not found or access denied' }, 404);
    }

    const row = result.rows[0] as { fabric_config: string | null };

    if (!row.fabric_config) {
      return c.json({ configured: false, sqlEndpoint: null, databaseName: null });
    }

    let sqlEndpoint: string | null = null;
    let databaseName: string | null = null;

    try {
      const decrypted = decrypt(row.fabric_config);
      const parsed = JSON.parse(decrypted) as { sqlEndpoint?: string; databaseName?: string };
      // Mask the endpoint — show only the last 20 characters prefixed with ***
      if (parsed.sqlEndpoint) {
        const ep = parsed.sqlEndpoint;
        sqlEndpoint = ep.length > 20 ? `***${ep.slice(-20)}` : `***${ep}`;
      }
      databaseName = parsed.databaseName ?? null;
    } catch {
      // Decryption failure should not leak data
      return c.json({ configured: true, sqlEndpoint: '***', databaseName: null });
    }

    return c.json({ configured: true, sqlEndpoint, databaseName });
  } catch (err) {
    console.error('[fabric] GET /api/orgs/:orgId/fabric-status error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * POST /api/orgs/:orgId/field-mapping/fetch
 * Decrypt the Fabric config, call the Python AI service to fetch field mapping
 * from raw.sf_to_dv_column_mapping, store it, and return it.
 */
fabric.post('/api/orgs/:orgId/field-mapping/fetch', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');

    // Verify ownership
    const orgResult = await query(
      `SELECT id, fabric_config FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgResult.rows.length === 0) {
      return c.json({ error: 'Org not found or access denied' }, 404);
    }

    const row = orgResult.rows[0] as { id: string; fabric_config: string | null };
    if (!row.fabric_config) {
      return c.json({ error: 'Fabric Data Lake is not configured for this org. Please save Fabric credentials first.' }, 400);
    }

    // Decrypt config
    let fabricCfg: { tenantId: string; servicePrincipalId: string; servicePrincipalSecret: string; sqlEndpoint: string; databaseName: string };
    try {
      fabricCfg = JSON.parse(decrypt(row.fabric_config));
    } catch (e: any) {
      return c.json({ error: 'Failed to decrypt Fabric config. Please re-enter credentials.' }, 400);
    }

    // Call Python AI service
    const aiResp = await fetch(`${AI_SERVICE_URL}/fabric/fetch-field-mapping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenantId: fabricCfg.tenantId,
        servicePrincipalId: fabricCfg.servicePrincipalId,
        servicePrincipalSecret: fabricCfg.servicePrincipalSecret,
        sqlEndpoint: fabricCfg.sqlEndpoint,
        databaseName: fabricCfg.databaseName,
      }),
    });

    if (!aiResp.ok) {
      const errData = await aiResp.json().catch(() => ({ detail: 'AI service error' })) as any;
      const msg = errData?.detail || `AI service returned ${aiResp.status}`;
      return c.json({ error: msg }, aiResp.status as any);
    }

    const mappingData = await aiResp.json() as any;

    // Persist the fetched mapping into the field_mappings table
    const mappingJson = JSON.stringify(mappingData);
    const fetchedAt = mappingData._fetched_at || new Date().toISOString();
    const now = new Date().toISOString();

    const existingMapping = await query(
      `SELECT id FROM field_mappings WHERE org_id = $1`,
      [orgId]
    );

    if (existingMapping.rows.length > 0) {
      await query(
        `UPDATE field_mappings SET mapping_json = $1, fetched_at = $2, updated_at = $3 WHERE org_id = $4`,
        [mappingJson, fetchedAt, now, orgId]
      );
    } else {
      const { randomUUID } = await import('crypto');
      await query(
        `INSERT INTO field_mappings (id, org_id, mapping_json, fetched_at, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6)`,
        [randomUUID(), orgId, mappingJson, fetchedAt, now, now]
      );
    }

    return c.json(mappingData);
  } catch (err) {
    console.error('[fabric] POST /api/orgs/:orgId/field-mapping/fetch error:', (err as Error).message);
    return c.json({ error: (err as Error).message || 'Internal server error' }, 500);
  }
});

/**
 * POST /api/orgs/:orgId/field-mapping/debug-schema
 * Returns actual table/column names from Fabric SQL — use to diagnose 0-fields issue.
 */
fabric.post('/api/orgs/:orgId/field-mapping/debug-schema', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');

    const orgResult = await query(
      `SELECT id, fabric_config FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgResult.rows.length === 0) return c.json({ error: 'Org not found' }, 404);

    const row = orgResult.rows[0] as { id: string; fabric_config: string | null };
    if (!row.fabric_config) return c.json({ error: 'Fabric not configured' }, 400);

    let fabricCfg: { tenantId: string; servicePrincipalId: string; servicePrincipalSecret: string; sqlEndpoint: string; databaseName: string };
    try {
      fabricCfg = JSON.parse(decrypt(row.fabric_config));
    } catch {
      return c.json({ error: 'Failed to decrypt Fabric config' }, 400);
    }

    const aiResp = await fetch(`${AI_SERVICE_URL}/fabric/debug-schema`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fabricCfg),
    });

    const data = await aiResp.json();
    return c.json(data);
  } catch (err) {
    return c.json({ error: (err as Error).message }, 500);
  }
});

/**
 * GET /api/orgs/:orgId/field-suggestions/:objectName
 * Read the cached field mapping from DB and return formatted suggestions
 * for a specific Salesforce object, matching the format used in the frontend.
 */
fabric.get('/api/orgs/:orgId/field-suggestions/:objectName', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const orgId = c.req.param('orgId');
    const objectName = c.req.param('objectName');

    // Verify org ownership
    const orgResult = await query(
      `SELECT id FROM salesforce_orgs WHERE id = $1 AND user_id = $2`,
      [orgId, user.id]
    );
    if (orgResult.rows.length === 0) {
      return c.json({ error: 'Org not found or access denied' }, 404);
    }

    // Load cached mapping
    const mappingResult = await query(
      `SELECT mapping_json FROM field_mappings WHERE org_id = $1`,
      [orgId]
    );
    if (mappingResult.rows.length === 0) {
      return c.json({ fields: [], no_mapping: true, message: 'No field mapping found. Please fetch from Fabric first.' });
    }

    const row = mappingResult.rows[0] as { mapping_json: string };
    let mappingData: any;
    try {
      mappingData = JSON.parse(row.mapping_json);
    } catch {
      return c.json({ error: 'Failed to parse cached field mapping' }, 500);
    }

    const objects: Record<string, any> = mappingData.objects || {};

    // Case-insensitive object lookup
    const matchedKey = Object.keys(objects).find(
      k => k.toLowerCase() === objectName.toLowerCase()
    );

    if (!matchedKey) {
      return c.json({
        fields: [],
        no_mapping: true,
        available_objects: Object.keys(objects),
        message: `No mapping found for object: ${objectName}`,
      });
    }

    const objData = objects[matchedKey];
    const rawFields: any[] = objData.fields || [];

    // Normalise to the frontend-expected shape
    const fields = rawFields.map((f: any) => {
      const entry: any = {
        sf_api:    f.Salesforce_Column  || '',
        sf_label:  f.Dataverse_Display_Name || f.Salesforce_Column || '',
        sf_type:   '',                        // not stored in Fabric mapping
        d365_name: f.Dataverse_Display_Name  || '',
        d365_api:  f.Dataverse_Column        || '',
        d365_type: f.Dataverse_Data_Type     || '',
      };
      if (f.options && Array.isArray(f.options)) {
        entry.options = f.options;
      }
      return entry;
    });

    return c.json({
      dynamics_object:  objData.Dynamics_Object || '',
      publisher_prefix: 'new_',
      fields,
    });
  } catch (err) {
    console.error('[fabric] GET /field-suggestions/:objectName error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

export default fabric;
