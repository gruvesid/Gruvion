/**
 * Wisdom AI: analytics over synced Salesforce data.
 * Natural language → tables, charts, reports (WisdomAI-style).
 * Uses LLM to interpret context and group-by; logs usage org-wise.
 */
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { hasFeature } from '../utils/features';
import { getOrgById } from '../services/org';
import { getDataSyncStatus, getSyncedDataForOrg } from '../services/data-sync';
import { interpretWisdomQuery } from '../services/wisdom-llm';
import { logLLMUsage } from '../services/llm-usage';
import { searchWisdom } from '../services/ai';
import { query } from '../services/database';

const wisdom = new Hono();

// Get synced data summary for an org (for org selector and context)
wisdom.get('/api/wisdom/orgs/:orgId/synced-data', authMiddleware, async (c) => {
  const user = c.get('user');
  if (!hasFeature(user.plan || 'free', user.features, 'wisdom_ai')) {
    return c.json({ error: 'Wisdom AI is not available on your plan' }, 403);
  }
  const orgId = c.req.param('orgId');

  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const syncStatus = await getDataSyncStatus(orgId);
  if (syncStatus?.status !== 'completed') {
    return c.json({
      synced: false,
      status: syncStatus?.status ?? 'pending',
      message: 'Sync database first from the org detail page.',
      objects: [],
    });
  }

  const { objects, relationshipsByObject } = await getSyncedDataForOrg(orgId);
  const objectList = objects.map((o) => ({ apiName: o.apiName, label: o.label, recordCount: o.recordCount }));
  const relationships = objects.flatMap((o) =>
    (relationshipsByObject[o.apiName] || []).map((r) => ({
      fromObject: o.apiName,
      fromField: r.fromField,
      toObject: r.toObject,
      relationshipName: r.relationshipName,
    }))
  );
  return c.json({
    synced: true,
    status: 'completed',
    objects: objectList,
    relationships,
  });
});

