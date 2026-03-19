import type {
  ConnectorDefinition,
  ConnectorHandler,
  ActionDefinition,
  ConnectorExecuteContext,
  ConnectorActionResult,
} from './types';

export const httpConnectorDefinition: ConnectorDefinition = {
  id: 'http',
  name: 'HTTP / Webhook',
  description: 'Make HTTP requests to any API endpoint or send webhooks',
  version: '1.0.0',
  icon: 'globe',
  category: 'webhook',
  auth: {
    type: 'custom',
    fields: [
      {
        name: 'authType',
        label: 'Authentication Type',
        type: 'select',
        required: true,
        default: 'none',
        options: [
          { value: 'none', label: 'No Authentication' },
          { value: 'bearer', label: 'Bearer Token' },
          { value: 'basic', label: 'Basic Auth' },
          { value: 'api_key', label: 'API Key' },
        ],
      },
      {
        name: 'bearerToken',
        label: 'Bearer Token',
        type: 'password',
        required: false,
        description: 'Token for Bearer authentication',
      },
      {
        name: 'username',
        label: 'Username',
        type: 'string',
        required: false,
        description: 'Username for Basic authentication',
      },
      {
        name: 'password',
        label: 'Password',
        type: 'password',
        required: false,
        description: 'Password for Basic authentication',
      },
      {
        name: 'apiKeyHeader',
        label: 'API Key Header Name',
        type: 'string',
        required: false,
        default: 'X-API-Key',
        description: 'Header name for API key authentication',
      },
      {
        name: 'apiKey',
        label: 'API Key',
        type: 'password',
        required: false,
        description: 'API key value',
      },
    ],
  },
  triggers: [
    {
      id: 'incoming_webhook',
      name: 'Incoming Webhook',
      description: 'Trigger workflow when a webhook is received',
      type: 'webhook',
      configFields: [],
      outputSchema: {
        type: 'object',
        properties: {
          body: { type: 'object' },
          headers: { type: 'object' },
          query: { type: 'object' },
          method: { type: 'string' },
        },
      },
    },
  ],
  actions: [
    {
      id: 'http_request',
      name: 'HTTP Request',
      description: 'Make an HTTP request to any URL',
      inputFields: [
        {
          name: 'url',
          label: 'URL',
          type: 'url',
          required: true,
          placeholder: 'https://api.example.com/endpoint',
        },
        {
          name: 'method',
          label: 'HTTP Method',
          type: 'select',
          required: true,
          default: 'GET',
          options: [
            { value: 'GET', label: 'GET' },
            { value: 'POST', label: 'POST' },
            { value: 'PUT', label: 'PUT' },
            { value: 'PATCH', label: 'PATCH' },
            { value: 'DELETE', label: 'DELETE' },
            { value: 'HEAD', label: 'HEAD' },
            { value: 'OPTIONS', label: 'OPTIONS' },
          ],
        },
        {
          name: 'headers',
          label: 'Headers',
          type: 'json',
          required: false,
          default: {},
          description: 'Additional headers as JSON object',
        },
        {
          name: 'body',
          label: 'Request Body',
          type: 'json',
          required: false,
          description: 'Request body (for POST, PUT, PATCH)',
        },
        {
          name: 'bodyType',
          label: 'Body Content Type',
          type: 'select',
          required: false,
          default: 'json',
          options: [
            { value: 'json', label: 'JSON' },
            { value: 'form', label: 'Form Data' },
            { value: 'raw', label: 'Raw Text' },
          ],
        },
        {
          name: 'timeout',
          label: 'Timeout (ms)',
          type: 'number',
          required: false,
          default: 30000,
          validation: { min: 1000, max: 300000 },
        },
        {
          name: 'followRedirects',
          label: 'Follow Redirects',
          type: 'boolean',
          required: false,
          default: true,
        },
      ],
      outputSchema: {
        type: 'object',
        properties: {
          statusCode: { type: 'number' },
          headers: { type: 'object' },
          body: { type: 'object' },
        },
      },
    },
    {
      id: 'send_webhook',
      name: 'Send Webhook',
      description: 'Send a webhook to a URL with JSON payload',
      inputFields: [
        {
          name: 'url',
          label: 'Webhook URL',
          type: 'url',
          required: true,
          placeholder: 'https://example.com/webhook',
        },
        {
          name: 'payload',
          label: 'Payload',
          type: 'json',
          required: true,
          description: 'JSON payload to send',
        },
        {
          name: 'headers',
          label: 'Additional Headers',
          type: 'json',
          required: false,
          default: {},
        },
      ],
    },
  ],
};

