/**
 * Sync Salesforce record data to app database.
 * Preserves object/field API names, labels, and lookup/master-detail relationships
 * so relation reports and dashboards can be generated (e.g. Contact → Account).
 */
import { query } from './database';
import { createSalesforceClient } from './salesforce';
import { getOrgMetadata } from './metadata-extractor';

const MAX_RECORDS_PER_OBJECT = 500;
const MAX_FIELDS_PER_QUERY = 50;

export interface RelationshipInfo {
  fromField: string;
  toObject: string;
  relationshipName: string;
  label?: string;
}

export interface FieldSchema {
  labels: Record<string, string>;
  types?: Record<string, string>;
  relationships?: RelationshipInfo[];
}

/** Flatten Salesforce nested relationship in record (e.g. Account.Name → Account_Name). */
function flattenRecord(record: any): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === 'attributes') continue;
    if (value != null && typeof value === 'object' && !Array.isArray(value) && value.constructor?.name === 'Object') {
      const nested = value as Record<string, unknown>;
      for (const [k, v] of Object.entries(nested)) {
        if (k !== 'attributes') out[`${key}_${k}`] = v;
      }
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface DataSyncStatus {
  status: 'pending' | 'syncing' | 'completed' | 'error';
  lastSyncedAt: string | null;
  errorMessage: string | null;
  objectCount: number;
}

export async function getDataSyncStatus(orgId: string): Promise<DataSyncStatus | null> {
  const result = await query(
    `SELECT status, last_synced_at, error_message, object_count
     FROM org_data_sync WHERE org_id = $1`,
    [orgId]
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    status: row.status,
    lastSyncedAt: row.last_synced_at,
    errorMessage: row.error_message,
    objectCount: row.object_count ?? 0,
  };
}

/** Summary of synced data for an org (for notification email). */
export async function getSyncedRecordSummary(orgId: string): Promise<{ objectCount: number; totalRecords: number }> {
  const result = await query(
    `SELECT COUNT(*) AS object_count, COALESCE(SUM(record_count), 0)::bigint AS total_records
     FROM org_synced_data WHERE org_id = $1`,
    [orgId]
  );
  const row = result.rows[0];
  return {
    objectCount: parseInt(String(row?.object_count ?? 0), 10) || 0,
    totalRecords: parseInt(String(row?.total_records ?? 0), 10) || 0,
  };
}

export async function upsertDataSyncStatus(
  orgId: string,
  data: Partial<DataSyncStatus>
): Promise<void> {
  await query(
    `INSERT INTO org_data_sync (org_id, status, last_synced_at, error_message, object_count, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (org_id) DO UPDATE SET
       status = COALESCE(EXCLUDED.status, org_data_sync.status),
       last_synced_at = COALESCE(EXCLUDED.last_synced_at, org_data_sync.last_synced_at),
       error_message = EXCLUDED.error_message,
       object_count = COALESCE(EXCLUDED.object_count, org_data_sync.object_count),
       updated_at = NOW()`,
    [
      orgId,
      data.status ?? 'pending',
      data.lastSyncedAt ?? null,
      data.errorMessage ?? null,
      data.objectCount ?? 0,
    ]
  );
}

export async function runDataSync(orgId: string): Promise<{ objectCount: number; error?: string }> {
  const client = await createSalesforceClient(orgId);
  const metadata = await getOrgMetadata(orgId);
  if (!metadata?.objects?.length) {
    throw new Error('Extract metadata first. No objects found.');
  }

  await upsertDataSyncStatus(orgId, { status: 'syncing', errorMessage: null });

  const queryableObjects = metadata.objects.filter(
    (o: any) => o.queryable !== false && o.name && !o.name.endsWith('__History') && !o.name.endsWith('__Share')
  );
  const priorityObjects = ['Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'User', 'Task', 'Event'];
  const ordered = [
    ...priorityObjects.filter((name) => queryableObjects.some((o: any) => o.name === name)),
    ...queryableObjects.filter((o: any) => !priorityObjects.includes(o.name)).map((o: any) => o.name),
  ].slice(0, 30);

  const describeCache = new Map<string, any>();
  const getDisplayFieldForObject = async (toObject: string): Promise<string | null> => {
    if (!toObject) return null;
    let desc = describeCache.get(toObject);
    if (!desc) {
      try {
        desc = await client.describeObject(toObject);
        describeCache.set(toObject, desc);
      } catch {
        return null;
      }
    }
    const fields = (desc?.fields || []) as { name: string; type: string }[];
    const hasField = (name: string) => fields.some((ff: any) => ff.name === name);
    if (hasField('Name')) return 'Name';
    if (hasField('Subject')) return 'Subject';
    return 'Id';
  };

  let objectCount = 0;
  try {
    for (const objectName of ordered) {
      try {
        const describe = await client.describeObject(objectName);
        const label = describe?.label || objectName;
        const allFields = (describe?.fields || []).filter(
          (f: any) => f.name && f.type !== 'address' && f.type !== 'location'
        );

        const selectParts: string[] = [];
        const fieldLabels: Record<string, string> = {};
        const fieldTypes: Record<string, string> = {};
        const relationships: RelationshipInfo[] = [];
        const fieldLimit = MAX_FIELDS_PER_QUERY;

        for (const f of allFields) {
          if (selectParts.length >= fieldLimit) break;
          selectParts.push(f.name);
          if (f.label) fieldLabels[f.name] = f.label;
          if (f.type) fieldTypes[f.name] = f.type;

          if (f.type === 'reference' && (f.relationshipName || f.referenceTo?.[0]) && selectParts.length < fieldLimit) {
            const relName = f.relationshipName || f.referenceTo[0];
            const toObject = f.referenceTo?.[0] || relName;
            const displayField = await getDisplayFieldForObject(toObject);
            if (displayField) {
              selectParts.push(`${relName}.${displayField}`);
              fieldLabels[`${f.name}_${displayField}`] = `${f.label || f.name} (${displayField})`;
            }
            relationships.push({
              fromField: f.name,
              toObject,
              relationshipName: relName,
              label: f.label,
            });
          }
        }

        if (selectParts.length === 0) continue;
        const soql = `SELECT ${selectParts.join(', ')} FROM ${objectName}`;
        const rawRecords = await client.querySoql(soql, MAX_RECORDS_PER_OBJECT);
        const records = rawRecords.map((r: any) => flattenRecord(r));

        const fieldSchema: FieldSchema = { labels: fieldLabels, types: fieldTypes, relationships };
        const recordsJson = JSON.stringify(records);
        await query(
          `INSERT INTO org_synced_data (org_id, object_api_name, object_label, field_schema_json, records_json, record_count, synced_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (org_id, object_api_name) DO UPDATE SET
             object_label = EXCLUDED.object_label,
             field_schema_json = EXCLUDED.field_schema_json,
             records_json = EXCLUDED.records_json,
             record_count = EXCLUDED.record_count,
             synced_at = NOW()`,
          [orgId, objectName, label, JSON.stringify(fieldSchema), recordsJson, records.length]
        );
        objectCount++;
      } catch (objErr: any) {
        console.warn(`[data-sync] Skip ${objectName}:`, objErr.message);
      }
    }
    await upsertDataSyncStatus(orgId, {
      status: 'completed',
      lastSyncedAt: new Date().toISOString(),
      errorMessage: null,
      objectCount,
    });
    return { objectCount };
  } catch (err: any) {
    await upsertDataSyncStatus(orgId, {
      status: 'error',
      errorMessage: err.message,
      objectCount,
    });
    return { objectCount, error: err.message };
  }
}

export interface SyncedObjectData {
  records: any[];
  fieldLabels: Record<string, string>;
  relationships?: RelationshipInfo[];
  fieldTypes?: Record<string, string>;
}

export async function getSyncedDataForOrg(orgId: string): Promise<{
  objects: { apiName: string; label: string; recordCount: number }[];
  dataByObject: Record<string, SyncedObjectData>;
  relationshipsByObject: Record<string, RelationshipInfo[]>;
}> {
  const result = await query(
    `SELECT object_api_name, object_label, field_schema_json, records_json, record_count
     FROM org_synced_data WHERE org_id = $1 ORDER BY object_api_name`,
    [orgId]
  );
  const objects: { apiName: string; label: string; recordCount: number }[] = [];
  const dataByObject: Record<string, SyncedObjectData> = {};
  const relationshipsByObject: Record<string, RelationshipInfo[]> = {};

  for (const row of result.rows) {
    objects.push({
      apiName: row.object_api_name,
      label: row.object_label || row.object_api_name,
      recordCount: row.record_count || 0,
    });
    let records: any[] = [];
    try {
      records = typeof row.records_json === 'string' ? JSON.parse(row.records_json) : row.records_json || [];
    } catch { /* ignore */ }

    let fieldLabels: Record<string, string> = {};
    let relationships: RelationshipInfo[] = [];
    let fieldTypes: Record<string, string> = {};
    try {
      const raw = typeof row.field_schema_json === 'string' ? JSON.parse(row.field_schema_json || '{}') : row.field_schema_json || {};
      if (raw.labels) {
        fieldLabels = raw.labels;
        relationships = raw.relationships || [];
        fieldTypes = raw.types || {};
      } else {
        fieldLabels = raw;
      }
    } catch { /* ignore */ }

    dataByObject[row.object_api_name] = { records, fieldLabels, relationships, fieldTypes };
    relationshipsByObject[row.object_api_name] = relationships;
  }
  return { objects, dataByObject, relationshipsByObject };
}
