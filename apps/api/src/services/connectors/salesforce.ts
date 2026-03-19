import type {
  ConnectorDefinition,
  ConnectorHandler,
  ActionDefinition,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';

export const salesforceConnectorDefinition: ConnectorDefinition = {
  id: 'salesforce',
  name: 'Salesforce',
  description: 'Connect to Salesforce CRM - query records, create leads, update contacts',
  version: '1.0.0',
  icon: 'cloud',
  category: 'crm',
  auth: {
    type: 'oauth2',
    fields: [
      {
        name: 'instanceUrl',
        label: 'Instance URL',
        type: 'url',
        required: false,
        placeholder: 'https://yourorg.salesforce.com',
        description: 'Obtained after OAuth - leave empty',
      },
    ],
    oauth2: {
      authorizationUrl: 'https://login.salesforce.com/services/oauth2/authorize',
      tokenUrl: 'https://login.salesforce.com/services/oauth2/token',
      scopes: ['api', 'refresh_token', 'offline_access'],
      refreshUrl: 'https://login.salesforce.com/services/oauth2/token',
      pkce: true,
    },
  },
  triggers: [
    {
      id: 'record_created',
      name: 'Record Created',
      description: 'Trigger when a new record is created',
      type: 'polling',
      pollingInterval: 60000,
      configFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'select',
          required: true,
          options: [
            { value: 'Lead', label: 'Lead' },
            { value: 'Contact', label: 'Contact' },
            { value: 'Account', label: 'Account' },
            { value: 'Opportunity', label: 'Opportunity' },
            { value: 'Case', label: 'Case' },
            { value: 'Task', label: 'Task' },
          ],
        },
      ],
    },
    {
      id: 'record_updated',
      name: 'Record Updated',
      description: 'Trigger when a record is updated',
      type: 'polling',
      pollingInterval: 60000,
      configFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'select',
          required: true,
          options: [
            { value: 'Lead', label: 'Lead' },
            { value: 'Contact', label: 'Contact' },
            { value: 'Account', label: 'Account' },
            { value: 'Opportunity', label: 'Opportunity' },
            { value: 'Case', label: 'Case' },
          ],
        },
        {
          name: 'fields',
          label: 'Fields to Monitor',
          type: 'string',
          required: false,
          description: 'Comma-separated field names (optional)',
        },
      ],
    },
  ],
  actions: [
    {
      id: 'soql_query',
      name: 'SOQL Query',
      description: 'Execute a SOQL query',
      inputFields: [
        {
          name: 'query',
          label: 'SOQL Query',
          type: 'string',
          required: true,
          placeholder: 'SELECT Id, Name FROM Account LIMIT 10',
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          totalSize: { type: 'number' },
          done: { type: 'boolean' },
          records: { type: 'array' },
        },
      },
    },
    {
      id: 'get_record',
      name: 'Get Record',
      description: 'Get a single record by ID',
      inputFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'select',
          required: true,
          options: [
            { value: 'Lead', label: 'Lead' },
            { value: 'Contact', label: 'Contact' },
            { value: 'Account', label: 'Account' },
            { value: 'Opportunity', label: 'Opportunity' },
            { value: 'Case', label: 'Case' },
            { value: 'Task', label: 'Task' },
            { value: 'Event', label: 'Event' },
            { value: 'User', label: 'User' },
          ],
        },
        {
          name: 'recordId',
          label: 'Record ID',
          type: 'string',
          required: true,
          placeholder: '001XXXXXXXXXXXX',
        },
        {
          name: 'fields',
          label: 'Fields',
          type: 'string',
          required: false,
          description: 'Comma-separated field names (optional)',
        },
      ],
    },
    {
      id: 'create_record',
      name: 'Create Record',
      description: 'Create a new Salesforce record',
      inputFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'select',
          required: true,
          options: [
            { value: 'Lead', label: 'Lead' },
            { value: 'Contact', label: 'Contact' },
            { value: 'Account', label: 'Account' },
            { value: 'Opportunity', label: 'Opportunity' },
            { value: 'Case', label: 'Case' },
            { value: 'Task', label: 'Task' },
            { value: 'Event', label: 'Event' },
          ],
        },
        {
          name: 'data',
          label: 'Record Data',
          type: 'json',
          required: true,
          description: 'JSON object with field values',
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          success: { type: 'boolean' },
        },
      },
    },
    {
      id: 'update_record',
      name: 'Update Record',
      description: 'Update an existing record',
      inputFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'select',
          required: true,
          options: [
            { value: 'Lead', label: 'Lead' },
            { value: 'Contact', label: 'Contact' },
            { value: 'Account', label: 'Account' },
            { value: 'Opportunity', label: 'Opportunity' },
            { value: 'Case', label: 'Case' },
            { value: 'Task', label: 'Task' },
          ],
        },
        {
          name: 'recordId',
          label: 'Record ID',
          type: 'string',
          required: true,
        },
        {
          name: 'data',
          label: 'Update Data',
          type: 'json',
          required: true,
          description: 'JSON object with fields to update',
        },
      ],
    },
    {
      id: 'delete_record',
      name: 'Delete Record',
      description: 'Delete a record',
      inputFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'select',
          required: true,
          options: [
            { value: 'Lead', label: 'Lead' },
            { value: 'Contact', label: 'Contact' },
            { value: 'Account', label: 'Account' },
            { value: 'Opportunity', label: 'Opportunity' },
            { value: 'Case', label: 'Case' },
            { value: 'Task', label: 'Task' },
          ],
        },
        {
          name: 'recordId',
          label: 'Record ID',
          type: 'string',
          required: true,
        },
      ],
    },
    {
      id: 'create_lead',
      name: 'Create Lead',
      description: 'Create a new lead with common fields',
      inputFields: [
        {
          name: 'firstName',
          label: 'First Name',
          type: 'string',
          required: false,
        },
        {
          name: 'lastName',
          label: 'Last Name',
          type: 'string',
          required: true,
        },
        {
          name: 'company',
          label: 'Company',
          type: 'string',
          required: true,
        },
        {
          name: 'email',
          label: 'Email',
          type: 'email',
          required: false,
        },
        {
          name: 'phone',
          label: 'Phone',
          type: 'string',
          required: false,
        },
        {
          name: 'title',
          label: 'Title',
          type: 'string',
          required: false,
        },
        {
          name: 'leadSource',
          label: 'Lead Source',
          type: 'string',
          required: false,
        },
        {
          name: 'description',
          label: 'Description',
          type: 'string',
          required: false,
        },
      ],
    },
    {
      id: 'search_records',
      name: 'Search Records',
      description: 'Search records using SOSL',
      inputFields: [
        {
          name: 'searchTerm',
          label: 'Search Term',
          type: 'string',
          required: true,
        },
        {
          name: 'objectTypes',
          label: 'Object Types',
          type: 'string',
          required: false,
          default: 'Lead,Contact,Account',
          description: 'Comma-separated object types to search',
        },
        {
          name: 'limit',
          label: 'Limit per Object',
          type: 'number',
          required: false,
          default: 10,
          validation: { min: 1, max: 200 },
        },
      ],
    },
    {
      id: 'describe_object',
      name: 'Describe Object',
      description: 'Get metadata about a Salesforce object',
      inputFields: [
        {
          name: 'objectType',
          label: 'Object Type',
          type: 'string',
          required: true,
          placeholder: 'Account',
        },
      ],
    },
  ],
};

