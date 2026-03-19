import { query, getDb } from './database';
import { decrypt, encrypt } from '../utils/encryption';
import { getOrgCredentials } from './org';

interface SalesforceCredentials {
  instanceUrl: string;
  accessToken: string;
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}

export class SalesforceClient {
  private credentials: SalesforceCredentials;
  private orgId: string;
  private retried = false;

  constructor(orgId: string, credentials: SalesforceCredentials) {
    this.orgId = orgId;
    this.credentials = credentials;
  }

  /**
   * Make authenticated API call to Salesforce
   */
  private async apiCall<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${this.credentials.instanceUrl}${endpoint}`;

    const response = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${this.credentials.accessToken}`,
        'Content-Type': 'application/json',
        ...options.headers,
      },
    });

    if (response.status === 401 && !this.retried) {
      this.retried = true;
      await this.refreshAccessToken();
      return this.apiCall(endpoint, options);
    }

    if (response.status === 401) {
      // Already retried once — session is truly expired and refresh token is invalid too
      await query(
        `UPDATE salesforce_orgs SET connection_status = 'needs_reauth', error_message = $1, updated_at = datetime('now') WHERE id = $2`,
        ['Session expired. Please reconnect your Salesforce org via Settings → Connect Salesforce.', this.orgId]
      ).catch(() => {});
      throw new Error('Session expired. Please reconnect your Salesforce org via Settings → Connect Salesforce.');
    }

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Salesforce API error: ${response.status} - ${error}`);
    }

    // 204 No Content (e.g., PATCH/DELETE returns empty body)
    if (response.status === 204 || response.headers.get('content-length') === '0') {
      return undefined as unknown as T;
    }

    return response.json();
  }

  /**
   * Refresh access token using refresh token and persist to DB.
   * On failure marks the org as needs_reauth so the UI can surface it.
   */
  async refreshAccessToken(): Promise<void> {
    const tokenUrl = `${this.credentials.instanceUrl}/services/oauth2/token`;

    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: this.credentials.refreshToken,
        client_id: this.credentials.clientId,
        client_secret: this.credentials.clientSecret,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      // Mark org as needing reauth so dashboard/UI can alert the user
      await query(
        `UPDATE salesforce_orgs SET connection_status = 'needs_reauth', error_message = $1, updated_at = datetime('now') WHERE id = $2`,
        [`Token refresh failed: ${errText.slice(0, 200)}`, this.orgId]
      ).catch(() => {});
      throw new Error('Failed to refresh access token');
    }

    const tokens = await response.json();
    this.credentials.accessToken = tokens.access_token;
    // Salesforce may also rotate the refresh token — persist it if returned
    if (tokens.refresh_token) {
      this.credentials.refreshToken = tokens.refresh_token;
    }

    // Persist new tokens and mark as connected.
    // NOTE: $2 and $3 carry the same value because pgToSqlite converts each $N occurrence to a
    // separate `?` placeholder — PostgreSQL allows reusing $2 but SQLite does not.
    const newRefreshToken = tokens.refresh_token ? encrypt(tokens.refresh_token) : '';
    await query(
      `UPDATE salesforce_orgs
       SET access_token_encrypted = $1,
           refresh_token_encrypted = CASE WHEN $2 != '' THEN $3 ELSE refresh_token_encrypted END,
           connection_status = 'connected',
           error_message = '',
           updated_at = datetime('now')
       WHERE id = $4`,
      [
        encrypt(tokens.access_token),
        newRefreshToken,   // $2: condition check
        newRefreshToken,   // $3: value when condition is true
        this.orgId,        // $4: WHERE clause
      ]
    );
  }

  /**
   * Get all SObjects (objects)
   */
  async getObjects(): Promise<any[]> {
    const result = await this.apiCall<{ sobjects: any[] }>(
      '/services/data/v59.0/sobjects'
    );
    return result.sobjects;
  }

  /**
   * Get detailed object describe
   */
  async describeObject(objectName: string): Promise<any> {
    return this.apiCall(
      `/services/data/v59.0/sobjects/${objectName}/describe`
    );
  }

  /**
   * Get Apex classes
   */
  async getApexClasses(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, Name, Body, ApiVersion, Status, LengthWithoutComments,
         LastModifiedDate FROM ApexClass WHERE Status = 'Active' AND NamespacePrefix = null`
        )
    );
    return result.records;
  }

  /**
   * Get Apex triggers
   */
  async getApexTriggers(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, Name, Body, ApiVersion, Status, TableEnumOrId,
         LengthWithoutComments, LastModifiedDate FROM ApexTrigger WHERE NamespacePrefix = null`
        )
    );
    return result.records;
  }

  /**
   * Get Flows — broadened query (all statuses), with FlowDefinition fallback
   */
  async getFlows(): Promise<any[]> {
    try {
      const result = await this.apiCall<{ records: any[] }>(
        '/services/data/v59.0/tooling/query?q=' +
          encodeURIComponent(
            `SELECT Id, FullName, MasterLabel, ProcessType, Status,
           TriggerType, LastModifiedDate, Description FROM Flow
           WHERE NamespacePrefix = null AND Status IN ('Active', 'Draft')
           ORDER BY LastModifiedDate DESC`
          )
      );
      console.log(`[salesforce] Flow query returned ${result.records.length} records`);
      return result.records;
    } catch (e: any) {
      console.warn('[salesforce] Flow query failed, trying FlowDefinition fallback:', e.message);
      try {
        const result = await this.apiCall<{ records: any[] }>(
          '/services/data/v59.0/tooling/query?q=' +
            encodeURIComponent(
              `SELECT Id, DeveloperName, MasterLabel, ActiveVersionId,
             LatestVersionId, LastModifiedDate, Description
             FROM FlowDefinition`
            )
        );
        console.log(`[salesforce] FlowDefinition fallback returned ${result.records.length} records`);
        return result.records;
      } catch (e2: any) {
        console.warn('[salesforce] FlowDefinition fallback also failed:', e2.message);
        return [];
      }
    }
  }

  /**
   * Resolve a Flow VERSION ID (starts with 301) from a stored definition/list ID and flow name.
   * Strategy 1: REST FlowDefinitionView by ApiName → ActiveVersionId (most reliable)
   * Strategy 2: Direct Tooling GET on stored ID (works if it's already a version ID)
   * Strategy 3: REST sobjects/FlowDefinitionView by ID → ActiveVersionId
   * Strategy 4: Tooling SOQL Flow WHERE DefinitionId (for old 300... IDs)
   */
  private async resolveFlowVersionId(definitionId: string, name: string): Promise<string | null> {
    // Strategy 1: REST FlowDefinitionView query by ApiName → ActiveVersionId
    if (name) {
      try {
        const q = `SELECT Id, ActiveVersionId, LatestVersionId FROM FlowDefinitionView WHERE ApiName = '${name}'`;
        const data = await this.apiCall<{ records: any[] }>(
          `/services/data/v59.0/query?q=${encodeURIComponent(q)}`
        );
        const rec = data.records?.[0];
        const vid = rec?.ActiveVersionId || rec?.LatestVersionId;
        if (vid) return vid;
      } catch { /* fallthrough */ }
    }

    // Strategy 2: stored ID might already be a Flow version ID (starts with 301)
    try {
      const data = await this.apiCall<any>(`/services/data/v59.0/tooling/sobjects/Flow/${definitionId}`);
      if (data?.Id) return definitionId;
    } catch { /* fallthrough */ }

    // Strategy 3: REST sobjects/FlowDefinitionView by ID → ActiveVersionId
    try {
      const data = await this.apiCall<any>(`/services/data/v59.0/sobjects/FlowDefinitionView/${definitionId}`);
      const vid = data?.ActiveVersionId || data?.LatestVersionId;
      if (vid) return vid;
    } catch { /* fallthrough */ }

    // Strategy 4: Tooling SOQL Flow WHERE DefinitionId
    try {
      const q = `SELECT Id, VersionNumber, Status FROM Flow WHERE DefinitionId = '${definitionId}' ORDER BY VersionNumber DESC LIMIT 1`;
      const data = await this.apiCall<{ records: any[] }>(
        `/services/data/v59.0/tooling/query?q=${encodeURIComponent(q)}`
      );
      const rec = data.records?.[0];
      if (rec?.Id) return rec.Id;
    } catch { /* fallthrough */ }

    return null;
  }

  /**
   * Get full Flow Metadata using the SOQL approach (only way Metadata field is returned).
   * A plain GET on /tooling/sobjects/Flow/{id} returns Metadata: null — must use SOQL.
   */
  async getFlowDefinition(flowId: string, flowName?: string): Promise<any> {
    const versionId = await this.resolveFlowVersionId(flowId, flowName || '');
    if (!versionId) return { Id: flowId, Metadata: null };

    // Primary: SELECT Metadata FROM Flow — must be queried alone in Tooling SOQL
    try {
      const q = `SELECT Metadata FROM Flow WHERE Id = '${versionId}'`;
      const data = await this.apiCall<{ records: any[] }>(
        `/services/data/v59.0/tooling/query?q=${encodeURIComponent(q)}`
      );
      const rec = data.records?.[0];
      if (rec?.Metadata && typeof rec.Metadata === 'object' && Object.keys(rec.Metadata).length > 2) {
        return { Id: versionId, Metadata: rec.Metadata };
      }
    } catch { /* fallthrough */ }

    // Fallback 1: GET with explicit ?fields=Metadata
    try {
      const data = await this.apiCall<any>(`/services/data/v59.0/tooling/sobjects/Flow/${versionId}?fields=Metadata`);
      if (data?.Metadata && typeof data.Metadata === 'object') return data;
    } catch { /* fallthrough */ }

    // Fallback 2: plain GET
    try {
      return await this.apiCall(`/services/data/v59.0/tooling/sobjects/Flow/${versionId}`);
    } catch { /* fallthrough */ }

    return { Id: versionId, Metadata: null };
  }

  /**
   * Get Validation Rules
   */
  async getValidationRules(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, ValidationName, EntityDefinitionId, Active,
         ErrorConditionFormula, ErrorMessage FROM ValidationRule`
        )
    );
    return result.records;
  }

  /**
   * Get Lightning Web Components
   */
  async getLWCComponents(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, DeveloperName, MasterLabel, Description, ApiVersion,
         LastModifiedDate FROM LightningComponentBundle WHERE NamespacePrefix = null`
        )
    );
    return result.records;
  }

  /**
   * Get Aura Components
   */
  async getAuraComponents(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, DeveloperName, MasterLabel, Description, ApiVersion,
         LastModifiedDate FROM AuraDefinitionBundle WHERE NamespacePrefix = null`
        )
    );
    return result.records;
  }
  /**
   * Get LWC Resources (actual source files for each LWC bundle)
   */
  async getLWCResources(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, LightningComponentBundleId, FilePath, Source
         FROM LightningComponentResource`
        )
    );
    return result.records;
  }

  /**
   * Get Aura Definitions (actual source files for each Aura bundle)
   */
  async getAuraDefinitions(): Promise<any[]> {
    const result = await this.apiCall<{ records: any[] }>(
      '/services/data/v59.0/tooling/query?q=' +
        encodeURIComponent(
          `SELECT Id, AuraDefinitionBundleId, DefType, Source, Format
         FROM AuraDefinition`
        )
    );
    return result.records;
  }

  /**
   * Run SOQL query (for syncing record data). Returns records; handles nextRecordsUrl for large result sets.
   */
  async querySoql(soql: string, maxRecords: number = 200): Promise<any[]> {
    const limited = soql.trim().toUpperCase().includes(' LIMIT ')
      ? soql
      : `${soql.trim().replace(/;\s*$/, '')} LIMIT ${maxRecords}`;
    const result = await this.apiCall<{
      records: any[];
      nextRecordsUrl?: string;
      totalSize: number;
    }>('/services/data/v59.0/query?q=' + encodeURIComponent(limited));
    const records = result.records || [];
    let nextUrl = result.nextRecordsUrl;
    while (nextUrl && records.length < maxRecords) {
      const path = nextUrl.startsWith('http') ? new URL(nextUrl).pathname : nextUrl;
      const next = await this.apiCall<{ records: any[]; nextRecordsUrl?: string }>(path);
      records.push(...(next.records || []));
      nextUrl = next.nextRecordsUrl;
      if (!next.records?.length) break;
    }
    return records.slice(0, maxRecords);
  }

  /**
   * Create a record
   */
  async createRecord(objectName: string, data: Record<string, unknown>): Promise<{ id: string }> {
    const result = await this.apiCall<{ id: string }>(
      `/services/data/v59.0/sobjects/${objectName}`,
      { method: 'POST', body: JSON.stringify(data) }
    );
    return result;
  }

  /**
   * Update a record
   */
  async updateRecord(objectName: string, recordId: string, data: Record<string, unknown>): Promise<void> {
    await this.apiCall(
      `/services/data/v59.0/sobjects/${objectName}/${recordId}`,
      { method: 'PATCH', body: JSON.stringify(data) }
    );
  }

  /**
   * Delete a record
   */
  async deleteRecord(objectName: string, recordId: string): Promise<void> {
    await this.apiCall(
      `/services/data/v59.0/sobjects/${objectName}/${recordId}`,
      { method: 'DELETE' }
    );
  }
}

/**
 * Create Salesforce client from org ID
 * Uses getOrgCredentials which has in-memory fallback when DB is unavailable
 */
export async function createSalesforceClient(
  orgId: string
): Promise<SalesforceClient> {
  const creds = await getOrgCredentials(orgId);

  if (!creds) {
    throw new Error('Org not found or missing credentials');
  }

  if (!creds.accessToken || !creds.refreshToken) {
    throw new Error('Org is not yet authorized (missing tokens)');
  }

  return new SalesforceClient(orgId, {
    instanceUrl: creds.instanceUrl,
    accessToken: creds.accessToken,
    refreshToken: creds.refreshToken,
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
  });
}

/**
 * Create a SalesforceClient from a Connector instance (gruveon_connector_instances).
 * Used when org_id is prefixed with "conn:" in the canvas.
 */
export async function createSalesforceClientFromConnector(
  instanceId: string
): Promise<SalesforceClient & { credentialId: string; userId: string }> {
  const db = getDb();

  const inst = db.prepare(
    `SELECT ci.credential_id, ci.user_id,
            gc.encrypted_data, gc.iv, gc.connector_id
     FROM gruveon_connector_instances ci
     JOIN gruveon_credentials gc ON gc.id = ci.credential_id
     WHERE ci.id = ? AND ci.connector_id = 'salesforce'`
  ).get(instanceId) as {
    credential_id: string;
    user_id: string;
    encrypted_data: string;
    iv: string;
    connector_id: string;
  } | undefined;

  if (!inst) throw new Error(`Salesforce connector instance ${instanceId} not found or inactive`);

  const { decryptCredential } = await import('./connectors/credentials');
  const data = await decryptCredential(inst.encrypted_data, inst.iv) as Record<string, unknown>;

  const accessToken = data.accessToken as string;
  const refreshToken = data.refreshToken as string;
  const instanceUrl = (data.instance_url || data.instanceUrl) as string;

  if (!accessToken || !instanceUrl) {
    throw new Error('Connector credential missing accessToken or instance_url — please reconnect');
  }

  // Determine SF token URL (sandbox vs production)
  const isSandbox = instanceUrl.includes('sandbox') || instanceUrl.includes('test.');
  const tokenUrl = isSandbox
    ? 'https://test.salesforce.com/services/oauth2/token'
    : 'https://login.salesforce.com/services/oauth2/token';

  // client_id/secret are stored inside the encrypted credential (set during OAuth)
  const clientId = (data.clientId || data.client_id || process.env.SF_CLIENT_ID || '') as string;
  const clientSecret = (data.clientSecret || data.client_secret || process.env.SF_CLIENT_SECRET || '') as string;

  const client = new SalesforceClient(`conn:${instanceId}`, {
    instanceUrl,
    accessToken,
    refreshToken: refreshToken || '',
    clientId,
    clientSecret,
  });

  // Override refreshAccessToken to use connector's token URL and update gruveon_credentials
  const origRefresh = client.refreshAccessToken.bind(client);
  client.refreshAccessToken = async () => {
    if (!refreshToken) throw new Error('No refresh token available — please reconnect');
    const resp = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      // Don't mark inactive — current access_token may still be valid.
      // The SalesforceClient's retried-401 guard will catch actual expiry at call time.
      console.warn(`[SF connector refresh] Refresh failed for ${instanceId} (token may still be valid): ${errText.slice(0, 150)}`);
      throw new Error(`Connector token refresh failed: ${errText.slice(0, 200)}`);
    }
    const tokens = await resp.json();
    const newData = { ...data, accessToken: tokens.access_token, ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}) };
    const { encryptCredential } = await import('./connectors/credentials');
    const { encrypted, iv } = await encryptCredential(newData);
    db.prepare(`UPDATE gruveon_credentials SET encrypted_data = ?, iv = ?, updated_at = datetime('now') WHERE id = ?`).run(encrypted, iv, inst.credential_id);
    db.prepare(`UPDATE gruveon_connector_instances SET is_active = 1, last_tested_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(instanceId);
    console.log(`[SF token refresh] Connector OK: ${instanceId}`);
  };

  return Object.assign(client, { credentialId: inst.credential_id, userId: inst.user_id });
}

