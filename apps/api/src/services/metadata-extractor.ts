import { SalesforceClient, createSalesforceClient } from './salesforce';
import { query } from './database';
import { indexMetadata } from './ai';
import { updateOrgMetadataStatus, setOrgMetadataErrorIfStillExtracting } from './org';
import crypto from 'crypto';

// In-memory extraction progress for UI (phase label + 0–100)
const extractionProgressStore: Record<string, { phase: string; progress: number }> = {};

export function setExtractionProgress(orgId: string, phase: string, progress: number): void {
  extractionProgressStore[orgId] = { phase, progress };
}

export function getExtractionProgress(orgId: string): { phase: string; progress: number } | null {
  return extractionProgressStore[orgId] ?? null;
}

export function clearExtractionProgress(orgId: string): void {
  delete extractionProgressStore[orgId];
}

interface ExtractedMetadata {
  objects: any[];
  customFields: any[];
  apexClasses: any[];
  apexTriggers: any[];
  flows: any[];
  validationRules: any[];
  lwcComponents: any[];
  auraComponents: any[];
  extractedAt: string;
}

export interface ExtractConfigOptions {
  componentTypes?: {
    objects?: boolean;
    apexClasses?: boolean;
    triggers?: boolean;
    flows?: boolean;
    lwc?: boolean;
    aura?: boolean;
    validationRules?: boolean;
  };
  objectFilter?: {
    mode: 'all' | 'selected';
    selectedObjects?: string[];
  };
}

export class MetadataExtractor {
  private client: SalesforceClient;
  private orgId: string;

  constructor(client: SalesforceClient, orgId: string) {
    this.client = client;
    this.orgId = orgId;
  }

  async extractAll(config?: ExtractConfigOptions): Promise<ExtractedMetadata> {
    console.log(`Starting metadata extraction for org ${this.orgId}`, config ? `(config: ${JSON.stringify(config.componentTypes)})` : '(default: all)');

    // Determine which types to extract (default true if no config or type not specified)
    const t = config?.componentTypes;
    const doObjects        = !t || t.objects        !== false;
    const doApexClasses    = !t || t.apexClasses    !== false;
    const doTriggers       = !t || t.triggers       !== false;
    const doFlows          = !t || t.flows          !== false;
    const doLWC            = !t || t.lwc            !== false;
    const doAura           = !t || t.aura           !== false;
    const doValidation     = !t || t.validationRules !== false;

    const phaseLabel = [
      doObjects && 'objects', doApexClasses && 'Apex', doFlows && 'flows',
      doLWC && 'LWC', doAura && 'Aura',
    ].filter(Boolean).join(', ') || 'selected components';

    try {
      await updateOrgMetadataStatus(this.orgId, 'extracting');
      setExtractionProgress(this.orgId, `Extracting ${phaseLabel}…`, 15);

      // Extract in parallel — skip disabled types; collect any Tooling API failures
      const toolingErrors: string[] = [];
      const catchTooling = (label: string) => (e: any) => {
        const msg = `${label}: ${e.message}`;
        toolingErrors.push(msg);
        console.warn(`[metadata-extractor] Tooling API failed — ${msg}`);
        return [] as any[];
      };

      const [objects, apexClasses, apexTriggers, flows, validationRules, lwcBundles, auraBundles, lwcResources, auraDefinitions] =
        await Promise.all([
          doObjects     ? this.extractObjects(config?.objectFilter) : Promise.resolve([]),
          doApexClasses ? this.client.getApexClasses().catch(catchTooling('Apex classes')) : Promise.resolve([]),
          doTriggers    ? this.client.getApexTriggers().catch(catchTooling('Apex triggers')) : Promise.resolve([]),
          doFlows       ? this.client.getFlows().catch(catchTooling('Flows')) : Promise.resolve([]),
          doValidation  ? this.client.getValidationRules().catch(catchTooling('Validation Rules')) : Promise.resolve([]),
          doLWC         ? this.client.getLWCComponents().catch(catchTooling('LWC bundles')) : Promise.resolve([]),
          doAura        ? this.client.getAuraComponents().catch(catchTooling('Aura bundles')) : Promise.resolve([]),
          doLWC         ? this.client.getLWCResources().catch(catchTooling('LWC resources')) : Promise.resolve([]),
          doAura        ? this.client.getAuraDefinitions().catch(catchTooling('Aura definitions')) : Promise.resolve([]),
        ]);

      setExtractionProgress(this.orgId, 'Processing custom fields & flow definitions…', 55);
      const customFields = this.extractCustomFields(objects);

      // Fetch full flow definitions (contains logic elements)
      const flowDefinitions = doFlows ? await this.fetchFlowDefinitions(flows) : {};

      setExtractionProgress(this.orgId, 'Saving metadata…', 85);
      const metadata: ExtractedMetadata = {
        objects,
        customFields,
        apexClasses: this.normalizeApexClasses(apexClasses),
        apexTriggers: this.normalizeApexTriggers(apexTriggers),
        flows: this.normalizeFlows(flows, flowDefinitions),
        validationRules: this.normalizeValidationRules(validationRules),
        lwcComponents: this.normalizeLWC(lwcBundles, lwcResources),
        auraComponents: this.normalizeAura(auraBundles, auraDefinitions),
        extractedAt: new Date().toISOString(),
      };

      // Save to database
      await this.saveMetadata(metadata);

      // Index in AI service (non-blocking)
      indexMetadata(this.orgId, metadata).catch((e) => {
        console.warn(`[metadata-extractor] AI service indexing failed (non-blocking): ${e.message}`);
      });

      await updateOrgMetadataStatus(this.orgId, 'completed');
      clearExtractionProgress(this.orgId);

      console.log(`Metadata extraction completed for org ${this.orgId}: ${metadata.objects.length} objects, ${metadata.apexClasses.length} apex classes, ${metadata.lwcComponents.length} LWC, ${metadata.auraComponents.length} Aura`);
      if (toolingErrors.length > 0) {
        console.warn(
          `[metadata-extractor] ⚠️  ${toolingErrors.length} Tooling API call(s) failed for org ${this.orgId}.\n` +
          `  This means Apex/Flow/LWC/Aura counts may be 0 due to permission issues, not because the org is empty.\n` +
          `  Ensure the connected user has "API Enabled" and access to the Tooling API in their profile.\n` +
          `  Errors:\n` +
          toolingErrors.map((e) => `    - ${e}`).join('\n')
        );
      }
      return metadata;
    } catch (error: any) {
      console.error(`Metadata extraction failed:`, error);
      clearExtractionProgress(this.orgId);
      await updateOrgMetadataStatus(this.orgId, 'error', error.message);
      throw error;
    }
  }