const API_VERSION = 'v59.0';

async function salesforceApiCall(
  method: string,
  endpoint: string,
  accessToken: string,
  instanceUrl: string,
  body?: unknown
): Promise<unknown> {
  const url = `${instanceUrl}/services/data/${API_VERSION}${endpoint}`;

  const response = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({ message: response.statusText }));
    const errorMessage = Array.isArray(errorBody)
      ? errorBody.map((e: { message: string }) => e.message).join(', ')
      : errorBody.message || response.statusText;
    throw new Error(`Salesforce API error: ${errorMessage}`);
  }

  if (response.status === 204) {
    return { success: true };
  }

  return response.json();
}

async function executeAction(
  action: ActionDefinition,
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  const accessToken = context.credential.data.accessToken as string;
  const instanceUrl = context.credential.data.instance_url as string;

  if (!accessToken || !instanceUrl) {
    return {
      success: false,
      error: 'Missing access token or instance URL',
      executionTimeMs: Date.now() - startTime,
    };
  }

  try {
    switch (action.id) {
      case 'soql_query':
        return await soqlQuery(inputs, accessToken, instanceUrl, startTime);
      case 'get_record':
        return await getRecord(inputs, accessToken, instanceUrl, startTime);
      case 'create_record':
        return await createRecord(inputs, accessToken, instanceUrl, startTime);
      case 'update_record':
        return await updateRecord(inputs, accessToken, instanceUrl, startTime);
      case 'delete_record':
        return await deleteRecord(inputs, accessToken, instanceUrl, startTime);
      case 'create_lead':
        return await createLead(inputs, accessToken, instanceUrl, startTime);
      case 'search_records':
        return await searchRecords(inputs, accessToken, instanceUrl, startTime);
      case 'describe_object':
        return await describeObject(inputs, accessToken, instanceUrl, startTime);
      default:
        return {
          success: false,
          error: `Unknown action: ${action.id}`,
          executionTimeMs: Date.now() - startTime,
        };
    }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      executionTimeMs: Date.now() - startTime,
    };
  }
}

