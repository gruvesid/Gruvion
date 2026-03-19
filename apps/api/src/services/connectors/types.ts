export type AuthType = 'none' | 'api_key' | 'basic' | 'bearer' | 'oauth2' | 'custom';

export type FieldType = 'string' | 'number' | 'boolean' | 'select' | 'password' | 'json' | 'url' | 'email';

export interface ConfigField {
  name: string;
  label: string;
  type: FieldType;
  required: boolean;
  default?: unknown;
  placeholder?: string;
  description?: string;
  options?: Array<{ value: string; label: string }>;
  validation?: {
    pattern?: string;
    min?: number;
    max?: number;
    minLength?: number;
    maxLength?: number;
  };
}

export interface AuthConfig {
  type: AuthType;
  fields: ConfigField[];
  oauth2?: {
    authorizationUrl: string;
    tokenUrl: string;
    scopes: string[];
    refreshUrl?: string;
    pkce?: boolean;
  };
}

export interface TriggerDefinition {
  id: string;
  name: string;
  description: string;
  type: 'webhook' | 'polling' | 'subscription';
  configFields: ConfigField[];
  outputSchema?: Record<string, unknown>;
  pollingInterval?: number;
}

export interface ActionDefinition {
  id: string;
  name: string;
  description: string;
  inputFields: ConfigField[];
  outputSchema?: Record<string, unknown>;
}

export interface ConnectorDefinition {
  id: string;
  name: string;
  description: string;
  version: string;
  icon?: string;
  category: 'communication' | 'crm' | 'storage' | 'database' | 'ai' | 'webhook' | 'email' | 'custom';
  auth: AuthConfig;
  baseUrl?: string;
  triggers: TriggerDefinition[];
  actions: ActionDefinition[];
  metadata?: Record<string, unknown>;
}

export interface ConnectorInstance {
  id: string;
  connectorId: string;
  userId: string;
  orgId?: string;
  name: string;
  credentialId: string;
  config: Record<string, unknown>;
  isActive: boolean;
  lastTestedAt?: string;
  lastUsedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredCredential {
  id: string;
  userId: string;
  orgId?: string;
  connectorId: string;
  name: string;
  authType: AuthType;
  encryptedData: string;
  iv: string;
  accessTokenExpiry?: string;
  refreshTokenExpiry?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DecryptedCredential {
  id: string;
  connectorId: string;
  authType: AuthType;
  data: {
    apiKey?: string;
    username?: string;
    password?: string;
    bearerToken?: string;
    accessToken?: string;
    refreshToken?: string;
    clientId?: string;
    clientSecret?: string;
    [key: string]: unknown;
  };
}

export interface OAuth2TokenResponse {
  access_token: string;
  token_type: string;
  expires_in?: number;
  refresh_token?: string;
  scope?: string;
}

export interface OAuth2State {
  userId: string;
  connectorId: string;
  credentialId: string;
  redirectUri: string;
  codeVerifier?: string;
  expiresAt: number;
  /** Salesforce: 'production' | 'sandbox' - used in callback for token exchange */
  environment?: string;
  /** Per-connection OAuth (e.g. Connect Org style): use for token exchange and store in credential for refresh */
  clientId?: string;
  clientSecret?: string;
  /** Instance URL hint (Salesforce); token response may override */
  instanceUrl?: string;
  /** Credential name when creating new credential from OAuth callback */
  credentialName?: string;
}

export interface ConnectorExecuteContext {
  connectorInstance: ConnectorInstance;
  credential: DecryptedCredential;
  userId: string;
  orgId?: string;
  executionId: string;
}

export interface ConnectorActionResult {
  success: boolean;
  data?: unknown;
  error?: string;
  statusCode?: number;
  headers?: Record<string, string>;
  executionTimeMs: number;
}

export interface ConnectorTriggerPayload {
  triggerId: string;
  connectorInstanceId: string;
  data: unknown;
  timestamp: string;
  headers?: Record<string, string>;
}

export type ConnectorActionHandler = (
  action: ActionDefinition,
  inputs: Record<string, unknown>,
  context: ConnectorExecuteContext
) => Promise<ConnectorActionResult>;

export type ConnectorTriggerHandler = (
  trigger: TriggerDefinition,
  config: Record<string, unknown>,
  context: ConnectorExecuteContext
) => Promise<{ subscriptionId?: string; webhookUrl?: string }>;

export interface ConnectorHandler {
  definition: ConnectorDefinition;
  executeAction: ConnectorActionHandler;
  setupTrigger?: ConnectorTriggerHandler;
  teardownTrigger?: (triggerId: string, context: ConnectorExecuteContext) => Promise<void>;
  testConnection?: (context: ConnectorExecuteContext) => Promise<{ success: boolean; error?: string }>;
}
