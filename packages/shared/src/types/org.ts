export interface SalesforceOrg {
  id: string;
  userId: string;
  orgId: string;
  orgName: string | null;
  instanceUrl: string;
  connectionStatus: 'pending' | 'connected' | 'error' | 'expired';
  metadataStatus: 'pending' | 'extracting' | 'completed' | 'error';
  lastSyncAt: string | null;
  errorMessage: string | null;
  targetCrmId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrgMetadata {
  id: string;
  orgId: string;
  metadataJson: Record<string, unknown>;
  objectCount: number;
  fieldCount: number;
  apexClassCount: number;
  triggerCount: number;
  flowCount: number;
  extractedAt: string;
}

export interface ConnectOrgInput {
  clientId: string;
  clientSecret: string;
  instanceUrl: string;
  targetCrmId?: string;
}