async function executeAction(
  action: ActionDefinition,
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  try {
    if (action.id === 'http_request') {
      return await executeHttpRequest(inputs, context);
    }

    if (action.id === 'send_webhook') {
      return await executeSendWebhook(inputs, context);
    }

    return {
      success: false,
      error: `Unknown action: ${action.id}`,
      executionTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      executionTimeMs: Date.now() - startTime,
    };
  }
}

async function executeHttpRequest(
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  const url = inputs.url as string;
  const method = (inputs.method as string) || 'GET';
  const customHeaders = (inputs.headers as Record<string, string>) || {};
  const body = inputs.body;
  const bodyType = (inputs.bodyType as string) || 'json';
  const timeout = (inputs.timeout as number) || 30000;
  const followRedirects = inputs.followRedirects !== false;

  const headers: Record<string, string> = {
    ...customHeaders,
  };

  const authType = context.credential.data.authType as string;

  if (authType === 'bearer' && context.credential.data.bearerToken) {
    headers['Authorization'] = `Bearer ${context.credential.data.bearerToken}`;
  } else if (authType === 'basic' && context.credential.data.username) {
    const auth = Buffer.from(
      `${context.credential.data.username}:${context.credential.data.password || ''}`
    ).toString('base64');
    headers['Authorization'] = `Basic ${auth}`;
  } else if (authType === 'api_key' && context.credential.data.apiKey) {
    const headerName = (context.credential.data.apiKeyHeader as string) || 'X-API-Key';
    headers[headerName] = context.credential.data.apiKey as string;
  }

  let requestBody: string | FormData | undefined;
  if (body && ['POST', 'PUT', 'PATCH'].includes(method)) {
    if (bodyType === 'json') {
      headers['Content-Type'] = 'application/json';
      requestBody = typeof body === 'string' ? body : JSON.stringify(body);
    } else if (bodyType === 'form') {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      requestBody = new URLSearchParams(body as Record<string, string>).toString();
    } else {
      headers['Content-Type'] = 'text/plain';
      requestBody = String(body);
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: requestBody,
      redirect: followRedirects ? 'follow' : 'manual',
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    let responseBody: unknown;
    const contentType = response.headers.get('content-type') || '';

    if (contentType.includes('application/json')) {
      responseBody = await response.json();
    } else {
      responseBody = await response.text();
    }

    return {
      success: response.ok,
      statusCode: response.status,
      headers: responseHeaders,
      data: {
        statusCode: response.status,
        headers: responseHeaders,
        body: responseBody,
      },
      executionTimeMs: Date.now() - startTime,
    };
  } catch (error) {
    clearTimeout(timeoutId);

    if (error instanceof Error && error.name === 'AbortError') {
      return {
        success: false,
        error: `Request timed out after ${timeout}ms`,
        executionTimeMs: Date.now() - startTime,
      };
    }

    throw error;
  }
}

async function executeSendWebhook(
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  const url = inputs.url as string;
  const payload = inputs.payload;
  const customHeaders = (inputs.headers as Record<string, string>) || {};

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...customHeaders,
  };

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });

  const responseHeaders: Record<string, string> = {};
  response.headers.forEach((value, key) => {
    responseHeaders[key] = value;
  });

  let responseBody: unknown;
  try {
    responseBody = await response.json();
  } catch {
    responseBody = await response.text();
  }

  return {
    success: response.ok,
    statusCode: response.status,
    headers: responseHeaders,
    data: {
      statusCode: response.status,
      body: responseBody,
    },
    executionTimeMs: Date.now() - startTime,
  };
}

async function testConnection(
  context: ConnectorExecuteContext
): Promise<{ success: boolean; error?: string }> {
  return { success: true };
}

export const httpConnector: ConnectorHandler = {
  definition: httpConnectorDefinition,
  executeAction,
  testConnection,
};
