import { query } from './database';
import { decrypt, encrypt } from '../utils/encryption';

const ZOHO_DC = process.env.ZOHO_DC || 'in';
const ZOHO_TOKEN_URL = `https://accounts.zoho.${ZOHO_DC}/oauth/v2/token`;

// ─── Types ───

interface ZohoConfig {
  clientId: string;
  clientSecret: string;
  accessToken: string;
  refreshToken: string | null;
  zohoOrgId: string | null;
  apiBase: string;
  tokenType: string;
}

interface DeployField {
  salesforceName: string;
  salesforceType: string;
  targetAttribute: string;
  targetType: string;
  required: boolean;
  length?: number;
}

interface DeployRequest {
  orgId: string;
  entityLogicalName: string;
  entityDisplayName: string;
  entitySchemaName: string;
  isCustomEntity: boolean;
  fields: DeployField[];
}

interface FieldDetail {
  field: string;
  status: 'created' | 'error' | 'skipped';
  error?: string;
}

interface DeployResult {
  success: boolean;
  entityCreated: boolean;
  fieldsCreated: number;
  fieldsErrored: number;
  errors: string[];
  details: FieldDetail[];
}

// ─── Zoho CRM field type mapping (D365 target types → Zoho data_type) ───

function toZohoDataType(targetType: string): string | null {
  switch (targetType) {
    case 'SingleLine.Text':  return 'text';
    case 'SingleLine.Email': return 'email';
    case 'SingleLine.Phone': return 'phone';
    case 'SingleLine.URL':   return 'url';
    case 'Multiple Lines of Text': return 'textarea';
    case 'Whole Number':     return 'integer';
    case 'Floating Point Number': return 'double';
    case 'Decimal Number':   return 'decimal';
    case 'Currency':         return 'currency';
    case 'Two Options':      return 'boolean';
    case 'Date Only':        return 'date';
    case 'Date and Time':    return 'datetime';
    // Complex types that require special handling — skip
    case 'Lookup':
    case 'Option Set':
    case 'MultiSelect Option Set':
    case 'Unique Identifier':
    case 'File':
      return null;
    default:
      return null;
  }
}

// Convert D365-style logical name to Zoho module API name
// e.g. "account" → "Accounts", "custom_entity" → "Custom_Entity"
function toZohoModuleName(entityLogicalName: string): string {
  const standard: Record<string, string> = {
    lead: 'Leads',
    contact: 'Contacts',
    account: 'Accounts',
    opportunity: 'Deals',
    deal: 'Deals',
    case: 'Cases',
    task: 'Tasks',
    activity: 'Activities',
    campaign: 'Campaigns',
    quote: 'Quotes',
    invoice: 'Invoices',
    product: 'Products',
    vendor: 'Vendors',
    pricebook: 'Price_Books',
    solution: 'Solutions',
    event: 'Events',
    call: 'Calls',
  };

  const lower = entityLogicalName.toLowerCase();
  if (standard[lower]) return standard[lower];

  // Custom entity: capitalise each segment
  return entityLogicalName
    .split(/[_\s]+/)
    .map((seg) => seg.charAt(0).toUpperCase() + seg.slice(1))
    .join('_');
}

// ─── Token management ───

async function refreshZohoToken(config: ZohoConfig): Promise<string> {
  if (!config.refreshToken) {
    throw new Error('No refresh token available. Please re-authorize Zoho CRM.');
  }

  const res = await fetch(ZOHO_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
    }),
  });

  const data = await res.json() as any;
  if (!data.access_token) {
    throw new Error(data.error || 'Zoho token refresh failed');
  }

  return data.access_token;
}

