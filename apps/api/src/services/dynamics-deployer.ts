import { query } from './database';
import { decrypt } from '../utils/encryption';

// ─── Types ───

interface D365Config {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  environmentUrl: string;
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

// ─── Helpers ───

async function getD365Token(config: D365Config): Promise<string> {
  const tokenUrl = `https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`;

  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      scope: `${config.environmentUrl}/.default`,
    }),
  });

  const data = await res.json() as any;
  if (!data.access_token) {
    throw new Error(data.error_description || data.error || 'Azure AD authentication failed');
  }
  return data.access_token;
}

async function getOrgD365Config(orgId: string): Promise<D365Config> {
  const result = await query('SELECT target_config FROM salesforce_orgs WHERE id = $1', [orgId]);
  const row = result.rows[0];
  if (!row?.target_config) throw new Error('No D365 configuration found for this org');

  const config = JSON.parse(decrypt(row.target_config));
  if (!config.tenantId || !config.clientId || !config.clientSecret || !config.environmentUrl) {
    throw new Error('Incomplete D365 configuration');
  }
  return config;
}

function buildAttributePayload(field: DeployField, entitySchemaName: string): Record<string, any> | null {
  const schemaName = field.targetAttribute.charAt(0).toUpperCase() + field.targetAttribute.slice(1);

  // Map D365 type strings to OData attribute metadata
  switch (field.targetType) {
    case 'SingleLine.Text':
    case 'SingleLine.Email':
    case 'SingleLine.Phone':
    case 'SingleLine.URL': {
      const formatMap: Record<string, string> = {
        'SingleLine.Text': 'Text',
        'SingleLine.Email': 'Email',
        'SingleLine.Phone': 'Phone',
        'SingleLine.URL': 'Url',
      };
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.StringAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        MaxLength: field.length || 200,
        FormatName: { Value: formatMap[field.targetType] || 'Text' },
      };
    }

    case 'Multiple Lines of Text':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.MemoAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        MaxLength: field.length || 4000,
      };

    case 'Whole Number':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.IntegerAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        MinValue: -2147483648,
        MaxValue: 2147483647,
      };

    case 'Floating Point Number':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.DoubleAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        Precision: 2,
      };

    case 'Decimal Number':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.DecimalAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        Precision: 2,
      };

    case 'Currency':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.MoneyAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        Precision: 2,
      };

    case 'Two Options':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.BooleanAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        OptionSet: {
          TrueOption: { Value: 1, Label: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: 'Yes', LanguageCode: 1033 }] } },
          FalseOption: { Value: 0, Label: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: 'No', LanguageCode: 1033 }] } },
        },
      };

    case 'Date Only':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        Format: 'DateOnly',
      };

    case 'Date and Time':
      return {
        '@odata.type': 'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata',
        SchemaName: schemaName,
        DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: field.salesforceName, LanguageCode: 1033 }] },
        RequiredLevel: { Value: field.required ? 'ApplicationRequired' : 'None' },
        Format: 'DateAndTime',
      };

    case 'Unique Identifier':
    case 'Lookup':
    case 'Option Set':
    case 'MultiSelect Option Set':
    case 'File':
      // These require special handling (global option sets, relationships, etc.)
      // Skip for automated deployment, return null
      return null;

    default:
      return null;
  }
}

// ─── Main Deploy Function ───

export async function deploySchemaToD365(request: DeployRequest): Promise<DeployResult> {
  const config = await getOrgD365Config(request.orgId);
  const token = await getD365Token(config);
  const baseUrl = `${config.environmentUrl}/api/data/v9.2`;

  const errors: string[] = [];
  const details: FieldDetail[] = [];
  let entityCreated = false;
  let fieldsCreated = 0;
  let fieldsErrored = 0;

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    'OData-MaxVersion': '4.0',
    'OData-Version': '4.0',
    Accept: 'application/json',
  };

  // Step 1: Create entity if custom
  if (request.isCustomEntity) {
    try {
      const entityPayload = {
        SchemaName: request.entitySchemaName,
        DisplayName: {
          '@odata.type': 'Microsoft.Dynamics.CRM.Label',
          LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: request.entityDisplayName, LanguageCode: 1033 }],
        },
        DisplayCollectionName: {
          '@odata.type': 'Microsoft.Dynamics.CRM.Label',
          LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: `${request.entityDisplayName}s`, LanguageCode: 1033 }],
        },
        Description: {
          '@odata.type': 'Microsoft.Dynamics.CRM.Label',
          LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: `Migrated from Salesforce: ${request.entityDisplayName}`, LanguageCode: 1033 }],
        },
        OwnershipType: 'UserOwned',
        HasNotes: true,
        HasActivities: false,
        IsActivity: false,
        PrimaryNameAttribute: `${request.entityLogicalName}name`,
        Attributes: [
          {
            '@odata.type': 'Microsoft.Dynamics.CRM.StringAttributeMetadata',
            SchemaName: `${request.entitySchemaName}Name`,
            IsPrimaryName: true,
            DisplayName: { '@odata.type': 'Microsoft.Dynamics.CRM.Label', LocalizedLabels: [{ '@odata.type': 'Microsoft.Dynamics.CRM.LocalizedLabel', Label: 'Name', LanguageCode: 1033 }] },
            RequiredLevel: { Value: 'ApplicationRequired' },
            MaxLength: 200,
          },
        ],
      };

      const res = await fetch(`${baseUrl}/EntityDefinitions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(entityPayload),
      });

      if (res.ok || res.status === 204) {
        entityCreated = true;
        console.log(`[deploy] Entity ${request.entitySchemaName} created`);
      } else if (res.status === 409) {
        // Already exists, that's fine
        console.log(`[deploy] Entity ${request.entitySchemaName} already exists`);
      } else {
        const errData = await res.json().catch(() => ({})) as any;
        const msg = errData?.error?.message || `Entity creation failed (${res.status})`;
        errors.push(msg);
        console.error(`[deploy] Entity creation error:`, msg);
      }
    } catch (err: any) {
      errors.push(`Entity creation failed: ${err.message}`);
    }
  }

  // Step 2: Create attributes one by one
  for (const field of request.fields) {
    const payload = buildAttributePayload(field, request.entitySchemaName);
    if (!payload) {
      details.push({ field: field.targetAttribute, status: 'skipped', error: `Type ${field.targetType} requires manual configuration` });
      continue;
    }

    try {
      const res = await fetch(
        `${baseUrl}/EntityDefinitions(LogicalName='${request.entityLogicalName}')/Attributes`,
        { method: 'POST', headers, body: JSON.stringify(payload) }
      );

      if (res.ok || res.status === 204) {
        fieldsCreated++;
        details.push({ field: field.targetAttribute, status: 'created' });
      } else if (res.status === 409) {
        // Already exists
        details.push({ field: field.targetAttribute, status: 'created', error: 'Already exists' });
        fieldsCreated++;
      } else {
        const errData = await res.json().catch(() => ({})) as any;
        const msg = errData?.error?.message || `HTTP ${res.status}`;
        fieldsErrored++;
        details.push({ field: field.targetAttribute, status: 'error', error: msg });
      }
    } catch (err: any) {
      fieldsErrored++;
      details.push({ field: field.targetAttribute, status: 'error', error: err.message });
    }
  }

  // Step 3: Publish changes
  try {
    await fetch(`${baseUrl}/PublishAllXml`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    console.log(`[deploy] Published all customizations`);
  } catch (err: any) {
    errors.push(`Publish failed: ${err.message}`);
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