/**
 * Proactively refresh access tokens for all connected Salesforce orgs AND connector instances.
 * Runs as a background job every 45 minutes so tokens never expire.
 */
export async function refreshAllOrgTokens(): Promise<void> {
  // 1. Refresh salesforce_orgs entries
  const result = await query(
    `SELECT id, org_name FROM salesforce_orgs WHERE refresh_token_encrypted IS NOT NULL AND refresh_token_encrypted != ''`
  );
  const orgs = result.rows as { id: string; org_name: string }[];

  // 2. Refresh active connector instances (gruveon_connector_instances with salesforce type)
  const db = getDb();
  const connInstances = db.prepare(
    `SELECT id, name FROM gruveon_connector_instances WHERE connector_id = 'salesforce' AND is_active = 1`
  ).all() as { id: string; name: string }[];

  const total = orgs.length + connInstances.length;
  if (!total) return;
  console.log(`[SF token refresh] Refreshing ${orgs.length} org(s) + ${connInstances.length} connector(s)...`);

  const orgResults = await Promise.allSettled(
    orgs.map(async (org) => {
      const client = await createSalesforceClient(org.id);
      await client.refreshAccessToken();
      console.log(`[SF token refresh] Org OK: ${org.org_name} (${org.id})`);
    })
  );

  const connResults = await Promise.allSettled(
    connInstances.map(async (inst) => {
      const client = await createSalesforceClientFromConnector(inst.id);
      await client.refreshAccessToken();
      console.log(`[SF token refresh] Connector OK: ${inst.name} (${inst.id})`);
    })
  );

  const failed = [...orgResults, ...connResults].filter((r) => r.status === 'rejected');
  if (failed.length) {
    console.warn(`[SF token refresh] ${failed.length} connection(s) need reauth — UI will alert users.`);
  }
}