async function getZohoToken(config: ZohoConfig, orgId: string): Promise<string> {
  // Try existing access token first by checking if it's plausibly valid (non-empty)
  // Zoho tokens expire in 1 hour but we don't store expiry — always try refresh to be safe
  if (config.refreshToken) {
    try {
      const newToken = await refreshZohoToken(config);

      // Persist the refreshed token back to DB so next call uses it
      const updatedConfig = { ...config, accessToken: newToken };
      const encrypted = encrypt(JSON.stringify(updatedConfig));
      await query(
        `UPDATE salesforce_orgs SET target_config = $1, updated_at = NOW() WHERE id = $2`,
        [encrypted, orgId]
      ).catch(() => {});

      return newToken;
    } catch {
      // Fall through to use the stored token (might still work)
    }
  }

  if (!config.accessToken) {
    throw new Error('No access token available. Please re-authorize Zoho CRM.');
  }

  return config.accessToken;
}

// ─── Config loader ───

async function getZohoConfig(orgId: string): Promise<ZohoConfig> {
  const result = await query('SELECT target_config FROM salesforce_orgs WHERE id = $1', [orgId]);
  const row = result.rows[0];
  if (!row?.target_config) throw new Error('No Zoho configuration found for this org');

  const config = JSON.parse(decrypt(row.target_config));
  if (!config.accessToken && !config.refreshToken) {
    throw new Error('Incomplete Zoho configuration — please re-authorize');
  }
  return config as ZohoConfig;
}

// ─── Module helpers ───

async function getModuleApiName(
  apiBase: string,
  token: string,
  entityLogicalName: string
): Promise<string | null> {
  try {
    const res = await fetch(`${apiBase}/crm/v3/settings/modules`, {
      headers: { Authorization: `Zoho-oauthtoken ${token}` },
    });

    if (!res.ok) return null;

    const data = await res.json() as any;
    const modules: any[] = data.modules || [];

    const guess = toZohoModuleName(entityLogicalName).toLowerCase();
    const found = modules.find(
      (m: any) =>
        m.api_name?.toLowerCase() === guess ||
        m.module_name?.toLowerCase() === guess ||
        m.singular_label?.toLowerCase() === entityLogicalName.toLowerCase()
    );

    return found?.api_name || null;
  } catch {
    return null;
  }
}

async function createCustomModule(
  apiBase: string,
  token: string,
  entityDisplayName: string,
  entityLogicalName: string
): Promise<{ created: boolean; apiName: string }> {
  const apiName = toZohoModuleName(entityLogicalName);
  const pluralLabel = entityDisplayName.endsWith('s') ? entityDisplayName : `${entityDisplayName}s`;

  const payload = {
    modules: [
      {
        singular_label: entityDisplayName,
        plural_label: pluralLabel,
        api_name: apiName,
        module_name: apiName,
        description: `Migrated from Salesforce: ${entityDisplayName}`,
      },
    ],
  };

  const res = await fetch(`${apiBase}/crm/v3/settings/modules`, {
    method: 'POST',
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (res.ok) {
    const data = await res.json() as any;
    const createdApiName = data.modules?.[0]?.details?.api_name || apiName;
    return { created: true, apiName: createdApiName };
  }

  // Check for duplicate (module already exists)
  if (res.status === 400) {
    const data = await res.json().catch(() => ({})) as any;
    const status = data.modules?.[0]?.status;
    const code = data.modules?.[0]?.code;
    if (status === 'error' && code === 'DUPLICATE_DATA') {
      return { created: false, apiName };
    }
  }

  const errData = await res.json().catch(() => ({})) as any;
  throw new Error(errData?.modules?.[0]?.message || errData?.message || `Module creation failed (${res.status})`);
}

// ─── Field helpers ───

async function createZohoField(
  apiBase: string,
  token: string,
  moduleApiName: string,
  field: DeployField
): Promise<FieldDetail> {
  const dataType = toZohoDataType(field.targetType);

  if (!dataType) {
    return {
      field: field.targetAttribute,
      status: 'skipped',
      error: `Type ${field.targetType} requires manual configuration in Zoho`,
    };
  }

  // Zoho API name: alphanumeric + underscores, max 50 chars
  const apiName = field.targetAttribute
    .replace(/[^a-zA-Z0-9_]/g, '_')
    .replace(/^_+|_+$/g, '')
    .substring(0, 50);

  const fieldPayload: Record<string, any> = {
    field_label: field.salesforceName,
    api_name: apiName,
    data_type: dataType,
    required: field.required,
  };

  if (dataType === 'text' || dataType === 'email' || dataType === 'phone' || dataType === 'url') {
    fieldPayload.length = field.length || 255;
  }
  if (dataType === 'textarea') {
    fieldPayload.length = field.length || 2000;
  }
  if (dataType === 'decimal' || dataType === 'double' || dataType === 'currency') {
    fieldPayload.decimal_place = 2;
  }

  try {
    const res = await fetch(`${apiBase}/crm/v3/settings/fields?module=${encodeURIComponent(moduleApiName)}`, {
      method: 'POST',
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ fields: [fieldPayload] }),
    });

    const data = await res.json() as any;

    if (res.ok) {
      const fieldStatus = data.fields?.[0]?.status;
      const fieldCode = data.fields?.[0]?.code;

      if (fieldStatus === 'error') {
        if (fieldCode === 'DUPLICATE_DATA') {
          return { field: field.targetAttribute, status: 'created', error: 'Already exists' };
        }
        return {
          field: field.targetAttribute,
          status: 'error',
          error: data.fields?.[0]?.message || 'Field creation failed',
        };
      }

      return { field: field.targetAttribute, status: 'created' };
    }

    if (res.status === 400) {
      const code = data.fields?.[0]?.code || data.code;
      if (code === 'DUPLICATE_DATA') {
        return { field: field.targetAttribute, status: 'created', error: 'Already exists' };
      }
    }

    const errMsg = data.fields?.[0]?.message || data.message || `HTTP ${res.status}`;
    return { field: field.targetAttribute, status: 'error', error: errMsg };
  } catch (err: any) {
    return { field: field.targetAttribute, status: 'error', error: err.message };
  }
}