  private async extractObjects(filter?: ExtractConfigOptions['objectFilter']): Promise<any[]> {
    const allObjects = await this.client.getObjects();

    let importantObjects = allObjects.filter(
      (obj) =>
        obj.queryable &&
        !obj.name.endsWith('__History') &&
        !obj.name.endsWith('__Share') &&
        !obj.name.endsWith('__Feed') &&
        !obj.name.endsWith('__Tag') &&
        !obj.name.startsWith('ContentDocument')
    );

    // Apply object filter when mode is 'selected' and objects are specified
    if (filter?.mode === 'selected' && filter.selectedObjects && filter.selectedObjects.length > 0) {
      const selectedSet = new Set(filter.selectedObjects.map((s) => s.toLowerCase()));
      importantObjects = importantObjects.filter((obj) => selectedSet.has(obj.name.toLowerCase()));
      console.log(`  Object filter applied: extracting ${importantObjects.length} of ${allObjects.length} objects`);
    }

    const batchSize = 10;
    const objects: any[] = [];

    for (let i = 0; i < importantObjects.length; i += batchSize) {
      const batch = importantObjects.slice(i, i + batchSize);
      const describes = await Promise.all(
        batch.map((obj) =>
          this.client.describeObject(obj.name).catch(() => null)
        )
      );

      for (const desc of describes) {
        if (desc) {
          objects.push(this.normalizeObject(desc));
        }
      }

      console.log(
        `  Extracted ${objects.length}/${importantObjects.length} objects...`
      );
    }

    return objects;
  }

  private normalizeObject(obj: any): any {
    return {
      name: obj.name,
      label: obj.label,
      keyPrefix: obj.keyPrefix,
      custom: obj.custom,
      queryable: obj.queryable,
      createable: obj.createable,
      updateable: obj.updateable,
      deletable: obj.deletable,
      fieldCount: obj.fields?.length || 0,
      fields: obj.fields?.map((f: any) => ({
        name: f.name,
        label: f.label,
        type: f.type,
        custom: f.custom,
        required: !f.nillable && !f.defaultedOnCreate,
        unique: f.unique,
        length: f.length,
        precision: f.precision,
        scale: f.scale,
        referenceTo: f.referenceTo,
        relationshipName: f.relationshipName,
        picklistValues: f.picklistValues?.map((p: any) => p.value),
        formula: f.calculatedFormula,
      })),
      childRelationships: obj.childRelationships
        ?.map((r: any) => r.relationshipName)
        .filter(Boolean),
    };
  }