// Natural language query over synced data → answer + optional table/chart (LLM-aware)
wisdom.post('/api/wisdom/query', authMiddleware, async (c) => {
  const user = c.get('user');
  if (!hasFeature(user.plan || 'free', user.features, 'wisdom_ai')) {
    return c.json({ error: 'Wisdom AI is not available on your plan' }, 403);
  }
  const body = await c.req.json().catch(() => ({}));
  const { orgId, message, history } = body;

  if (!orgId || !message) {
    return c.json({ error: 'orgId and message are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const { objects, dataByObject, relationshipsByObject } = await getSyncedDataForOrg(orgId);
  if (objects.length === 0) {
    return c.json({
      answer: 'No synced data for this org yet. Please use **Sync Database** on the org detail page to sync Salesforce records first. Then you can ask for tables, charts, and reports here.',
      table: null,
      chartType: null,
    });
  }

  const normalizedHistory = Array.isArray(history)
    ? history
        .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m: any) => ({ role: m.role as 'user' | 'assistant', content: String(m.content).slice(0, 2000) }))
    : [];

  const relationships = objects.flatMap((o) =>
    (relationshipsByObject[o.apiName] || []).map((r) => ({
      fromObject: o.apiName,
      fromField: r.fromField,
      toObject: r.toObject,
    }))
  );

  let matchedObject: string | null = null;
  let chartType: 'table' | 'bar' | 'pie' | 'line' | 'donut' | 'area' = 'table';
  let answer: string | null = null;
  let groupByField: string | null = null;
  let filterNonEmptyField: string | null = null;

  const syncedForLlm = objects.map((o) => ({ apiName: o.apiName, label: o.label, recordCount: o.recordCount }));
  const msg = String(message).toLowerCase();

  // Qdrant: semantic search over Wisdom schema (natural language → object / groupBy)
  const vectorResult = await searchWisdom(orgId, String(message), 3, org.org_name, user.id);
  if (vectorResult.objectApiName && objects.some((o) => o.apiName === vectorResult.objectApiName)) {
    matchedObject = vectorResult.objectApiName;
    const payload = dataByObject[matchedObject];
    const hasField = (key: string) => payload?.records?.[0] && key in payload.records[0];
    if (vectorResult.groupByHint && hasField(vectorResult.groupByHint)) {
      groupByField = vectorResult.groupByHint;
    }
  }

  const interpretResponse = await interpretWisdomQuery(
    user.id,
    syncedForLlm,
    String(message),
    normalizedHistory,
    relationships
  );

  if (interpretResponse) {
    const { result, usage } = interpretResponse;
    matchedObject = result.objectApiName;
    chartType = result.chartType;
    answer = result.answer;
    groupByField = result.groupByField ?? null;
    filterNonEmptyField = result.filterNonEmptyField ?? null;

    await logLLMUsage({
      userId: user.id,
      orgId,
      callType: 'wisdom',
      provider: usage.provider,
      model: usage.model,
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      durationMs: usage.durationMs,
      status: 'success',
      metadata: { message: String(message).slice(0, 200) },
    });
  }

  if (!matchedObject) {
    for (const obj of objects) {
      if (msg.includes(obj.apiName.toLowerCase()) || msg.includes(obj.label.toLowerCase())) {
        matchedObject = obj.apiName;
        break;
      }
    }
    if (!matchedObject) {
      const withRecords = objects.find((o) => o.recordCount > 0);
      matchedObject = (withRecords || objects[0])?.apiName ?? null;
    }
    if (/donut/.test(msg)) chartType = 'donut';
    else if (/pie/.test(msg)) chartType = 'pie';
    else if (/line/.test(msg)) chartType = 'line';
    else if (/area/.test(msg)) chartType = 'area';
    else if (/bar|graph|chart/.test(msg)) chartType = 'bar';
  }

  // Dynamic fallback: "who have X", "with X", "linked to X" → filter to records where relationship field X is non-empty (any object)
  if (!filterNonEmptyField && matchedObject) {
    const rels = relationshipsByObject[matchedObject] || [];
    const objectLabels: Record<string, string> = {};
    for (const o of objects) objectLabels[o.apiName] = (o.label || o.apiName).toLowerCase();
    const msgStr = String(message);
    for (const r of rels) {
      const toApi = (r.toObject || '').toLowerCase();
      const toLabel = (objectLabels[r.toObject] || toApi).toLowerCase();
      const patterns = [
        new RegExp(`(who have|that have|with|linked to|associated with)\\s+(?:an?\\s+)?${toLabel.replace(/\s+/g, '\\s*')}`, 'i'),
        new RegExp(`(who have|that have|with|linked to|associated with)\\s+(?:an?\\s+)?${toApi.replace(/\s+/g, '\\s*')}`, 'i'),
        new RegExp(`(have|with)\\s+(?:an?\\s+)?${toLabel.replace(/\s+/g, '\\s*')}\\b`, 'i'),
        new RegExp(`(have|with)\\s+(?:an?\\s+)?${toApi.replace(/\s+/g, '\\s*')}\\b`, 'i'),
      ];
      if (patterns.some((p) => p.test(msgStr))) {
        filterNonEmptyField = r.fromField;
        if (!answer) {
          const targetName = objectLabels[r.toObject] || r.toObject;
          answer = `${matchedObject} records that are linked to a ${targetName}.`;
        }
        break;
      }
    }
  }

  const payload = dataByObject[matchedObject];
  if (!payload?.records?.length) {
    return c.json({
      answer: answer || `No records found for **${matchedObject}**. You can ask "Show me Account records" or "Contacts per account" after syncing.`,
      table: null,
      chartType: null,
    });
  }

  let records = payload.records as any[];
  const fieldLabels = payload.fieldLabels || {};

  if (filterNonEmptyField && records.length > 0 && records[0] && filterNonEmptyField in records[0]) {
    records = records.filter((r) => {
      const v = r[filterNonEmptyField!];
      return v != null && String(v).trim() !== '';
    });
  }
  if (records.length === 0) {
    return c.json({
      answer: answer || `No **${matchedObject}** records match (e.g. none with ${filterNonEmptyField || 'that filter'}). Try "Show me all ${matchedObject} records" or re-sync data.`,
      table: null,
      chartType: null,
    });
  }

  let columns: { key: string; label: string }[];
  let rows: Record<string, unknown>[];

  if (groupByField && records.some((r) => r[groupByField] != null)) {
    const countByValue: Record<string, number> = {};
    for (const r of records) {
      const val = String(r[groupByField] ?? '(blank)').trim() || '(blank)';
      countByValue[val] = (countByValue[val] || 0) + 1;
    }
    const groupLabel = fieldLabels[groupByField] || groupByField;
    columns = [
      { key: 'name', label: groupLabel },
      { key: 'value', label: 'Count' },
    ];
    rows = Object.entries(countByValue)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => (b.value as number) - (a.value as number))
      .slice(0, 100);
    if (chartType === 'table') chartType = 'bar';
  } else {
    const rawCols = Object.keys(records[0] || {}).filter((k) => !k.startsWith('attributes'));
    const systemFieldKeys = new Set(['CreatedDate', 'LastModifiedDate', 'SystemModstamp', 'IsDeleted', 'Deleted']);
    const systemLabelPattern = /^(created date|last modified date|system modstamp|deleted|delete)$/i;
    const cols = rawCols.filter((k) => {
      if (k === 'Id' || /Id$/.test(k)) return false;
      if (systemFieldKeys.has(k)) return false;
      const label = String(fieldLabels[k] ?? k).trim();
      if (systemLabelPattern.test(label)) return false;
      return true;
    });
    columns = cols.map((key) => ({ key, label: fieldLabels[key] || key }));
    rows = records.slice(0, 100).map((r) => {
      const row: Record<string, unknown> = {};
      cols.forEach((k) => { row[k] = r[k] ?? ''; });
      return row;
    });
  }

  return c.json({
    answer: answer || (groupByField ? `Here are **${rows.length}** groups from **${matchedObject}** (by ${groupByField}).` : `Here are **${records.length}** records from **${matchedObject}** (showing up to 100).`),
    table: { columns, rows },
    chartType,
  });
});