// ─── Main Deploy Function ───

export async function deploySchemaToZoho(request: DeployRequest): Promise<DeployResult> {
  const config = await getZohoConfig(request.orgId);
  const token = await getZohoToken(config, request.orgId);
  const apiBase = config.apiBase || `https://www.zohoapis.${ZOHO_DC}`;

  const errors: string[] = [];
  const details: FieldDetail[] = [];
  let entityCreated = false;
  let fieldsCreated = 0;
  let fieldsErrored = 0;

  // Step 1: Resolve module API name
  let moduleApiName = await getModuleApiName(apiBase, token, request.entityLogicalName);

  if (!moduleApiName) {
    if (request.isCustomEntity) {
      // Try to create the custom module
      try {
        const result = await createCustomModule(
          apiBase,
          token,
          request.entityDisplayName,
          request.entityLogicalName
        );
        moduleApiName = result.apiName;
        entityCreated = result.created;
        console.log(`[zoho-deploy] Module ${moduleApiName} ${result.created ? 'created' : 'already exists'}`);
      } catch (err: any) {
        errors.push(`Module creation failed: ${err.message}`);
        // Use guessed name and continue — fields may still work if module exists
        moduleApiName = toZohoModuleName(request.entityLogicalName);
      }
    } else {
      // Standard module not found — use guessed name anyway
      moduleApiName = toZohoModuleName(request.entityLogicalName);
      console.warn(`[zoho-deploy] Module "${moduleApiName}" not found in Zoho — attempting to add fields anyway`);
    }
  }

  // Step 2: Create fields one by one
  for (const field of request.fields) {
    const detail = await createZohoField(apiBase, token, moduleApiName, field);
    details.push(detail);

    if (detail.status === 'created') {
      fieldsCreated++;
    } else if (detail.status === 'error') {
      fieldsErrored++;
    }
  }

  return {
    success: errors.length === 0 && fieldsErrored === 0,
    entityCreated,
    fieldsCreated,
    fieldsErrored,
    errors,
    details,
  };
}
