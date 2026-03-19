import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';
import { decrypt } from '../utils/encryption';

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';

const codeConverter = new Hono();

// ─── Helpers ───

async function verifyOrgOwnership(orgId: string, userId: string): Promise<boolean> {
  const res = await query('SELECT id FROM salesforce_orgs WHERE id = ? AND user_id = ?', [orgId, userId]);
  return res.rows.length > 0;
}

// ─── GET /api/orgs/:orgId/conversions — list history ───

codeConverter.get('/api/orgs/:orgId/conversions', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const limit = Math.min(parseInt(c.req.query('limit') || '50'), 100);
  const offset = parseInt(c.req.query('offset') || '0');
  const componentName = c.req.query('component_name');

  const whereClause = componentName
    ? 'WHERE org_id = ? AND component_name = ?'
    : 'WHERE org_id = ?';
  const whereParams = componentName ? [orgId, componentName] : [orgId];

  const [items, countRes] = await Promise.all([
    query(
      `SELECT id, component_name, component_type, target_crm, target_language,
              input_tokens, output_tokens, model, cost_usd, duration_ms, created_at
       FROM converted_items ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...whereParams, limit, offset]
    ),
    query(`SELECT COUNT(*) as total FROM converted_items ${whereClause}`, whereParams),
  ]);

  return c.json({ items: items.rows, total: (countRes.rows[0] as any)?.total || 0 });
});

// ─── GET /api/orgs/:orgId/conversions/latest — latest conversion for a component ───

codeConverter.get('/api/orgs/:orgId/conversions/latest', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const componentName = c.req.query('component_name');
  if (!componentName) return c.json({ error: 'component_name query param required' }, 400);

  const res = await query(
    `SELECT * FROM converted_items WHERE org_id = ? AND component_name = ? ORDER BY created_at DESC LIMIT 1`,
    [orgId, componentName]
  );

  if (!res.rows.length) return c.json(null);

  const row = res.rows[0] as any;
  return c.json({
    ...row,
    notes: row.notes ? JSON.parse(row.notes) : [],
    validate_result: row.validate_result ? JSON.parse(row.validate_result) : null,
  });
});

// ─── GET /api/orgs/:orgId/conversions/:id — get single ───

codeConverter.get('/api/orgs/:orgId/conversions/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const id = c.req.param('id');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const res = await query('SELECT * FROM converted_items WHERE id = ? AND org_id = ?', [id, orgId]);
  if (!res.rows.length) return c.json({ error: 'Not found' }, 404);

  const row = res.rows[0] as any;
  return c.json({
    ...row,
    notes: row.notes ? JSON.parse(row.notes) : [],
    validate_result: row.validate_result ? JSON.parse(row.validate_result) : null,
  });
});

// ─── POST /api/orgs/:orgId/conversions — save a conversion ───

codeConverter.post('/api/orgs/:orgId/conversions', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const body = await c.req.json() as {
    component_name: string;
    component_type?: string;
    source_code?: string;
    converted_code: string;
    target_crm?: string;
    target_language?: string;
    notes?: string[];
    input_tokens?: number;
    output_tokens?: number;
    model?: string;
    cost_usd?: number;
    duration_ms?: number;
  };

  if (!body.component_name || !body.converted_code) {
    return c.json({ error: 'component_name and converted_code are required' }, 400);
  }

  const idRes = await query("SELECT lower(hex(randomblob(16))) as id", []);
  const id = (idRes.rows[0] as any).id;

  await query(
    `INSERT INTO converted_items
       (id, org_id, user_id, component_name, component_type, source_code, converted_code,
        target_crm, target_language, notes, input_tokens, output_tokens, model, cost_usd, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, orgId, user.id,
      body.component_name,
      body.component_type || 'apex_class',
      body.source_code || null,
      body.converted_code,
      body.target_crm || 'dynamics365',
      body.target_language || 'C#',
      body.notes?.length ? JSON.stringify(body.notes) : null,
      body.input_tokens || 0,
      body.output_tokens || 0,
      body.model || null,
      body.cost_usd || 0,
      body.duration_ms || 0,
    ]
  );

  return c.json({ id });
});

// ─── PUT /api/orgs/:orgId/conversions/:id — update converted code ───

codeConverter.put('/api/orgs/:orgId/conversions/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const id = c.req.param('id');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const existing = await query('SELECT id FROM converted_items WHERE id = ? AND org_id = ?', [id, orgId]);
  if (!existing.rows.length) return c.json({ error: 'Not found' }, 404);

  const body = await c.req.json() as { converted_code?: string; validate_result?: object | null };

  const sets: string[] = ["updated_at = datetime('now')"];
  const params: any[] = [];

  if (body.converted_code !== undefined) {
    sets.push('converted_code = ?');
    params.push(body.converted_code);
  }
  if (body.validate_result !== undefined) {
    sets.push('validate_result = ?');
    params.push(body.validate_result ? JSON.stringify(body.validate_result) : null);
  }

  params.push(id);
  await query(`UPDATE converted_items SET ${sets.join(', ')} WHERE id = ?`, params);

  return c.json({ success: true });
});

