import { Hono } from 'hono';
import crypto from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { getOrgById } from '../services/org';
import { query } from '../services/database';
import { deploySchemaToD365 } from '../services/dynamics-deployer';
import { deploySchemaToZoho } from '../services/zoho-deployer';
import {
  writeArtifact,
  writeItemArtifact,
  deletePlanArtifacts,
  readArtifact,
} from '../services/artifact-storage';

const plans = new Hono();

// ─── Helpers ───

function parsePlanRow(r: any) {
  return {
    id: r.id,
    orgId: r.org_id,
    name: r.name,
    description: r.description,
    status: r.status,
    totalItems: r.total_items,
    completedItems: r.completed_items,
    failedItems: r.failed_items,
    deployedAt: r.deployed_at,
    durationMs: r.duration_ms,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

function parseItemRow(r: any) {
  return {
    id: r.id,
    planId: r.plan_id,
    itemType: r.item_type,
    itemName: r.item_name,
    itemKey: r.item_key,
    sortOrder: r.sort_order,
    config: typeof r.config === 'string' ? JSON.parse(r.config) : (r.config || {}),
    status: r.status,
    result: r.result ? (typeof r.result === 'string' ? JSON.parse(r.result) : r.result) : null,
    errorMessage: r.error_message,
    startedAt: r.started_at,
    completedAt: r.completed_at,
    createdAt: r.created_at,
  };
}

// ─── Plan CRUD ───

// List plans for an org
plans.get('/api/orgs/:orgId/plans', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const result = await query(
    `SELECT p.*,
       (SELECT COUNT(*) FROM deployment_plan_items WHERE plan_id = p.id AND item_type = 'schema') as schema_count,
       (SELECT COUNT(*) FROM deployment_plan_items WHERE plan_id = p.id AND item_type = 'code') as code_count
     FROM deployment_plans p
     WHERE p.org_id = $1 AND p.user_id = $2
     ORDER BY p.created_at DESC`,
    [orgId, user.id]
  );

  const planList = result.rows.map((r: any) => ({
    ...parsePlanRow(r),
    schemaCount: r.schema_count || 0,
    codeCount: r.code_count || 0,
  }));

  return c.json({ plans: planList });
});

// Create a new plan
plans.post('/api/orgs/:orgId/plans', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const body = await c.req.json();
  const { name, description } = body;

  if (!name || !name.trim()) {
    return c.json({ error: 'Plan name is required' }, 400);
  }

  const id = crypto.randomUUID();
  await query(
    `INSERT INTO deployment_plans (id, org_id, user_id, name, description) VALUES ($1, $2, $3, $4, $5)`,
    [id, orgId, user.id, name.trim(), description?.trim() || null]
  );

  const result = await query('SELECT * FROM deployment_plans WHERE id = $1', [id]);
  return c.json({ plan: parsePlanRow(result.rows[0]) }, 201);
});

// Get plan with all items
plans.get('/api/orgs/:orgId/plans/:planId', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );

  if (!planResult.rows[0]) {
    return c.json({ error: 'Plan not found' }, 404);
  }

  const itemsResult = await query(
    'SELECT * FROM deployment_plan_items WHERE plan_id = $1 ORDER BY sort_order, created_at',
    [planId]
  );

  return c.json({
    plan: parsePlanRow(planResult.rows[0]),
    items: itemsResult.rows.map(parseItemRow),
  });
});

// Update plan name/description
plans.put('/api/orgs/:orgId/plans/:planId', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );

  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);
  if (planResult.rows[0].status === 'deploying') return c.json({ error: 'Cannot edit while deploying' }, 400);

  const body = await c.req.json();
  const { name, description } = body;

  await query(
    `UPDATE deployment_plans SET name = COALESCE($1, name), description = COALESCE($2, description), updated_at = datetime('now') WHERE id = $3`,
    [name?.trim() || null, description?.trim() || null, planId]
  );

  const updated = await query('SELECT * FROM deployment_plans WHERE id = $1', [planId]);
  return c.json({ plan: parsePlanRow(updated.rows[0]) });
});

// Delete a plan
plans.delete('/api/orgs/:orgId/plans/:planId', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );

  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);
  if (planResult.rows[0].status === 'deploying') return c.json({ error: 'Cannot delete while deploying' }, 400);

  await query('DELETE FROM deployment_plans WHERE id = $1', [planId]);
  deletePlanArtifacts(planId);

  return c.json({ message: 'Plan deleted' });
});

// ─── Item Management ───