// List saved reports for an org
wisdom.get('/api/wisdom/orgs/:orgId/reports', authMiddleware, async (c) => {
  const user = c.get('user');
  if (!hasFeature(user.plan || 'free', user.features, 'wisdom_ai')) {
    return c.json({ error: 'Wisdom AI is not available on your plan' }, 403);
  }
  const orgId = c.req.param('orgId');

  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const result = await query(
    `SELECT id, title, report_type, config_json, created_at
     FROM wisdom_reports WHERE org_id = $1 AND user_id = $2 ORDER BY created_at DESC`,
    [orgId, user.id]
  );
  const reports = result.rows.map((r: any) => ({
    id: r.id,
    title: r.title,
    reportType: r.report_type,
    config: typeof r.config_json === 'string' ? JSON.parse(r.config_json || '{}') : r.config_json,
    createdAt: r.created_at,
  }));
  return c.json({ reports });
});

// Save a report/dashboard
wisdom.post('/api/wisdom/orgs/:orgId/reports', authMiddleware, async (c) => {
  const user = c.get('user');
  if (!hasFeature(user.plan || 'free', user.features, 'wisdom_ai')) {
    return c.json({ error: 'Wisdom AI is not available on your plan' }, 403);
  }
  const orgId = c.req.param('orgId');
  const body = await c.req.json().catch(() => ({}));
  const { title, reportType, config } = body;

  if (!title || !reportType) {
    return c.json({ error: 'title and reportType are required' }, 400);
  }

  const org = await getOrgById(orgId, user.id);
  if (!org) {
    return c.json({ error: 'Org not found' }, 404);
  }

  const idResult = await query(
    `INSERT INTO wisdom_reports (org_id, user_id, title, report_type, config_json)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [orgId, user.id, title, reportType, JSON.stringify(config || {})]
  );
  const id = (idResult.rows[0] as any)?.id;
  return c.json({ message: 'Report saved', id }, 201);
});

// Delete a saved report
wisdom.delete('/api/wisdom/orgs/:orgId/reports/:reportId', authMiddleware, async (c) => {
  const user = c.get('user');
  if (!hasFeature(user.plan || 'free', user.features, 'wisdom_ai')) {
    return c.json({ error: 'Wisdom AI is not available on your plan' }, 403);
  }
  const orgId = c.req.param('orgId');
  const reportId = c.req.param('reportId');

  const org = await getOrgById(orgId, user.id);
  if (!org) return c.json({ error: 'Org not found' }, 404);

  const result = await query(
    `DELETE FROM wisdom_reports WHERE id = $1 AND org_id = $2 AND user_id = $3 RETURNING id`,
    [reportId, orgId, user.id]
  );
  if (result.rowCount === 0) return c.json({ error: 'Report not found' }, 404);
  return c.json({ message: 'Report deleted' });
});

export default wisdom;