// ─── DELETE /api/orgs/:orgId/conversions/:id ───

codeConverter.delete('/api/orgs/:orgId/conversions/:id', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');
  const id = c.req.param('id');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  await query('DELETE FROM converted_items WHERE id = ? AND org_id = ?', [id, orgId]);
  return c.json({ success: true });
});

// ─── POST /api/orgs/:orgId/conversions/validate — proxy to AI service ───

codeConverter.post('/api/orgs/:orgId/conversions/validate', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const body = await c.req.json();

  try {
    const aiRes = await fetch(`${AI_SERVICE_URL}/convert/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await aiRes.json();
    return c.json(data);
  } catch (err: any) {
    return c.json({ error: err.message || 'AI service unavailable' }, 502);
  }
});

// ─── GET /api/orgs/:orgId/pa-environments — list Power Automate environments ───

codeConverter.get('/api/orgs/:orgId/pa-environments', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  // Get D365 target config (tenantId, clientId, clientSecret)
  const orgRes = await query('SELECT target_config FROM salesforce_orgs WHERE id = ?', [orgId]);
  if (!orgRes.rows.length) return c.json({ error: 'Org not found' }, 404);

  const row = orgRes.rows[0] as any;
  if (!row.target_config) {
    return c.json({ error: 'D365 is not connected for this org' }, 400);
  }

  let d365: any;
  try {
    d365 = JSON.parse(decrypt(row.target_config));
  } catch {
    return c.json({ error: 'Failed to decrypt D365 config' }, 500);
  }

  const { tenantId, clientId, clientSecret } = d365;
  if (!tenantId || !clientId || !clientSecret) {
    return c.json({ error: 'Incomplete D365 credentials' }, 400);
  }

  try {
    // Get Power Automate token (different scope from Dataverse)
    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
          scope: 'https://service.flow.microsoft.com/.default',
        }),
      }
    );
    const tokenData = await tokenRes.json() as any;
    if (!tokenData.access_token) {
      return c.json({ error: tokenData.error_description || 'PA auth failed' }, 401);
    }

    // List environments
    const envRes = await fetch(
      'https://api.flow.microsoft.com/providers/Microsoft.ProcessSimple/environments?api-version=2016-11-01',
      { headers: { Authorization: `Bearer ${tokenData.access_token}` } }
    );
    if (!envRes.ok) {
      const errText = await envRes.text();
      return c.json({ error: `PA environments fetch failed: ${envRes.status} ${errText}` }, 502);
    }

    const envData = await envRes.json() as any;
    const environments = (envData.value || []).map((e: any) => ({
      id: e.name,
      displayName: e.properties?.displayName || e.name,
      location: e.location,
      isDefault: e.properties?.isDefault || false,
    }));

    return c.json({ environments });
  } catch (err: any) {
    return c.json({ error: err.message || 'Failed to list PA environments' }, 500);
  }
});

// ─── POST /api/orgs/:orgId/pa-deploy — deploy flow to Power Automate ───

codeConverter.post('/api/orgs/:orgId/pa-deploy', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const body = await c.req.json() as {
    environmentId: string;
    flowName: string;
    flowJson: string; // raw LLM output (may have <converted> wrapper or markdown fences)
  };

  if (!body.environmentId || !body.flowName || !body.flowJson) {
    return c.json({ error: 'environmentId, flowName, and flowJson are required' }, 400);
  }

  // Get D365 target config
  const orgRes = await query('SELECT target_config FROM salesforce_orgs WHERE id = ?', [orgId]);
  const row = orgRes.rows[0] as any;
  if (!row?.target_config) return c.json({ error: 'D365 not connected' }, 400);

  let d365: any;
  try {
    d365 = JSON.parse(decrypt(row.target_config));
  } catch {
    return c.json({ error: 'Failed to decrypt D365 config' }, 500);
  }

  const { tenantId, clientId, clientSecret } = d365;

  try {
    // PA token
    const tokenRes = await fetch(
      `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: clientId,
          client_secret: clientSecret,
          scope: 'https://service.flow.microsoft.com/.default',
        }),
      }
    );
    const tokenData = await tokenRes.json() as any;
    if (!tokenData.access_token) {
      return c.json({ error: tokenData.error_description || 'PA auth failed' }, 401);
    }
    const paToken = tokenData.access_token;

    // Parse the flow JSON — strip <converted> wrapper and markdown fences
    let rawJson = body.flowJson.trim();
    if (rawJson.startsWith('<converted>')) {
      rawJson = rawJson.replace(/^<converted>\s*/i, '').replace(/\s*<\/converted>[\s\S]*$/i, '').trim();
    }
    if (rawJson.startsWith('```')) {
      const lines = rawJson.split('\n');
      rawJson = lines.slice(1, -1).join('\n').trim();
    }
    // Walk braces to extract outermost JSON object
    const start = rawJson.indexOf('{');
    if (start === -1) return c.json({ error: 'No JSON found in flow output' }, 400);
    let depth = 0;
    let end = -1;
    for (let i = start; i < rawJson.length; i++) {
      if (rawJson[i] === '{') depth++;
      else if (rawJson[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    const jsonStr = end !== -1 ? rawJson.slice(start, end + 1) : rawJson.slice(start);

    let flowDef: any;
    try {
      flowDef = JSON.parse(jsonStr);
    } catch (e) {
      return c.json({ error: `Invalid flow JSON: ${(e as Error).message}` }, 400);
    }

    // Normalize to PA envelope
    const definition = flowDef.properties?.definition || flowDef.definition || flowDef;
    const defStr = JSON.stringify(definition);

    // Build connection references
    const connectionRefs: Record<string, any> = {};
    if (defStr.includes('shared_commondataserviceforapps')) {
      connectionRefs['shared_commondataserviceforapps'] = {
        connectionName: 'shared_commondataserviceforapps',
        source: 'Invoker',
        id: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps',
      };
    }
    if (defStr.includes('shared_office365')) {
      connectionRefs['shared_office365'] = {
        connectionName: 'shared_office365',
        source: 'Invoker',
        id: '/providers/Microsoft.PowerApps/apis/shared_office365',
      };
    }

    const payload = {
      properties: {
        displayName: body.flowName,
        definition,
        connectionReferences: connectionRefs,
        state: 'Started',
      },
    };

    const envId = body.environmentId;
    const apiVersions = ['2016-11-01'];
    for (const apiVer of apiVersions) {
      const deployRes = await fetch(
        `https://api.flow.microsoft.com/providers/Microsoft.ProcessSimple/environments/${envId}/flows?api-version=${apiVer}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${paToken}`,
            'Content-Type': 'application/json',
            'x-ms-client-scope': Object.values(connectionRefs).map((r: any) => r.id).join(',') || '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps',
          },
          body: JSON.stringify(payload),
        }
      );

      if (deployRes.ok) {
        const result = await deployRes.json() as any;
        const flowId = result.name || result.id;
        return c.json({
          ok: true,
          flowId,
          editUrl: `https://make.powerautomate.com/environments/${envId}/flows/${flowId}/edit`,
          runUrl: `https://make.powerautomate.com/environments/${envId}/flows/${flowId}`,
        });
      } else {
        const errData = await deployRes.json().catch(() => ({})) as any;
        const errMsg = errData.error?.message || errData.message || deployRes.statusText;
        return c.json({ error: `PA deploy failed (${deployRes.status}): ${errMsg}` }, deployRes.status as any);
      }
    }

    return c.json({ error: 'PA deploy failed' }, 500);
  } catch (err: any) {
    return c.json({ error: err.message || 'PA deploy failed' }, 500);
  }
});

