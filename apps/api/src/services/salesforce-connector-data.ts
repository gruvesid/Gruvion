/**
 * Salesforce data fetching for Connector-based data sources.
 * Used when indexing from a Connector instance (e.g. Sandbox) instead of Shift org_synced_data.
 */
import { getConnectorInstanceWithOrgAccess } from './connectors/index';
import { getCredential } from './connectors/credentials';

const API_VERSION = 'v59.0';
const RECORDS_LIMIT = 2000;

export interface SfObjectInfo {
  object_api_name: string;
  object_label: string;
  record_count: number;
}

async function sfApi(
  method: string,
  endpoint: string,
  accessToken: string,
  instanceUrl: string,
  body?: unknown
): Promise<unknown> {
  const url = `${instanceUrl.replace(/\/$/, '')}/services/data/${API_VERSION}${endpoint}`;
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const errBody = await response.text().catch(() => response.statusText);
    let msg = response.statusText;
    try {
      const parsed = JSON.parse(errBody);
      if (Array.isArray(parsed) && parsed[0]?.message) {
        msg = parsed[0].message;
      } else if (parsed?.message) {
        msg = parsed.message;
      } else if (parsed?.error_description) {
        msg = parsed.error_description;
      }
    } catch { /* use statusText */ }
    console.error(`[sf-connector] ${response.status} ${msg} | ${method} ${endpoint}`);
    throw new Error(`Salesforce API (${response.status}): ${msg}`);
  }
  return response.status === 204 ? {} : response.json();
}

export async function listSalesforceObjectsForConnector(
  instanceId: string,
  userId: string,
  orgId?: string | null
): Promise<SfObjectInfo[]> {
  const instance = await getConnectorInstanceWithOrgAccess(instanceId, userId, orgId);
  if (!instance || instance.connectorId !== 'salesforce') {
    throw new Error('Salesforce connector instance not found');
  }
  const credential = await getCredential(instance.credentialId, instance.userId);
  if (!credential?.data?.accessToken || !credential?.data?.instance_url) {
    throw new Error('Missing or expired Salesforce credentials. Try reconnecting in Connectors.');
  }
  const token = credential.data.accessToken as string;
  const instanceUrl = credential.data.instance_url as string;

  const res = (await sfApi('GET', '/sobjects', token, instanceUrl)) as {
    sobjects?: Array<{
      name: string;
      label: string;
      queryable?: boolean;
      createable?: boolean;
      layoutable?: boolean;
      customSetting?: boolean;
      custom?: boolean;
    }>;
  };

  const PRIORITY_OBJECTS = [
    'Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Task', 'Event',
    'Campaign', 'CampaignMember', 'Contract', 'Order', 'OrderItem',
    'Product2', 'PricebookEntry', 'Quote', 'QuoteLineItem',
    'Asset', 'Solution', 'ServiceContract', 'Entitlement',
  ];

  // Objects that require a WHERE clause filter and can't be bulk-queried
  const FILTER_REQUIRED_OBJECTS = new Set([
    'ContentDocumentLink', 'ContentDistribution', 'ContentVersion',
    'ContentDocument', 'ContentFolderItem', 'ContentFolderMember',
    'ContentWorkspaceDoc', 'FeedItem', 'FeedComment', 'FeedAttachment',
    'EntitySubscription', 'TopicAssignment', 'CollaborationGroupMember',
    'GroupMember', 'CaseComment', 'AttachedContentDocument',
    'CombinedAttachment', 'NoteAndAttachment', 'ActivityHistory',
    'OpenActivity', 'AccountHistory', 'ContactHistory', 'LeadHistory',
    'OpportunityHistory', 'CaseHistory', 'TaskRelation', 'EventRelation',
    'AcceptedEventRelation', 'DeclinedEventRelation', 'UndecidedEventRelation',
    'AccountPartner', 'OpportunityPartner',
  ]);

  const sobjects = (res.sobjects || []).filter((s) => {
    if (!s.queryable) return false;
    if (s.customSetting) return false;
    if (FILTER_REQUIRED_OBJECTS.has(s.name)) return false;
    if (s.custom) return true;
    if (PRIORITY_OBJECTS.includes(s.name)) return true;
    return !!s.layoutable;
  });

  sobjects.sort((a, b) => {
    const ai = PRIORITY_OBJECTS.indexOf(a.name);
    const bi = PRIORITY_OBJECTS.indexOf(b.name);
    if (ai !== -1 && bi !== -1) return ai - bi;
    if (ai !== -1) return -1;
    if (bi !== -1) return 1;
    if (a.custom && !b.custom) return 1;
    if (!a.custom && b.custom) return -1;
    return a.label.localeCompare(b.label);
  });

  return sobjects.map((s) => ({
    object_api_name: s.name,
    object_label: s.label || s.name,
    record_count: 0,
  }));
}

export async function fetchSalesforceRecordsForConnector(
  instanceId: string,
  userId: string,
  objectApiName: string,
  fieldNames?: string[],
  orgId?: string | null
): Promise<{ records: Record<string, unknown>[]; fieldLabels: Record<string, string> }> {
  const instance = await getConnectorInstanceWithOrgAccess(instanceId, userId, orgId);
  if (!instance || instance.connectorId !== 'salesforce') {
    throw new Error('Salesforce connector instance not found');
  }
  const credential = await getCredential(instance.credentialId, instance.userId);
  if (!credential?.data?.accessToken || !credential?.data?.instance_url) {
    throw new Error('Missing or expired Salesforce credentials. Try reconnecting in Connectors.');
  }
  const token = credential.data.accessToken as string;
  const instanceUrl = credential.data.instance_url as string;

  const NON_QUERYABLE_TYPES = new Set([
    'address', 'location', 'complexvalue',
  ]);

  const describeRes = (await sfApi('GET', `/sobjects/${objectApiName}/describe`, token, instanceUrl)) as {
    fields?: Array<{ name: string; label: string; type: string }>;
  };
  const fieldLabels: Record<string, string> = {};
  const queryableFieldNames = new Set<string>();
  for (const f of describeRes.fields || []) {
    fieldLabels[f.name] = f.label || f.name;
    if (!NON_QUERYABLE_TYPES.has(f.type) && f.name !== 'attributes') {
      queryableFieldNames.add(f.name);
    }
  }

  let fields: string[];
  if (fieldNames && fieldNames.length > 0) {
    fields = fieldNames.filter((n) => queryableFieldNames.has(n));
  } else {
    fields = [...queryableFieldNames].slice(0, 80);
  }
  if (fields.length === 0) fields = ['Id', 'Name'].filter((n) => queryableFieldNames.has(n));
  if (fields.length === 0 && queryableFieldNames.size > 0) fields = [[...queryableFieldNames][0]];

  const fieldList = fields.join(', ');
  const soql = `SELECT ${fieldList} FROM ${objectApiName} LIMIT ${RECORDS_LIMIT}`;
  console.log(`[sf-connector] SOQL: ${soql.slice(0, 200)}... (${fields.length} fields)`);

  const queryRes = (await sfApi('GET', `/query?q=${encodeURIComponent(soql)}`, token, instanceUrl)) as {
    records?: Record<string, unknown>[];
  };
  const records = queryRes.records || [];
  return { records, fieldLabels };
}