  private extractCustomFields(objects: any[]): any[] {
    const customFields: any[] = [];
    for (const obj of objects) {
      const objCustomFields = (obj.fields || []).filter((f: any) => f.custom);
      for (const field of objCustomFields) {
        customFields.push({
          ...field,
          objectName: obj.name,
          objectLabel: obj.label,
        });
      }
    }
    return customFields;
  }

  private normalizeApexClasses(classes: any[]): any[] {
    return classes.map((cls) => ({
      id: cls.Id,
      name: cls.Name,
      body: cls.Body,
      apiVersion: cls.ApiVersion,
      status: cls.Status,
      lengthWithoutComments: cls.LengthWithoutComments,
      lastModifiedDate: cls.LastModifiedDate,
    }));
  }

  private normalizeApexTriggers(triggers: any[]): any[] {
    return triggers.map((t) => ({
      id: t.Id,
      name: t.Name,
      body: t.Body,
      apiVersion: t.ApiVersion,
      status: t.Status,
      tableEnumOrId: t.TableEnumOrId,
      lengthWithoutComments: t.LengthWithoutComments,
      lastModifiedDate: t.LastModifiedDate,
    }));
  }

  private async fetchFlowDefinitions(flows: any[]): Promise<Record<string, any>> {
    const definitions: Record<string, any> = {};
    const batchSize = 5;

    for (let i = 0; i < flows.length; i += batchSize) {
      const batch = flows.slice(i, i + batchSize);
      const results = await Promise.all(
        batch.map((f) =>
          this.client.getFlowDefinition(f.Id, f.FullName || f.MasterLabel || '').catch((e) => {
            console.warn(`[metadata-extractor] Failed to get flow definition for ${f.Id}: ${e.message}`);
            return null;
          })
        )
      );
      for (let j = 0; j < batch.length; j++) {
        if (results[j]) {
          definitions[batch[j].Id] = results[j];
        }
      }
      console.log(`  Fetched ${Math.min(i + batchSize, flows.length)}/${flows.length} flow definitions...`);
    }

    return definitions;
  }

  private normalizeFlows(flows: any[], definitions: Record<string, any>): any[] {
    return flows.map((f) => {
      const def = definitions[f.Id];
      const metadata = def?.Metadata || null;

      return {
        id: f.Id,
        name: f.FullName || f.DeveloperName || f.MasterLabel || `Flow_${f.Id}`,
        label: f.MasterLabel || f.DeveloperName || f.FullName || `Flow ${f.Id}`,
        processType: f.ProcessType || metadata?.processType,
        status: f.Status || metadata?.status,
        triggerType: f.TriggerType || metadata?.triggerType,
        description: f.Description || metadata?.description,
        lastModifiedDate: f.LastModifiedDate,
        // Full flow logic from Metadata
        definition: metadata ? {
          start: metadata.start || null,
          variables: metadata.variables || [],
          decisions: metadata.decisions || [],
          assignments: metadata.assignments || [],
          recordCreates: metadata.recordCreates || [],
          recordUpdates: metadata.recordUpdates || [],
          recordDeletes: metadata.recordDeletes || [],
          recordLookups: metadata.recordLookups || [],
          actionCalls: metadata.actionCalls || [],
          loops: metadata.loops || [],
          screens: metadata.screens || [],
          subflows: metadata.subflows || [],
          formulas: metadata.formulas || [],
          waits: metadata.waits || [],
          processMetadataValues: metadata.processMetadataValues || [],
        } : null,
      };
    });
  }

  private normalizeValidationRules(rules: any[]): any[] {
    return rules.map((r) => ({
      id: r.Id,
      name: r.ValidationName,
      objectName: r.EntityDefinitionId,
      active: r.Active,
      errorConditionFormula: r.ErrorConditionFormula,
      errorMessage: r.ErrorMessage,
    }));
  }

  private normalizeLWC(bundles: any[], resources: any[]): any[] {
    // Group resources by bundle ID
    const resourcesByBundle: Record<string, any[]> = {};
    for (const res of resources) {
      const bundleId = res.LightningComponentBundleId;
      if (!resourcesByBundle[bundleId]) resourcesByBundle[bundleId] = [];
      resourcesByBundle[bundleId].push({
        filePath: res.FilePath,
        source: res.Source || '',
      });
    }

    return bundles.map((c) => ({
      id: c.Id,
      developerName: c.DeveloperName,
      masterLabel: c.MasterLabel,
      description: c.Description,
      apiVersion: c.ApiVersion,
      lastModifiedDate: c.LastModifiedDate,
      files: resourcesByBundle[c.Id] || [],
    }));
  }