// ─── GET /api/orgs/:orgId/rulebooks — list all rulebooks ───

codeConverter.get('/api/orgs/:orgId/rulebooks', authMiddleware, async (c) => {
  const res = await query(
    'SELECT component_type, title, system_prompt, rules, is_default, updated_at FROM rulebooks ORDER BY component_type',
    []
  );
  return c.json({ rulebooks: res.rows });
});

// ─── GET /api/orgs/:orgId/deployment-logs — list deployment history ───

codeConverter.get('/api/orgs/:orgId/deployment-logs', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const limit = Math.min(parseInt(c.req.query('limit') || '20'), 100);
  const offset = parseInt(c.req.query('offset') || '0');
  const componentName = c.req.query('component_name');

  const whereClause = componentName
    ? 'WHERE org_id = ? AND component_name = ?'
    : 'WHERE org_id = ?';
  const whereParams = componentName ? [orgId, componentName] : [orgId];

  const [items, countRes] = await Promise.all([
    query(
      `SELECT id, conversion_id, component_name, component_type, target_crm,
              environment_id, environment_name, status, flow_id, edit_url, run_url,
              error_message, log_text, deployed_at, created_at
       FROM deployment_logs ${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
      [...whereParams, limit, offset]
    ),
    query(`SELECT COUNT(*) as total FROM deployment_logs ${whereClause}`, whereParams),
  ]);

  return c.json({ logs: items.rows, total: (countRes.rows[0] as any)?.total || 0 });
});

// ─── POST /api/orgs/:orgId/deployment-logs — record a deployment ───

codeConverter.post('/api/orgs/:orgId/deployment-logs', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const body = await c.req.json() as {
    conversion_id?: string;
    component_name?: string;
    component_type?: string;
    target_crm?: string;
    environment_id?: string;
    environment_name?: string;
    status: string;
    flow_id?: string;
    edit_url?: string;
    run_url?: string;
    error_message?: string;
    deployed_at?: string;
  };

  if (!body.status) return c.json({ error: 'status is required' }, 400);

  const idRes = await query("SELECT lower(hex(randomblob(16))) as id", []);
  const id = (idRes.rows[0] as any).id;

  await query(
    `INSERT INTO deployment_logs
       (id, org_id, user_id, conversion_id, component_name, component_type, target_crm,
        environment_id, environment_name, status, flow_id, edit_url, run_url, error_message, deployed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, orgId, user.id,
      body.conversion_id || null,
      body.component_name || null,
      body.component_type || null,
      body.target_crm || 'dynamics365',
      body.environment_id || null,
      body.environment_name || null,
      body.status,
      body.flow_id || null,
      body.edit_url || null,
      body.run_url || null,
      body.error_message || null,
      body.deployed_at || null,
    ]
  );

  return c.json({ id });
});

// ─── POST /api/orgs/:orgId/deploy-code — deploy converted code to D365 ───
// LWC/Aura → D365 web resource (JScript/HTML)
// Apex/Trigger → manual instructions + download
// Flow → returns manual instructions (use pa-deploy for PA)

codeConverter.post('/api/orgs/:orgId/deploy-code', authMiddleware, async (c) => {
  const user = c.get('user');
  const orgId = c.req.param('orgId');

  if (!(await verifyOrgOwnership(orgId, user.id))) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const body = await c.req.json() as {
    componentName: string;
    componentType: string;
    convertedCode: string;
    conversionId?: string;
    sourceCode?: string;
  };

  if (!body.componentName || !body.componentType || !body.convertedCode) {
    return c.json({ error: 'componentName, componentType, and convertedCode are required' }, 400);
  }

  const { componentName, componentType, convertedCode, conversionId } = body;

  // Get D365 target config
  const orgRes = await query('SELECT target_config FROM salesforce_orgs WHERE id = ?', [orgId]);
  const row = orgRes.rows[0] as any;
  if (!row?.target_config) {
    return c.json({ error: 'D365 is not connected for this org. Go to Settings → Connect D365.' }, 400);
  }

  let d365: any;
  try {
    d365 = JSON.parse(decrypt(row.target_config));
  } catch {
    return c.json({ error: 'Failed to decrypt D365 config' }, 500);
  }

  const { tenantId, clientId, clientSecret, environmentUrl } = d365;
  if (!tenantId || !clientId || !clientSecret || !environmentUrl) {
    return c.json({ error: 'Incomplete D365 credentials. Re-connect D365 in Settings.' }, 400);
  }

  const envUrl = (environmentUrl as string).replace(/\/+$/, '');

  // Helper: log to deployment_logs
  const logDeployment = async (status: string, opts: Record<string, any> = {}): Promise<string> => {
    console.log(`[deploy:logDeployment] called status=${status} orgId=${orgId} userId=${user?.id} componentName=${componentName} componentType=${componentType} conversionId=${conversionId}`);
    try {
      const idRes = await query("SELECT lower(hex(randomblob(16))) as id", []);
      const logId = (idRes.rows[0] as any).id;
      const deployedAt = status === 'success' || status === 'manual' ? new Date().toISOString() : null;
      console.log(`[deploy:logDeployment] inserting id=${logId} status=${status} deployedAt=${deployedAt}`);
      // Try with log_text column first; fall back to without it if the column doesn't exist yet
      try {
        await query(
          `INSERT INTO deployment_logs
             (id, org_id, user_id, conversion_id, component_name, component_type, target_crm,
              status, flow_id, edit_url, error_message, log_text, deployed_at)
           VALUES (?, ?, ?, ?, ?, ?, 'dynamics365', ?, ?, ?, ?, ?, ?)`,
          [
            logId, orgId, user.id, conversionId || null,
            componentName, componentType, status,
            opts.resourceId || null,
            opts.editUrl || null,
            opts.errorMessage || null,
            opts.logText || null,
            deployedAt,
          ]
        );
        console.log(`[deploy:logDeployment] INSERT OK id=${logId}`);
      } catch (innerErr: any) {
        console.warn(`[deploy:logDeployment] INSERT with log_text failed: ${innerErr?.message} — retrying without log_text`);
        // Fallback: insert without log_text (column may not exist on older DB)
        await query(
          `INSERT INTO deployment_logs
             (id, org_id, user_id, conversion_id, component_name, component_type, target_crm,
              status, flow_id, edit_url, error_message, deployed_at)
           VALUES (?, ?, ?, ?, ?, ?, 'dynamics365', ?, ?, ?, ?, ?)`,
          [
            logId, orgId, user.id, conversionId || null,
            componentName, componentType, status,
            opts.resourceId || null,
            opts.editUrl || null,
            opts.errorMessage || null,
            deployedAt,
          ]
        );
        console.log(`[deploy:logDeployment] fallback INSERT OK id=${logId}`);
      }
      return logId;
    } catch (e: any) {
      console.error('[deploy:logDeployment] FATAL — failed to save deployment log:', e?.message, e?.stack);
      return 'log-failed';
    }
  };

  // ── Apex / Trigger → auto-compile C# + register in D365 via AI service ──
  if (componentType === 'apex_class' || componentType === 'trigger') {
    try {
      const deployRes = await fetch(`${AI_SERVICE_URL}/deploy/plugin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          org_id: orgId,
          component_name: componentName,
          component_type: componentType,
          converted_code: convertedCode,
          source_code: body.sourceCode || '',
          d365_cfg: {
            tenantId: tenantId,
            clientId: clientId,
            clientSecret: clientSecret,
            environmentUrl: envUrl,
          },
        }),
        signal: AbortSignal.timeout(5 * 60 * 1000), // 5 min for compile + register
      });

      if (!deployRes.ok) {
        const errText = (await deployRes.text().catch(() => '')) || 'AI service error';
        const logId = await logDeployment('failed', { errorMessage: errText });
        return c.json({ error: errText, logId }, 500);
      }

      const result = await deployRes.json() as any;
      const status = result.success ? 'success' : 'failed';
      const logId = await logDeployment(status, {
        resourceId: result.assemblyId || null,
        errorMessage: result.errors?.join('; ') || null,
        logText: result.logText || null,
      });

      return c.json({
        success: result.success,
        isManual: false,
        logId,
        assemblyId: result.assemblyId,
        stepIds: result.stepIds,
        errors: result.errors,
        logText: result.logText,
        dotnetAvailable: result.dotnetAvailable !== false,
        message: result.success
          ? `Plugin "${componentName}" compiled and registered in D365 (assembly: ${result.assemblyId})`
          : `Deploy failed: ${result.errors?.[0] || 'Unknown error'}`,
      });
    } catch (err: any) {
      // If AI service is down, fall back to manual instructions
      const logId = await logDeployment('manual', { errorMessage: 'AI service unavailable — manual deploy required' });
      return c.json({
        success: true,
        isManual: true,
        logId,
        componentType,
        fallback: true,
        instructions: [
          '1. Copy the converted C# code or download it as a .cs file.',
          '2. Create a new Class Library project in Visual Studio targeting .NET Framework 4.6.2.',
          '3. Add NuGet package: Microsoft.CrmSdk.CoreAssemblies.',
          '4. Paste the code, build the project to produce a .dll.',
          '5. Open the Plug-in Registration Tool (part of D365 SDK).',
          `6. Connect to: ${envUrl}`,
          '7. Register New Assembly → select your .dll.',
          '8. Register New Step for Create/Update/Delete as needed.',
          '9. Publish customizations.',
        ],
        pluginRegistrationUrl: 'https://learn.microsoft.com/en-us/power-apps/developer/data-platform/register-plug-in',
      });
    }
  }

  // ── LWC / Aura → D365 web resource ──
  if (componentType === 'lwc' || componentType === 'aura') {
    try {
      // Get D365 access token
      const tokenRes = await fetch(
        `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: clientId,
            client_secret: clientSecret,
            scope: `${envUrl}/.default`,
          }),
        }
      );
      const tokenData = await tokenRes.json() as any;
      if (!tokenData.access_token) {
        const err = tokenData.error_description || 'D365 auth failed';
        await logDeployment('failed', { errorMessage: err });
        return c.json({ error: err }, 401);
      }

      const token = tokenData.access_token;
      const headers = {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'OData-MaxVersion': '4.0',
        'OData-Version': '4.0',
        Prefer: 'return=representation',
      };

      // Sanitize name: only alphanumeric + underscores, prefix with new_
      const safeName = `new_${componentName.replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase()}`;
      const contentB64 = Buffer.from(convertedCode).toString('base64');
      // webresourcetype: 3=JScript for LWC (JS), 1=HTML for Aura
      const webresourcetype = componentType === 'aura' ? 1 : 3;

      // Check if web resource already exists
      const checkRes = await fetch(
        `${envUrl}/api/data/v9.2/webresourceset?$filter=name eq '${safeName}'&$select=webresourceid,name`,
        { headers }
      );
      const checkData = await checkRes.json() as any;
      const existing = checkData?.value?.[0];

      let resourceId: string;
      let editUrl: string;

      if (existing) {
        // Update existing web resource
        const patchRes = await fetch(
          `${envUrl}/api/data/v9.2/webresourceset(${existing.webresourceid})`,
          {
            method: 'PATCH',
            headers,
            body: JSON.stringify({ content: contentB64, description: `Updated from Gruveon Shift — ${new Date().toISOString()}` }),
          }
        );
        if (!patchRes.ok) {
          const errText = await patchRes.text();
          await logDeployment('failed', { errorMessage: errText.slice(0, 500) });
          return c.json({ error: `D365 update failed: ${patchRes.status} ${errText.slice(0, 200)}` }, 502);
        }
        resourceId = existing.webresourceid;
      } else {
        // Create new web resource
        const createRes = await fetch(
          `${envUrl}/api/data/v9.2/webresourceset`,
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              name: safeName,
              displayname: componentName,
              description: `Converted from Salesforce ${componentType === 'lwc' ? 'LWC' : 'Aura'} — Gruveon Shift`,
              webresourcetype,
              content: contentB64,
            }),
          }
        );
        if (!createRes.ok) {
          const errText = await createRes.text();
          await logDeployment('failed', { errorMessage: errText.slice(0, 500) });
          return c.json({ error: `D365 create failed: ${createRes.status} ${errText.slice(0, 200)}` }, 502);
        }
        const created = await createRes.json() as any;
        resourceId = created?.webresourceid || created?.['@odata.id']?.match(/\(([^)]+)\)/)?.[1] || 'unknown';
      }

      // Publish the web resource
      await fetch(`${envUrl}/api/data/v9.2/PublishXml`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ ParameterXml: `<importexportxml><webresources><webresource>{${resourceId}}</webresource></webresources></importexportxml>` }),
      }).catch(() => {});

      editUrl = `${envUrl}/main.aspx?etn=webresource&id=${resourceId}&pagetype=entityrecord`;
      const logId = await logDeployment('success', { resourceId, editUrl });

      return c.json({
        success: true,
        isManual: false,
        resourceId,
        editUrl,
        resourceName: safeName,
        logId,
        message: `${componentType === 'lwc' ? 'LWC' : 'Aura'} component deployed as D365 web resource "${safeName}"`,
      });
    } catch (err: any) {
      await logDeployment('failed', { errorMessage: err.message });
      return c.json({ error: err.message || 'Deploy failed' }, 500);
    }
  }

  return c.json({ error: `Deploy not supported for component type: ${componentType}` }, 400);
});

// ─── PUT /api/orgs/:orgId/rulebooks/:componentType — update a rulebook ───

codeConverter.put('/api/orgs/:orgId/rulebooks/:componentType', authMiddleware, async (c) => {
  const componentType = c.req.param('componentType');
  const body = await c.req.json() as { title?: string; system_prompt?: string; rules?: string };

  const sets: string[] = ["updated_at = datetime('now')"];
  const params: any[] = [];
  if (body.title !== undefined) { sets.push('title = ?'); params.push(body.title); }
  if (body.system_prompt !== undefined) { sets.push('system_prompt = ?'); params.push(body.system_prompt); }
  if (body.rules !== undefined) { sets.push('rules = ?'); params.push(body.rules); }

  params.push(componentType);
  await query(`UPDATE rulebooks SET ${sets.join(', ')} WHERE component_type = ?`, params);
  return c.json({ success: true });
});

export default codeConverter;