// Add item to plan
plans.post('/api/orgs/:orgId/plans/:planId/items', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );

  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);
  if (planResult.rows[0].status !== 'draft') return c.json({ error: 'Can only add items to draft plans' }, 400);

  const body = await c.req.json();
  const { item_type, item_name, config } = body;

  if (!item_type || !item_name || !config) {
    return c.json({ error: 'item_type, item_name, and config are required' }, 400);
  }

  if (!['schema', 'code'].includes(item_type)) {
    return c.json({ error: 'item_type must be "schema" or "code"' }, 400);
  }

  const itemKey = `${item_type}:${item_name}`;

  // Check for duplicate
  const existing = await query(
    'SELECT id FROM deployment_plan_items WHERE plan_id = $1 AND item_key = $2',
    [planId, itemKey]
  );

  if (existing.rows.length > 0) {
    return c.json({ error: `Item "${item_name}" already exists in this plan` }, 409);
  }

  // Get next sort order
  const maxOrder = await query(
    'SELECT COALESCE(MAX(sort_order), -1) as max_order FROM deployment_plan_items WHERE plan_id = $1',
    [planId]
  );

  const id = crypto.randomUUID();
  const sortOrder = (maxOrder.rows[0]?.max_order || 0) + 1;

  await query(
    `INSERT INTO deployment_plan_items (id, plan_id, item_type, item_name, item_key, sort_order, config)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [id, planId, item_type, item_name, itemKey, sortOrder, JSON.stringify(config)]
  );

  // Update plan total_items count
  await query(
    `UPDATE deployment_plans SET total_items = (SELECT COUNT(*) FROM deployment_plan_items WHERE plan_id = $1), updated_at = datetime('now') WHERE id = $2`,
    [planId, planId]
  );

  const itemResult = await query('SELECT * FROM deployment_plan_items WHERE id = $1', [id]);
  return c.json({ item: parseItemRow(itemResult.rows[0]) }, 201);
});

// Update item config
plans.put('/api/orgs/:orgId/plans/:planId/items/:itemId', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');
  const itemId = c.req.param('itemId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );
  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);
  if (planResult.rows[0].status !== 'draft') return c.json({ error: 'Can only edit items in draft plans' }, 400);

  const body = await c.req.json();
  const { config } = body;

  if (!config) return c.json({ error: 'config is required' }, 400);

  await query(
    'UPDATE deployment_plan_items SET config = $1 WHERE id = $2 AND plan_id = $3',
    [JSON.stringify(config), itemId, planId]
  );

  const itemResult = await query('SELECT * FROM deployment_plan_items WHERE id = $1', [itemId]);
  if (!itemResult.rows[0]) return c.json({ error: 'Item not found' }, 404);

  return c.json({ item: parseItemRow(itemResult.rows[0]) });
});

// Remove item from plan
plans.delete('/api/orgs/:orgId/plans/:planId/items/:itemId', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');
  const itemId = c.req.param('itemId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );
  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);
  if (planResult.rows[0].status !== 'draft') return c.json({ error: 'Can only remove items from draft plans' }, 400);

  await query('DELETE FROM deployment_plan_items WHERE id = $1 AND plan_id = $2', [itemId, planId]);

  // Update plan total_items count
  await query(
    `UPDATE deployment_plans SET total_items = (SELECT COUNT(*) FROM deployment_plan_items WHERE plan_id = $1), updated_at = datetime('now') WHERE id = $2`,
    [planId, planId]
  );

  return c.json({ message: 'Item removed' });
});

// ─── Deployment Execution ───

plans.post('/api/orgs/:orgId/plans/:planId/deploy', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );
  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);

  const plan = planResult.rows[0];
  if (plan.status === 'deploying') return c.json({ error: 'Deployment already in progress' }, 400);
  if (plan.status !== 'draft') return c.json({ error: 'Only draft plans can be deployed' }, 400);

  const itemsResult = await query(
    'SELECT * FROM deployment_plan_items WHERE plan_id = $1 ORDER BY sort_order, created_at',
    [planId]
  );

  if (itemsResult.rows.length === 0) {
    return c.json({ error: 'Plan has no items to deploy' }, 400);
  }

  // Mark plan as deploying
  const startTime = Date.now();
  await query(
    `UPDATE deployment_plans SET status = 'deploying', updated_at = datetime('now') WHERE id = $1`,
    [planId]
  );

  // Write plan snapshot artifact
  writeArtifact(planId, 'plan.json', {
    id: planId,
    name: plan.name,
    description: plan.description,
    orgId,
    userId: user.id,
    startedAt: new Date().toISOString(),
    items: itemsResult.rows.map((r: any) => ({
      id: r.id,
      type: r.item_type,
      name: r.item_name,
      key: r.item_key,
    })),
  });

  let completedCount = 0;
  let failedCount = 0;
  const results: any[] = [];

  // Deploy each item sequentially
  for (const row of itemsResult.rows) {
    const itemId = row.id;
    const itemType = row.item_type;
    const config = typeof row.config === 'string' ? JSON.parse(row.config) : row.config;

    // Mark item as deploying
    await query(
      `UPDATE deployment_plan_items SET status = 'deploying', started_at = datetime('now') WHERE id = $1`,
      [itemId]
    );

    // Write source artifact
    writeItemArtifact(planId, itemId, 'source.json', config);

    let itemResult: any = null;
    let itemError: string | null = null;
    let itemStatus: string = 'success';

    try {
      if (itemType === 'schema') {
        // Route to correct deployer based on target CRM
        const targetCrm = (org as any).target_crm_id || 'dynamics365';
        let deployResult: any;

        if (targetCrm === 'zoho') {
          deployResult = await deploySchemaToZoho({
            orgId,
            entityLogicalName: config.entityLogicalName,
            entityDisplayName: config.entityDisplayName || config.entityLogicalName,
            entitySchemaName: config.entitySchemaName || config.entityLogicalName,
            isCustomEntity: !!config.isCustomEntity,
            fields: config.fields || [],
          });
        } else {
          // Default: Dynamics 365
          deployResult = await deploySchemaToD365({
            orgId,
            entityLogicalName: config.entityLogicalName,
            entityDisplayName: config.entityDisplayName || config.entityLogicalName,
            entitySchemaName: config.entitySchemaName || config.entityLogicalName,
            isCustomEntity: !!config.isCustomEntity,
            fields: config.fields || [],
          });
        }

        itemResult = deployResult;
        writeItemArtifact(planId, itemId, 'converted.json', {
          entityLogicalName: config.entityLogicalName,
          fieldsDeployed: config.fields?.length || 0,
          targetCrm,
        });

        if (!deployResult.success) {
          itemStatus = 'failed';
          itemError = deployResult.errors?.join('; ') || 'Deployment failed';
          failedCount++;
        } else {
          completedCount++;
        }
      } else if (itemType === 'code') {
        // Code items: store artifacts only (no D365 code deployment API)
        writeItemArtifact(planId, itemId, 'converted.json', {
          componentName: config.componentName,
          componentType: config.componentType,
          targetLanguage: config.targetLanguage,
          convertedCode: config.convertedCode,
        });

        itemResult = {
          success: true,
          message: 'Code artifact stored successfully',
          componentName: config.componentName,
          targetLanguage: config.targetLanguage,
        };
        completedCount++;
      }
    } catch (err: any) {
      itemStatus = 'failed';
      itemError = err.message || 'Unknown deployment error';
      itemResult = { success: false, error: itemError };
      failedCount++;
    }

    // Write result artifact
    writeItemArtifact(planId, itemId, 'result.json', itemResult);

    // Update item in DB
    await query(
      `UPDATE deployment_plan_items SET status = $1, result = $2, error_message = $3, completed_at = datetime('now') WHERE id = $4`,
      [itemStatus, JSON.stringify(itemResult), itemError, itemId]
    );

    results.push({
      itemId,
      itemName: row.item_name,
      itemType,
      status: itemStatus,
      result: itemResult,
      error: itemError,
    });

    // Update plan progress counts
    await query(
      `UPDATE deployment_plans SET completed_items = $1, failed_items = $2 WHERE id = $3`,
      [completedCount, failedCount, planId]
    );
  }

  // Final plan status
  const durationMs = Date.now() - startTime;
  let finalStatus = 'completed';
  if (failedCount > 0 && completedCount > 0) finalStatus = 'partial';
  if (failedCount > 0 && completedCount === 0) finalStatus = 'failed';

  await query(
    `UPDATE deployment_plans SET status = $1, deployed_at = datetime('now'), duration_ms = $2, updated_at = datetime('now') WHERE id = $3`,
    [finalStatus, durationMs, planId]
  );

  // Write summary artifact
  writeArtifact(planId, 'summary.json', {
    planId,
    planName: plan.name,
    status: finalStatus,
    totalItems: itemsResult.rows.length,
    completedItems: completedCount,
    failedItems: failedCount,
    durationMs,
    deployedAt: new Date().toISOString(),
    results,
  });

  // Fetch updated plan with items
  const updatedPlan = await query('SELECT * FROM deployment_plans WHERE id = $1', [planId]);
  const updatedItems = await query(
    'SELECT * FROM deployment_plan_items WHERE plan_id = $1 ORDER BY sort_order, created_at',
    [planId]
  );

  return c.json({
    plan: parsePlanRow(updatedPlan.rows[0]),
    items: updatedItems.rows.map(parseItemRow),
    summary: {
      status: finalStatus,
      totalItems: itemsResult.rows.length,
      completedItems: completedCount,
      failedItems: failedCount,
      durationMs,
    },
  });
});

// Get plan artifacts summary
plans.get('/api/orgs/:orgId/plans/:planId/artifacts', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const planId = c.req.param('planId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const planResult = await query(
    'SELECT * FROM deployment_plans WHERE id = $1 AND org_id = $2 AND user_id = $3',
    [planId, orgId, user.id]
  );
  if (!planResult.rows[0]) return c.json({ error: 'Plan not found' }, 404);

  const summary = readArtifact(planId, 'summary.json');
  const planSnapshot = readArtifact(planId, 'plan.json');

  return c.json({
    plan: planSnapshot,
    summary,
  });
});

export default plans;