  private normalizeAura(bundles: any[], definitions: any[]): any[] {
    // Group definitions by bundle ID
    const defsByBundle: Record<string, any[]> = {};
    for (const def of definitions) {
      const bundleId = def.AuraDefinitionBundleId;
      if (!defsByBundle[bundleId]) defsByBundle[bundleId] = [];
      defsByBundle[bundleId].push({
        defType: def.DefType,
        format: def.Format,
        source: def.Source || '',
      });
    }

    return bundles.map((c) => ({
      id: c.Id,
      developerName: c.DeveloperName,
      masterLabel: c.MasterLabel,
      description: c.Description,
      apiVersion: c.ApiVersion,
      lastModifiedDate: c.LastModifiedDate,
      files: defsByBundle[c.Id] || [],
    }));
  }

  private async saveMetadata(metadata: ExtractedMetadata): Promise<void> {
    const counts = {
      objectCount: metadata.objects.length,
      fieldCount: metadata.customFields.length,
      apexClassCount: metadata.apexClasses.length,
      triggerCount: metadata.apexTriggers.length,
      flowCount: metadata.flows.length,
      validationRuleCount: metadata.validationRules.length,
      lwcCount: metadata.lwcComponents.length,
      auraCount: metadata.auraComponents.length,
    };

    console.log(`[metadata-extractor] Counts — objects: ${counts.objectCount}, fields: ${counts.fieldCount}, apex: ${counts.apexClassCount}, triggers: ${counts.triggerCount}, flows: ${counts.flowCount}, validationRules: ${counts.validationRuleCount}, lwc: ${counts.lwcCount}, aura: ${counts.auraCount}`);

    // Use UPSERT (ON CONFLICT) — works with both PG and SQLite
    await query('DELETE FROM org_metadata WHERE org_id = $1', [this.orgId]);
    await query(
      `INSERT INTO org_metadata (id, org_id, metadata_json, object_count, field_count, apex_class_count, trigger_count, flow_count, validation_rule_count, lwc_count, aura_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        crypto.randomUUID(),
        this.orgId,
        JSON.stringify(metadata),
        counts.objectCount,
        counts.fieldCount,
        counts.apexClassCount,
        counts.triggerCount,
        counts.flowCount,
        counts.validationRuleCount,
        counts.lwcCount,
        counts.auraCount,
      ]
    );
  }
}

const EXTRACTION_TIMEOUT_MS = 20 * 60 * 1000; // 20 minutes

export async function startMetadataExtraction(orgId: string, config?: ExtractConfigOptions): Promise<void> {
  const client = await createSalesforceClient(orgId);
  const extractor = new MetadataExtractor(client, orgId);

  // Timeout: if still extracting after 20 min, mark as failed so UI can show error
  const timeoutId = setTimeout(async () => {
    const updated = await setOrgMetadataErrorIfStillExtracting(
      orgId,
      'Extraction timed out after 20 minutes. The org may be large or the connection slow. You can try again.'
    );
    if (updated) {
      clearExtractionProgress(orgId);
      console.warn(`[metadata-extractor] Extraction timed out for org ${orgId}`);
    }
  }, EXTRACTION_TIMEOUT_MS);

  // Run in background (fire and forget)
  extractor
    .extractAll(config)
    .then(() => clearTimeout(timeoutId))
    .catch((error) => {
      clearTimeout(timeoutId);
      console.error('Background extraction failed:', error);
    });
}

export async function getOrgMetadata(orgId: string): Promise<any | null> {
  const { rows } = await query(
    'SELECT metadata_json FROM org_metadata WHERE org_id = $1',
    [orgId]
  );
  if (rows.length === 0) return null;
  const json = rows[0].metadata_json;
  if (typeof json !== 'string') return json ?? null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export async function getOrgMetadataCounts(orgId: string) {
  const { rows } = await query(
    'SELECT object_count, field_count, apex_class_count, trigger_count, flow_count, validation_rule_count, lwc_count, aura_count FROM org_metadata WHERE org_id = $1',
    [orgId]
  );
  if (rows.length === 0) return null;
  return rows[0];
}

/**
 * Re-fetches Salesforce flow definitions and patches them into the stored metadata_json.
 * Much faster than a full re-extraction — only re-queries the flow list + bodies instead of all objects.
 * Uses fresh IDs from Salesforce (stored IDs may be stale version IDs) and matches by flow name.
 */
export async function refreshFlowDefinitions(orgId: string): Promise<{ updated: number; failed: number; errors: string[] }> {
  const metadata = await getOrgMetadata(orgId);
  if (!metadata) throw new Error('No metadata found for this org. Please run Extract Metadata first.');

  const storedFlows: any[] = metadata.flows || [];
  if (storedFlows.length === 0) return { updated: 0, failed: 0, errors: [] };

  const client = await createSalesforceClient(orgId);

  // Step 1: Get fresh flow list from Salesforce (IDs change each time a flow is saved/activated)
  console.log('[refresh-flows] Fetching fresh flow list from Salesforce...');
  const freshFlows = await client.getFlows();
  if (!freshFlows.length) {
    return { updated: 0, failed: storedFlows.length, errors: ['Salesforce returned 0 flows — check Tooling API permissions'] };
  }

  // Build name → fresh ID map for matching
  const nameToFreshId: Record<string, string> = {};
  for (const f of freshFlows) {
    const name = f.FullName || f.DeveloperName || f.MasterLabel || '';
    if (name && f.Id) nameToFreshId[name] = f.Id;
  }

  let updated = 0;
  let failed = 0;
  const errors: string[] = [];
  const batchSize = 5;

  // Step 2: Fetch definitions using fresh IDs, batch by batch
  const freshFlowEntries = freshFlows.filter((f: any) => f.Id);
  for (let i = 0; i < freshFlowEntries.length; i += batchSize) {
    const batch = freshFlowEntries.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map((f: any) =>
        client.getFlowDefinition(f.Id, f.FullName || f.MasterLabel || '').catch((e: any) => {
          errors.push(`${f.FullName || f.Id}: ${e.message}`);
          return null;
        })
      )
    );

    for (let j = 0; j < batch.length; j++) {
      const freshFlow = batch[j];
      const def = results[j];
      const flowMeta = def?.Metadata || null;

      // Find matching stored flow by name
      const freshName = freshFlow.FullName || freshFlow.DeveloperName || freshFlow.MasterLabel || '';
      const storedIdx = storedFlows.findIndex(
        (s: any) => s.name === freshName || s.id === freshFlow.Id
      );

      if (storedIdx >= 0 && flowMeta) {
        storedFlows[storedIdx].id = freshFlow.Id; // update stale ID
        storedFlows[storedIdx].processType = freshFlow.ProcessType || flowMeta.processType || storedFlows[storedIdx].processType;
        storedFlows[storedIdx].status = freshFlow.Status || flowMeta.status || storedFlows[storedIdx].status;
        storedFlows[storedIdx].triggerType = freshFlow.TriggerType || flowMeta.triggerType || storedFlows[storedIdx].triggerType;
        storedFlows[storedIdx].lastModifiedDate = freshFlow.LastModifiedDate || storedFlows[storedIdx].lastModifiedDate;
        storedFlows[storedIdx].definition = {
          start: flowMeta.start || null,
          variables: flowMeta.variables || [],
          decisions: flowMeta.decisions || [],
          assignments: flowMeta.assignments || [],
          recordCreates: flowMeta.recordCreates || [],
          recordUpdates: flowMeta.recordUpdates || [],
          recordDeletes: flowMeta.recordDeletes || [],
          recordLookups: flowMeta.recordLookups || [],
          actionCalls: flowMeta.actionCalls || [],
          loops: flowMeta.loops || [],
          screens: flowMeta.screens || [],
          subflows: flowMeta.subflows || [],
          formulas: flowMeta.formulas || [],
          waits: flowMeta.waits || [],
          processMetadataValues: flowMeta.processMetadataValues || [],
        };
        updated++;
      } else if (!flowMeta) {
        failed++;
        if (storedIdx >= 0) errors.push(`${freshName || freshFlow.Id}: Metadata not returned (check Manage Flow permission)`);
      }
    }
    console.log(`[refresh-flows] Processed ${Math.min(i + batchSize, freshFlowEntries.length)}/${freshFlowEntries.length} — updated: ${updated}, failed: ${failed}`);
  }

  // Persist updated metadata back to DB
  const updatedMetadata = { ...metadata, flows: storedFlows };
  await query(
    'UPDATE org_metadata SET metadata_json = $1 WHERE org_id = $2',
    [JSON.stringify(updatedMetadata), orgId]
  );

  return { updated, failed, errors };
}
