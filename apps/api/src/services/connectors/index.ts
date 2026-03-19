import type {
  ConnectorDefinition,
  ConnectorHandler,
  ConnectorInstance,
  ConnectorExecuteContext,
  ConnectorActionResult,
  DecryptedCredential,
} from './types';
import { httpConnector } from './http';
import { slackConnector } from './slack';
import { emailConnector } from './email';
import { salesforceConnector } from './salesforce';
import { jiraConnector } from './jira-handler';
import { githubConnector } from './github-handler';
import { googleSheetsConnector } from './google-sheets';
import { notionConnector } from './notion';
import { gmailConnector } from './gmail';
import { outlookConnector } from './outlook';
import { zendeskConnector } from './zendesk';
import { getCredential } from './credentials';
import { getDb } from '../database';
import { randomBytes } from 'crypto';

const builtInConnectors: Map<string, ConnectorHandler> = new Map([
  ['http', httpConnector],
  ['slack', slackConnector],
  ['email', emailConnector],
  ['salesforce', salesforceConnector],
  ['jira', jiraConnector],
  ['github', githubConnector],
  ['google-sheets', googleSheetsConnector],
  ['notion', notionConnector],
  ['gmail', gmailConnector],
  ['outlook', outlookConnector],
  ['zendesk', zendeskConnector],
]);

const customConnectors: Map<string, ConnectorHandler> = new Map();

export function getConnector(connectorId: string): ConnectorHandler | undefined {
  return builtInConnectors.get(connectorId) || customConnectors.get(connectorId);
}

export function getConnectorDefinition(connectorId: string): ConnectorDefinition | undefined {
  const handler = getConnector(connectorId);
  return handler?.definition;
}

export function getAllConnectorDefinitions(): ConnectorDefinition[] {
  const definitions: ConnectorDefinition[] = [];

  for (const handler of builtInConnectors.values()) {
    definitions.push(handler.definition);
  }

  for (const handler of customConnectors.values()) {
    definitions.push(handler.definition);
  }

  return definitions;
}

export function getConnectorsByCategory(category: string): ConnectorDefinition[] {
  return getAllConnectorDefinitions().filter((d) => d.category === category);
}

export function registerCustomConnector(handler: ConnectorHandler): void {
  if (builtInConnectors.has(handler.definition.id)) {
    throw new Error(`Cannot override built-in connector: ${handler.definition.id}`);
  }
  customConnectors.set(handler.definition.id, handler);
}

export function unregisterCustomConnector(connectorId: string): boolean {
  return customConnectors.delete(connectorId);
}