async function soqlQuery(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const query = encodeURIComponent(inputs.query as string);
  const data = await salesforceApiCall('GET', `/query?q=${query}`, token, instanceUrl);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function getRecord(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const objectType = inputs.objectType as string;
  const recordId = inputs.recordId as string;
  const fields = inputs.fields as string | undefined;

  let endpoint = `/sobjects/${objectType}/${recordId}`;
  if (fields) {
    endpoint += `?fields=${encodeURIComponent(fields)}`;
  }

  const data = await salesforceApiCall('GET', endpoint, token, instanceUrl);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function createRecord(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const objectType = inputs.objectType as string;
  const recordData = inputs.data as Record<string, unknown>;

  const data = await salesforceApiCall(
    'POST',
    `/sobjects/${objectType}`,
    token,
    instanceUrl,
    recordData
  );

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function updateRecord(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const objectType = inputs.objectType as string;
  const recordId = inputs.recordId as string;
  const recordData = inputs.data as Record<string, unknown>;

  await salesforceApiCall(
    'PATCH',
    `/sobjects/${objectType}/${recordId}`,
    token,
    instanceUrl,
    recordData
  );

  return {
    success: true,
    data: { id: recordId, updated: true },
    executionTimeMs: Date.now() - startTime,
  };
}

async function deleteRecord(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const objectType = inputs.objectType as string;
  const recordId = inputs.recordId as string;

  await salesforceApiCall('DELETE', `/sobjects/${objectType}/${recordId}`, token, instanceUrl);

  return {
    success: true,
    data: { id: recordId, deleted: true },
    executionTimeMs: Date.now() - startTime,
  };
}

async function createLead(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const leadData: Record<string, unknown> = {
    LastName: inputs.lastName,
    Company: inputs.company,
  };

  if (inputs.firstName) leadData.FirstName = inputs.firstName;
  if (inputs.email) leadData.Email = inputs.email;
  if (inputs.phone) leadData.Phone = inputs.phone;
  if (inputs.title) leadData.Title = inputs.title;
  if (inputs.leadSource) leadData.LeadSource = inputs.leadSource;
  if (inputs.description) leadData.Description = inputs.description;

  const data = await salesforceApiCall('POST', '/sobjects/Lead', token, instanceUrl, leadData);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function searchRecords(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const searchTerm = inputs.searchTerm as string;
  const objectTypes = ((inputs.objectTypes as string) || 'Lead,Contact,Account')
    .split(',')
    .map((t) => t.trim());
  const limit = (inputs.limit as number) || 10;

  const returning = objectTypes.map((t) => `${t}(Id, Name LIMIT ${limit})`).join(', ');
  const sosl = `FIND {${searchTerm}} IN ALL FIELDS RETURNING ${returning}`;

  const data = await salesforceApiCall('GET', `/search?q=${encodeURIComponent(sosl)}`, token, instanceUrl);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function describeObject(
  inputs: Record<string, unknown>,
  token: string,
  instanceUrl: string,
  startTime: number
): Promise<ConnectorActionResult> {
  const objectType = inputs.objectType as string;

  const data = await salesforceApiCall('GET', `/sobjects/${objectType}/describe`, token, instanceUrl);

  return {
    success: true,
    data,
    executionTimeMs: Date.now() - startTime,
  };
}

async function testConnection(
  context: ConnectorExecuteContext
): Promise<{ success: boolean; error?: string }> {
  const accessToken = context.credential.data.accessToken as string;
  const instanceUrl = context.credential.data.instance_url as string;

  if (!accessToken || !instanceUrl) {
    return { success: false, error: 'Missing access token or instance URL' };
  }

  try {
    await salesforceApiCall('GET', '/sobjects', accessToken, instanceUrl);
    return { success: true };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Connection test failed',
    };
  }
}

export const salesforceConnector: ConnectorHandler = {
  definition: salesforceConnectorDefinition,
  executeAction,
  testConnection,
};