export async function createConnectorInstance(
  connectorId: string,
  userId: string,
  name: string,
  credentialId: string,
  config: Record<string, unknown> = {},
  orgId?: string
): Promise<ConnectorInstance> {
  const connector = getConnector(connectorId);
  if (!connector) {
    throw new Error(`Connector not found: ${connectorId}`);
  }

  const db = getDb();
  const id = randomBytes(16).toString('hex');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO gruveon_connector_instances (id, connector_id, user_id, org_id, name, credential_id, config, is_active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(id, connectorId, userId, orgId || null, name, credentialId, JSON.stringify(config), now, now);

  return {
    id,
    connectorId,
    userId,
    orgId,
    name,
    credentialId,
    config,
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };
}

export async function getConnectorInstance(
  instanceId: string,
  userId: string
): Promise<ConnectorInstance | null> {
  const db = getDb();

  const row = db.prepare(`
    SELECT id, connector_id, user_id, org_id, name, credential_id, config, is_active, last_tested_at, last_used_at, created_at, updated_at
    FROM gruveon_connector_instances
    WHERE id = ? AND user_id = ?
  `).get(instanceId, userId) as {
    id: string;
    connector_id: string;
    user_id: string;
    org_id: string | null;
    name: string;
    credential_id: string;
    config: string;
    is_active: number;
    last_tested_at: string | null;
    last_used_at: string | null;
    created_at: string;
    updated_at: string;
  } | undefined;

  if (!row) return null;

  return {
    id: row.id,
    connectorId: row.connector_id,
    userId: row.user_id,
    orgId: row.org_id || undefined,
    name: row.name,
    credentialId: row.credential_id,
    config: JSON.parse(row.config || '{}'),
    isActive: row.is_active === 1,
    lastTestedAt: row.last_tested_at || undefined,
    lastUsedAt: row.last_used_at || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Get instance if user owns it or instance belongs to user's org. Used for org-shared Data Source access. */
export async function getConnectorInstanceWithOrgAccess(
  instanceId: string,
  userId: string,
  orgId?: string | null
): Promise<ConnectorInstance | null> {
  if (!orgId) return getConnectorInstance(instanceId, userId);
  const db = getDb();
  const row = db.prepare(`
    SELECT id, connector_id, user_id, org_id, name, credential_id, config, is_active, last_tested_at, last_used_at, created_at, updated_at
    FROM gruveon_connector_instances
    WHERE id = ? AND (user_id = ? OR org_id = ?)
  `).get(instanceId, userId, orgId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: row.id as string,
    connectorId: row.connector_id as string,
    userId: row.user_id as string,
    orgId: (row.org_id as string) || undefined,
    name: row.name as string,
    credentialId: row.credential_id as string,
    config: JSON.parse((row.config as string) || '{}'),
    isActive: (row.is_active as number) === 1,
    lastTestedAt: (row.last_tested_at as string) || undefined,
    lastUsedAt: (row.last_used_at as string) || undefined,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

export async function listConnectorInstances(
  userId: string,
  orgId?: string,
  connectorId?: string
): Promise<ConnectorInstance[]> {
  const db = getDb();

  let sql = `
    SELECT id, connector_id, user_id, org_id, name, credential_id, config, is_active, last_tested_at, last_used_at, created_at, updated_at
    FROM gruveon_connector_instances
    WHERE (user_id = ? OR org_id = ?)
  `;
  const params: unknown[] = [userId, orgId || null];

  if (connectorId) {
    sql += ' AND connector_id = ?';
    params.push(connectorId);
  }

  sql += ' ORDER BY created_at DESC';

  const rows = db.prepare(sql).all(...params) as Array<{
    id: string;
    connector_id: string;
    user_id: string;
    org_id: string | null;
    name: string;
    credential_id: string;
    config: string;
    is_active: number;
    last_tested_at: string | null;
    last_used_at: string | null;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((row) => ({
    id: row.id,
    connectorId: row.connector_id,
    userId: row.user_id,
    orgId: row.org_id || undefined,
    name: row.name,
    credentialId: row.credential_id,
    config: JSON.parse(row.config || '{}'),
    isActive: row.is_active === 1,
    lastTestedAt: row.last_tested_at || undefined,
    lastUsedAt: row.last_used_at || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

export async function updateConnectorInstance(
  instanceId: string,
  userId: string,
  updates: { name?: string; config?: Record<string, unknown>; isActive?: boolean }
): Promise<boolean> {
  const db = getDb();
  const now = new Date().toISOString();

  const fields: string[] = ['updated_at = ?'];
  const values: unknown[] = [now];

  if (updates.name !== undefined) {
    fields.push('name = ?');
    values.push(updates.name);
  }

  if (updates.config !== undefined) {
    fields.push('config = ?');
    values.push(JSON.stringify(updates.config));
  }

  if (updates.isActive !== undefined) {
    fields.push('is_active = ?');
    values.push(updates.isActive ? 1 : 0);
  }

  values.push(instanceId, userId);

  const result = db.prepare(`
    UPDATE gruveon_connector_instances
    SET ${fields.join(', ')}
    WHERE id = ? AND user_id = ?
  `).run(...values);

  return result.changes > 0;
}

export async function deleteConnectorInstance(instanceId: string, userId: string): Promise<boolean> {
  const db = getDb();

  const result = db.prepare(`
    DELETE FROM gruveon_connector_instances
    WHERE id = ? AND user_id = ?
  `).run(instanceId, userId);

  return result.changes > 0;
}

export async function executeConnectorAction(
  instanceId: string,
  actionId: string,
  inputs: Record<string, unknown>,
  userId: string
): Promise<ConnectorActionResult> {
  const startTime = Date.now();

  const instance = await getConnectorInstance(instanceId, userId);
  if (!instance) {
    return {
      success: false,
      error: 'Connector instance not found',
      executionTimeMs: Date.now() - startTime,
    };
  }

  if (!instance.isActive) {
    return {
      success: false,
      error: 'Connector instance is not active',
      executionTimeMs: Date.now() - startTime,
    };
  }

  const connector = getConnector(instance.connectorId);
  if (!connector) {
    return {
      success: false,
      error: 'Connector not found',
      executionTimeMs: Date.now() - startTime,
    };
  }

  const action = connector.definition.actions.find((a) => a.id === actionId);
  if (!action) {
    return {
      success: false,
      error: `Action not found: ${actionId}`,
      executionTimeMs: Date.now() - startTime,
    };
  }

  const credential = await getCredential(instance.credentialId, userId);
  if (!credential) {
    return {
      success: false,
      error: 'Credentials not found',
      executionTimeMs: Date.now() - startTime,
    };
  }

  const context: ConnectorExecuteContext = {
    connectorInstance: instance,
    credential,
    userId,
    orgId: instance.orgId,
    executionId: randomBytes(16).toString('hex'),
  };

  const db = getDb();
  db.prepare(`
    UPDATE gruveon_connector_instances
    SET last_used_at = datetime('now')
    WHERE id = ?
  `).run(instanceId);

  return connector.executeAction(action, inputs, context);
}

export async function testConnectorInstance(
  instanceId: string,
  userId: string
): Promise<{ success: boolean; error?: string }> {
  const instance = await getConnectorInstance(instanceId, userId);
  if (!instance) {
    return { success: false, error: 'Connector instance not found' };
  }

  const connector = getConnector(instance.connectorId);
  if (!connector) {
    return { success: false, error: 'Connector not found' };
  }

  if (!connector.testConnection) {
    return { success: true };
  }

  const credential = await getCredential(instance.credentialId, userId);
  if (!credential) {
    return { success: false, error: 'Credentials not found' };
  }

  const context: ConnectorExecuteContext = {
    connectorInstance: instance,
    credential,
    userId,
    orgId: instance.orgId,
    executionId: randomBytes(16).toString('hex'),
  };

  const result = await connector.testConnection(context);

  const db = getDb();
  db.prepare(`
    UPDATE gruveon_connector_instances
    SET last_tested_at = datetime('now')
    WHERE id = ?
  `).run(instanceId);

  return result;
}

export async function migrateLegacyConfigsToConnectors(): Promise<void> {
  // Stub function for backward compatibility - legacy LLM/Vector configs migration
  // was handled in earlier phases. New connector framework uses gruveon_* tables.
  console.log('[connectors] Legacy migration check complete');
}

export * from './types';
export * from './credentials';
export * from './oauth2';
