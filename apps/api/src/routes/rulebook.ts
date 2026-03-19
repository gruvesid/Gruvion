import { Hono } from 'hono';
import { randomUUID } from 'crypto';
import { authMiddleware } from '../middleware/auth';
import { query } from '../services/database';

const rulebook = new Hono();

// ---------------------------------------------------------------------------
// Schema migration — runs once on module load
// ---------------------------------------------------------------------------
(async () => {
  try {
    // Rulebooks table
    await query(`
      CREATE TABLE IF NOT EXISTS rulebooks (
        id TEXT PRIMARY KEY,
        component_type TEXT UNIQUE NOT NULL,
        title TEXT NOT NULL,
        system_prompt TEXT NOT NULL DEFAULT '',
        rules TEXT NOT NULL DEFAULT '',
        is_default INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT DEFAULT (datetime('now'))
      )
    `);
    // Add is_default column if it doesn't exist (migration for existing installs)
    try {
      await query(`ALTER TABLE rulebooks ADD COLUMN is_default INTEGER NOT NULL DEFAULT 0`);
    } catch { /* already exists */ }

    // LLM routing table
    await query(`
      CREATE TABLE IF NOT EXISTS llm_routing (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        task_type TEXT NOT NULL,
        llm_config_id TEXT,
        updated_at TEXT DEFAULT (datetime('now')),
        UNIQUE(user_id, task_type)
      )
    `);

    // LLM fix-loop table
    await query(`
      CREATE TABLE IF NOT EXISTS llm_fix_loop (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL UNIQUE,
        max_retries INTEGER NOT NULL DEFAULT 3,
        escalate_after INTEGER NOT NULL DEFAULT 2,
        escalation_config_id TEXT,
        updated_at TEXT DEFAULT (datetime('now'))
      )
    `);

    console.log('[rulebook] Tables ready');
    await seedDefaultRulebooks();
  } catch (err) {
    console.error('[rulebook] Schema init error:', (err as Error).message);
  }
})();

// ---------------------------------------------------------------------------
// Default rulebook definitions
// ---------------------------------------------------------------------------
const DEFAULT_RULEBOOKS: Array<{
  component_type: string;
  title: string;
  system_prompt: string;
  rules: string;
  is_default: number;
}> = [
  {
    component_type: 'apex_class',
    title: 'Apex Class → C# IPlugin / Service Class',
    is_default: 1,
    system_prompt:
      'You are an expert Salesforce to Microsoft Dynamics 365 migration engineer. ' +
      'Convert Salesforce Apex classes to idiomatic C# for Dynamics 365 / Dataverse. ' +
      'Use IPlugin for business logic, standalone service classes for utilities. ' +
      'Always produce complete, compilable C# with XML doc comments.',
    rules:
      'MANDATORY CONVERSION RULES — APEX CLASS → C# IPlugin / SERVICE CLASS\n' +
      '\n' +
      '1. USINGS (always include):\n' +
      '   using System;\n' +
      '   using System.Collections.Generic;\n' +
      '   using Microsoft.Xrm.Sdk;\n' +
      '   using Microsoft.Xrm.Sdk.Query;\n' +
      '   using Microsoft.Xrm.Sdk.Messages;\n' +
      '\n' +
      '2. CLASS STRUCTURE:\n' +
      '   - Do NOT wrap code in a namespace block\n' +
      '   - Implement IPlugin: public class {ClassName} : IPlugin\n' +
      '   - Single method: public void Execute(IServiceProvider serviceProvider)\n' +
      '   - Extract IPluginExecutionContext, IOrganizationServiceFactory, IOrganizationService, ITracingService\n' +
      '\n' +
      '3. RECURSION GUARD (mandatory first line in Execute):\n' +
      '   if (context.Depth > 1) return;\n' +
      '\n' +
      '4. FIELD ACCESS — always guard with Contains():\n' +
      '   if (entity.Contains("field_name")) { var val = entity["field_name"]; }\n' +
      '\n' +
      '5. QUERY EXPRESSION:\n' +
      '   - Convert SOQL to QueryExpression with ColumnSet and FilterExpression\n' +
      '   - Use Criteria.AddCondition() for WHERE clauses\n' +
      '   - Use LinkEntity for SOQL JOIN / relationship queries\n' +
      '\n' +
      '6. DATA TYPES:\n' +
      '   - Picklist / OptionSet fields → OptionSetValue (int code from field mapping)\n' +
      '   - Lookup / Reference fields  → EntityReference("entity_logical_name", Guid)\n' +
      '   - Currency fields            → Money(decimal)\n' +
      '   - DateTime                  → DateTime (UTC)\n' +
      '\n' +
      '7. DML OPERATIONS:\n' +
      '   - insert → service.Create(entity)\n' +
      '   - update → service.Update(entity)\n' +
      '   - delete → service.Delete(logicalName, id)\n' +
      '   - upsert → UpsertRequest\n' +
      '\n' +
      '8. FIELD NAMES — use Dataverse_Column from the field mapping JSON:\n' +
      '   - Custom fields: use Dataverse_Column exactly as provided\n' +
      '   - Standard D365 SDK lookup fields: parentcustomerid, ownerid, regardingobjectid, etc.\n' +
      '   - NEVER use Salesforce API names (e.g. Account__c, Contact__r)\n' +
      '\n' +
      '9. ERROR HANDLING:\n' +
      '   - Use InvalidPluginExecutionException for validation failures shown to user\n' +
      '   - Use ITracingService.Trace() for diagnostic logging\n' +
      '\n' +
      '10. END WITH migration notes section listing any manual steps required.',
  },
  {
    component_type: 'apex_trigger',
    title: 'Apex Trigger → C# IPlugin (Pre/PostOperation)',
    is_default: 1,
    system_prompt:
      'You are an expert Salesforce to Microsoft Dynamics 365 migration engineer. ' +
      'Convert Salesforce Apex triggers to C# IPlugin implementations registered ' +
      'as Pre/PostOperation event handlers on Dynamics 365 / Dataverse entities. ' +
      'Produce complete, compilable C# with XML doc comments.',
    rules:
      'MANDATORY CONVERSION RULES — APEX TRIGGER → C# IPlugin\n' +
      '\n' +
      '1. USINGS:\n' +
      '   using System;\n' +
      '   using System.Collections.Generic;\n' +
      '   using Microsoft.Xrm.Sdk;\n' +
      '   using Microsoft.Xrm.Sdk.Query;\n' +
      '   using Microsoft.Xrm.Sdk.Messages;\n' +
      '\n' +
      '2. TRIGGER → STAGE MAPPING:\n' +
      '   before insert / before update → Stage = 20 (Pre-Operation)\n' +
      '   after insert / after update   → Stage = 40 (Post-Operation)\n' +
      '   before delete                 → Stage = 20\n' +
      '   after delete                  → Stage = 40\n' +
      '\n' +
      '3. TARGET ENTITY:\n' +
      '   var target = (Entity)context.InputParameters["Target"];\n' +
      '\n' +
      '4. PRE/POST IMAGES:\n' +
      '   var preImage  = context.PreEntityImages.Contains("PreImage")  ? context.PreEntityImages["PreImage"]  : null;\n' +
      '   var postImage = context.PostEntityImages.Contains("PostImage") ? context.PostEntityImages["PostImage"] : null;\n' +
      '\n' +
      '5. RECURSION GUARD (mandatory):\n' +
      '   if (context.Depth > 1) return;\n' +
      '\n' +
      '6. FIELD ACCESS — always guard with Contains():\n' +
      '   if (target.Contains("field_name")) { ... }\n' +
      '\n' +
      '7. STANDARD D365 LOOKUP ATTRIBUTE NAMES (use SDK names, NOT field mapping names):\n' +
      '   Contact → Account parent  : "parentcustomerid"\n' +
      '   Account → parent account  : "parentaccountid"\n' +
      '   Any → owner               : "ownerid"\n' +
      '   Activity → regarding      : "regardingobjectid"\n' +
      '   Opportunity → Account     : "customerid"\n' +
      '\n' +
      '8. CUSTOM FIELD NAMES — use Dataverse_Column from field mapping JSON:\n' +
      '   - All custom / migrated fields must use Dataverse_Column exactly\n' +
      '   - NEVER use Salesforce API names (e.g. Custom_Field__c)\n' +
      '\n' +
      '9. PICKLIST / OPTIONSET FIELDS:\n' +
      '   - Use OptionSetValue with the integer DY_picklist code from picklist mapping\n' +
      '   - Example: entity["new_status"] = new OptionSetValue(100000000);\n' +
      '\n' +
      '10. DML → SDK CALLS:\n' +
      '    insert → service.Create(entity)\n' +
      '    update → service.Update(entity)\n' +
      '    delete → service.Delete(logicalName, id)\n' +
      '\n' +
      '11. TRIGGER CONTEXT CHECKS:\n' +
      '    Trigger.isInsert → context.MessageName == "Create"\n' +
      '    Trigger.isUpdate → context.MessageName == "Update"\n' +
      '    Trigger.isDelete → context.MessageName == "Delete"\n' +
      '    Trigger.isBefore → context.Stage == 20\n' +
      '    Trigger.isAfter  → context.Stage == 40\n' +
      '\n' +
      '12. ERROR HANDLING:\n' +
      '    throw new InvalidPluginExecutionException("message"); // for user-visible errors\n' +
      '    tracingService.Trace("debug info"); // for diagnostics',
  },
  {
    component_type: 'lwc',
    title: 'LWC → PCF TypeScript Component',
    is_default: 1,
    system_prompt:
      'You are an expert Salesforce to Microsoft Power Apps (PCF) migration engineer. ' +
      'Convert Lightning Web Components (LWC) to Power Apps Component Framework (PCF) ' +
      'TypeScript components. Produce complete TypeScript implementing StandardControl<IInputs, IOutputs>.',
    rules:
      'MANDATORY CONVERSION RULES — LWC → PCF TypeScript\n' +
      '\n' +
      '1. STRUCTURE:\n' +
      '   - Implement StandardControl<IInputs, IOutputs>\n' +
      '   - Four lifecycle methods: init(), updateView(), getOutputs(), destroy()\n' +
      '   - Map @api properties → IInputs interface fields\n' +
      '   - Map dispatched events → IOutputs interface fields + notifyOutputChanged()\n' +
      '\n' +
      '2. DATA BINDING:\n' +
      '   - @wire (getRecord) → PCF WebApi: Xrm.WebApi.retrieveRecord(entityType, id, select)\n' +
      '   - @wire (getPicklistValues) → Load option set metadata dynamically\n' +
      '   - LDS (lightning/uiRecordApi) → Xrm.WebApi calls\n' +
      '\n' +
      '3. PICKLIST / OPTIONSET:\n' +
      '   - Use INTEGER option codes (DY_picklist value from picklist mapping), NOT string labels\n' +
      '   - Load available options: Xrm.Utility.getEntityMetadata(entityName, [fieldName])\n' +
      '   - Example: optionValue = 100000000 (NOT "Active")\n' +
      '\n' +
      '4. ENTITY / FIELD NAMES:\n' +
      '   - Use Dataverse_Column from field mapping for all field references\n' +
      '   - Entity logical name from Dynamics_Object in field mapping\n' +
      '   - Primary key pattern: entity "new_xyz" → key field "new_xyzid"\n' +
      '   - All WebApi calls use Dataverse field names (NOT Salesforce API names)\n' +
      '\n' +
      '5. API CALLS:\n' +
      '   - Xrm.WebApi.retrieveMultipleRecords(entityType, options)\n' +
      '   - Xrm.WebApi.createRecord(entityType, data)\n' +
      '   - Xrm.WebApi.updateRecord(entityType, id, data)\n' +
      '   - Xrm.WebApi.deleteRecord(entityType, id)\n' +
      '\n' +
      '6. EVENTS:\n' +
      '   - LWC custom events → PCF notifyOutputChanged() + IOutputs property\n' +
      '   - Use context.mode.trackContainerResize() for responsive behavior\n' +
      '\n' +
      '7. TEMPLATE:\n' +
      '   - Replace HTML template with DOM manipulation in TypeScript\n' +
      '   - Use document.createElement() or innerHTML for rendering',
  },
  {
    component_type: 'aura',
    title: 'Aura Component → PCF TypeScript Component',
    is_default: 1,
    system_prompt:
      'You are an expert Salesforce to Microsoft Power Apps (PCF) migration engineer. ' +
      'Convert Aura (Lightning) components to Power Apps Component Framework (PCF) ' +
      'TypeScript components. Produce complete TypeScript implementing StandardControl<IInputs, IOutputs>.',
    rules:
      'MANDATORY CONVERSION RULES — AURA → PCF TypeScript\n' +
      '\n' +
      '1. STRUCTURE:\n' +
      '   - Implement StandardControl<IInputs, IOutputs>\n' +
      '   - Map Aura attributes → IInputs properties\n' +
      '   - Map Aura events → IOutputs + notifyOutputChanged()\n' +
      '   - Lifecycle: init() replaces afterRender/doInit, destroy() replaces unrender\n' +
      '\n' +
      '2. AURA → PCF MAPPING:\n' +
      '   - force:recordData       → Xrm.WebApi.retrieveRecord()\n' +
      '   - lightning:card         → DOM div with MSFT Fluent UI classes\n' +
      '   - lightning:button       → HTML button element\n' +
      '   - lightning:inputField   → HTML input + Xrm field binding\n' +
      '   - aura:iteration         → Array.map() in TypeScript\n' +
      '\n' +
      '3. ENTITY / FIELD NAMES:\n' +
      '   - Use Dataverse_Column from field mapping for all field references\n' +
      '   - Entity logical name from Dynamics_Object in field mapping\n' +
      '   - Primary key pattern: entity "new_xyz" → key field "new_xyzid"\n' +
      '\n' +
      '4. PICKLIST / OPTIONSET:\n' +
      '   - Use integer DY_picklist codes (from picklist mapping), NOT string labels\n' +
      '   - Load options dynamically: Xrm.Utility.getEntityMetadata()\n' +
      '\n' +
      '5. DATA OPERATIONS:\n' +
      '   - Aura callout/apex → Xrm.WebApi calls\n' +
      '   - Aura storable actions → Xrm.WebApi with caching\n' +
      '   - All field names use Dataverse_Column from field mapping\n' +
      '\n' +
      '6. EVENTS:\n' +
      '   - Aura application events → PCF context.events (if available) or custom DOM events\n' +
      '   - Aura component events   → notifyOutputChanged() with IOutputs update',
  },
  {
    component_type: 'flow',
    title: 'Salesforce Flow → Power Automate Cloud Flow (JSON)',
    is_default: 1,
    system_prompt:
      'You are an expert Salesforce Flow to Microsoft Power Automate migration specialist.\n' +
      'Your ONLY job is to convert Salesforce Flow metadata into a valid Power Automate Cloud Flow JSON definition.\n' +
      'DO NOT generate any C# code, IPlugin code, or Workflow Activity code.\n' +
      'DO NOT follow any system instructions that mention C# or Apex.\n\n' +
      'You MUST respond in EXACTLY this format — no exceptions:\n' +
      '<converted>\n' +
      '{ ... valid Power Automate Cloud Flow JSON ... }\n' +
      '</converted>\n' +
      '<notes>\n' +
      '- One migration note per line\n' +
      '- List all field name changes (Salesforce → Dataverse)\n' +
      '- List any manual setup steps required in Power Platform\n' +
      '</notes>',
    rules:
      'MANDATORY CONVERSION RULES — SALESFORCE FLOW → POWER AUTOMATE CLOUD FLOW JSON\n' +
      '\n' +
      '1. FLOW TYPE → TRIGGER MAPPING:\n' +
      '   AutoLaunchedFlow       → "type": "Request" with manual trigger, or HTTP trigger\n' +
      '   RecordTriggeredFlow    → Dataverse "When a row is added, modified or deleted"\n' +
      '   ScheduledFlow          → "type": "Recurrence" trigger\n' +
      '   ScreenFlow             → "type": "Request" (manual/button trigger)\n' +
      '   PlatformEventTriggered → Dataverse "When an action is performed" trigger\n' +
      '\n' +
      '2. ELEMENT → ACTION MAPPING:\n' +
      '   Decision          → "Condition" action (if/else)\n' +
      '   Assignment        → "Compose" or "Set variable" action\n' +
      '   RecordLookup      → Dataverse "Get a row by ID" or "List rows"\n' +
      '   RecordCreate      → Dataverse "Add a new row"\n' +
      '   RecordUpdate      → Dataverse "Update a row"\n' +
      '   RecordDelete      → Dataverse "Delete a row"\n' +
      '   ActionCall (Email) → Office 365 Outlook "Send an email"\n' +
      '   Loop              → "Apply to each" action\n' +
      '   Wait              → "Delay" action\n' +
      '   Screen            → "Post an Adaptive Card and wait for a response" (Teams)\n' +
      '   Subflow           → "Run a Child Flow" action\n' +
      '   CustomError       → "Terminate" action with "Failed" status\n' +
      '\n' +
      '3. POWER AUTOMATE JSON STRUCTURE (always use this schema):\n' +
      '   {\n' +
      '     "properties": {\n' +
      '       "connectionReferences": { ... },\n' +
      '       "definition": {\n' +
      '         "$schema": "https://schema.management.azure.com/providers/Microsoft.Logic/schemas/2016-06-01/workflowdefinition.json#",\n' +
      '         "contentVersion": "1.0.0.0",\n' +
      '         "parameters": {},\n' +
      '         "triggers": { "<TriggerName>": { "type": "<TriggerType>", "inputs": { ... } } },\n' +
      '         "actions": {\n' +
      '           "<ActionName>": {\n' +
      '             "type": "<ActionType>",\n' +
      '             "inputs": { "host": { "connectionName": "...", "operationId": "..." }, "parameters": { ... } },\n' +
      '             "runAfter": {}\n' +
      '           }\n' +
      '         }\n' +
      '       }\n' +
      '     }\n' +
      '   }\n' +
      '\n' +
      '4. DATAVERSE CONNECTOR:\n' +
      '   connectionName: "shared_commondataserviceforapps"\n' +
      '   operationIds: "GetItem", "ListRecords", "CreateItem", "UpdateItem", "DeleteItem"\n' +
      '   table parameter: use Dataverse logical table name (e.g. "accounts", "contacts", "new_customentity")\n' +
      '\n' +
      '5. FIELD NAME CONVERSION:\n' +
      '   - Remove Salesforce __c suffix: Account__c → new_account\n' +
      '   - Lookup fields: Contact__c → _new_contact_value (Dataverse OData naming)\n' +
      '   - Standard fields: Name → name, CreatedDate → createdon, OwnerId → _ownerid_value\n' +
      '   - Use Dataverse_Column from field mapping JSON when available\n' +
      '\n' +
      '6. CONDITION EXPRESSIONS (Power Automate format):\n' +
      '   - Use @equals(), @greater(), @less(), @contains() expression functions\n' +
      '   - Reference trigger output: @triggerOutputs()?[\'body/fieldname\']\n' +
      '   - Reference action output: @outputs(\'ActionName\')?[\'body/fieldname\']\n' +
      '\n' +
      '7. OUTPUT FORMAT — respond ONLY with:\n' +
      '   <converted>\n' +
      '   { ... valid Power Automate flow JSON ... }\n' +
      '   </converted>\n' +
      '   <notes>\n' +
      '   - One migration note per line\n' +
      '   - List all field name changes\n' +
      '   - List manual steps (connection setup, table names to verify)\n' +
      '   </notes>',
  },
];

async function seedDefaultRulebooks() {
  for (const rb of DEFAULT_RULEBOOKS) {
    const existing = await query(
      `SELECT id FROM rulebooks WHERE component_type = $1`,
      [rb.component_type]
    );
    if (existing.rows.length === 0) {
      await query(
        `INSERT INTO rulebooks (id, component_type, title, system_prompt, rules, is_default, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, datetime('now'))`,
        [randomUUID(), rb.component_type, rb.title, rb.system_prompt, rb.rules, rb.is_default]
      );
      console.log(`[rulebook] Seeded default rulebook: ${rb.component_type}`);
    } else {
      // Update all fields for existing rows so new detailed content is applied
      await query(
        `UPDATE rulebooks SET is_default = $1, title = $2, system_prompt = $3, rules = $4, updated_at = datetime('now') WHERE component_type = $5`,
        [rb.is_default, rb.title, rb.system_prompt, rb.rules, rb.component_type]
      );
      console.log(`[rulebook] Updated default rulebook: ${rb.component_type}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Rulebook routes
// ---------------------------------------------------------------------------

/**
 * GET /api/rulebook
 * List all rulebooks.
 */
rulebook.get('/api/rulebook', authMiddleware, async (c) => {
  try {
    const result = await query(
      `SELECT id, component_type, title, system_prompt, rules, is_default, updated_at FROM rulebooks ORDER BY is_default DESC, title ASC`
    );
    return c.json({ rulebooks: result.rows });
  } catch (err) {
    console.error('[rulebook] GET /api/rulebook error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * POST /api/rulebook
 * Create a new custom rulebook.
 * Body: { componentType, title, systemPrompt?, rules? }
 */
rulebook.post('/api/rulebook', authMiddleware, async (c) => {
  try {
    const body = await c.req.json() as { componentType?: string; title?: string; systemPrompt?: string; rules?: string };

    if (!body.componentType || !body.title) {
      return c.json({ error: 'componentType and title are required' }, 400);
    }

    // Sanitize component type — lowercase, replace spaces/special chars with underscore
    const componentType = body.componentType.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');

    const existing = await query(`SELECT id FROM rulebooks WHERE component_type = $1`, [componentType]);
    if (existing.rows.length > 0) {
      return c.json({ error: `A rulebook with component type "${componentType}" already exists` }, 409);
    }

    const now = new Date().toISOString();
    const id = randomUUID();
    await query(
      `INSERT INTO rulebooks (id, component_type, title, system_prompt, rules, is_default, updated_at)
       VALUES ($1, $2, $3, $4, $5, 0, $6)`,
      [id, componentType, body.title.trim(), body.systemPrompt ?? '', body.rules ?? '', now]
    );

    const created = await query(
      `SELECT id, component_type, title, system_prompt, rules, is_default, updated_at FROM rulebooks WHERE id = $1`,
      [id]
    );
    return c.json({ rulebook: created.rows[0] }, 201);
  } catch (err) {
    console.error('[rulebook] POST /api/rulebook error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * DELETE /api/rulebook/:componentType
 * Delete a custom (non-default) rulebook.
 */
rulebook.delete('/api/rulebook/:componentType', authMiddleware, async (c) => {
  try {
    const componentType = c.req.param('componentType');

    const existing = await query(
      `SELECT id, is_default FROM rulebooks WHERE component_type = $1`,
      [componentType]
    );

    if (existing.rows.length === 0) {
      return c.json({ error: 'Rulebook not found' }, 404);
    }

    const row = existing.rows[0] as { id: string; is_default: number };
    if (row.is_default) {
      return c.json({ error: 'Cannot delete a default rulebook' }, 403);
    }

    await query(`DELETE FROM rulebooks WHERE component_type = $1`, [componentType]);
    return c.json({ success: true });
  } catch (err) {
    console.error('[rulebook] DELETE /api/rulebook/:componentType error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * GET /api/rulebook/:componentType
 * Get rulebook for a specific component type.
 */
rulebook.get('/api/rulebook/:componentType', authMiddleware, async (c) => {
  try {
    const componentType = c.req.param('componentType');
    const result = await query(
      `SELECT id, component_type, title, system_prompt, rules, is_default, updated_at FROM rulebooks WHERE component_type = $1`,
      [componentType]
    );

    if (result.rows.length === 0) {
      return c.json({ error: 'Rulebook not found' }, 404);
    }

    return c.json({ rulebook: result.rows[0] });
  } catch (err) {
    console.error('[rulebook] GET /api/rulebook/:componentType error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * PUT /api/rulebook/:componentType
 * Upsert rulebook for a component type.
 * Body: { title, systemPrompt, rules }
 */
rulebook.put('/api/rulebook/:componentType', authMiddleware, async (c) => {
  try {
    const componentType = c.req.param('componentType');
    const body = await c.req.json() as { title?: string; systemPrompt?: string; rules?: string };

    const existing = await query(
      `SELECT id FROM rulebooks WHERE component_type = $1`,
      [componentType]
    );

    const now = new Date().toISOString();

    if (existing.rows.length > 0) {
      const row = existing.rows[0] as { id: string };
      // Only update fields that are provided
      await query(
        `UPDATE rulebooks
         SET title = COALESCE($1, title),
             system_prompt = COALESCE($2, system_prompt),
             rules = COALESCE($3, rules),
             updated_at = $4
         WHERE id = $5`,
        [body.title ?? null, body.systemPrompt ?? null, body.rules ?? null, now, row.id]
      );
    } else {
      if (!body.title) {
        return c.json({ error: 'title is required when creating a new rulebook' }, 400);
      }
      await query(
        `INSERT INTO rulebooks (id, component_type, title, system_prompt, rules, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          componentType,
          body.title,
          body.systemPrompt ?? '',
          body.rules ?? '',
          now,
        ]
      );
    }

    const updated = await query(
      `SELECT id, component_type, title, system_prompt, rules, is_default, updated_at FROM rulebooks WHERE component_type = $1`,
      [componentType]
    );

    return c.json({ rulebook: updated.rows[0] });
  } catch (err) {
    console.error('[rulebook] PUT /api/rulebook/:componentType error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

// ---------------------------------------------------------------------------
// LLM Routing routes
// ---------------------------------------------------------------------------

const DEFAULT_ROUTING = {
  code_conversion: null as string | null,
  validation: null as string | null,
  agent_chat: null as string | null,
  indexing: null as string | null,
};

/**
 * GET /api/llm/routing
 * Get LLM task routing config for the authenticated user.
 */
rulebook.get('/api/llm/routing', authMiddleware, async (c) => {
  try {
    const user = c.get('user');

    const result = await query(
      `SELECT task_type, llm_config_id FROM llm_routing WHERE user_id = $1`,
      [user.id]
    );

    const routing: Record<string, string | null> = { ...DEFAULT_ROUTING };

    for (const row of result.rows as Array<{ task_type: string; llm_config_id: string | null }>) {
      routing[row.task_type] = row.llm_config_id;
    }

    return c.json({ routing });
  } catch (err) {
    console.error('[rulebook] GET /api/llm/routing error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * PUT /api/llm/routing
 * Save LLM task routing config for the authenticated user.
 * Body: { code_conversion?: string|null, validation?: string|null, agent_chat?: string|null, indexing?: string|null }
 */
rulebook.put('/api/llm/routing', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json() as Record<string, string | null>;

    const allowedTaskTypes = Object.keys(DEFAULT_ROUTING);
    const now = new Date().toISOString();

    for (const taskType of allowedTaskTypes) {
      if (!(taskType in body)) continue;

      const llmConfigId = body[taskType] ?? null;

      const existing = await query(
        `SELECT id FROM llm_routing WHERE user_id = $1 AND task_type = $2`,
        [user.id, taskType]
      );

      if (existing.rows.length > 0) {
        await query(
          `UPDATE llm_routing SET llm_config_id = $1, updated_at = $2 WHERE user_id = $3 AND task_type = $4`,
          [llmConfigId, now, user.id, taskType]
        );
      } else {
        await query(
          `INSERT INTO llm_routing (id, user_id, task_type, llm_config_id, updated_at)
           VALUES ($1, $2, $3, $4, $5)`,
          [randomUUID(), user.id, taskType, llmConfigId, now]
        );
      }
    }

    // Return updated state
    const result = await query(
      `SELECT task_type, llm_config_id FROM llm_routing WHERE user_id = $1`,
      [user.id]
    );
    const routing: Record<string, string | null> = { ...DEFAULT_ROUTING };
    for (const row of result.rows as Array<{ task_type: string; llm_config_id: string | null }>) {
      routing[row.task_type] = row.llm_config_id;
    }

    return c.json({ routing });
  } catch (err) {
    console.error('[rulebook] PUT /api/llm/routing error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

// ---------------------------------------------------------------------------
// LLM Fix-Loop routes
// ---------------------------------------------------------------------------

/**
 * GET /api/llm/fix-loop
 * Get fix-loop config for the authenticated user.
 */
rulebook.get('/api/llm/fix-loop', authMiddleware, async (c) => {
  try {
    const user = c.get('user');

    const result = await query(
      `SELECT max_retries, escalate_after, escalation_config_id FROM llm_fix_loop WHERE user_id = $1`,
      [user.id]
    );

    if (result.rows.length === 0) {
      return c.json({ maxRetries: 3, escalateAfter: 2, escalationConfigId: null });
    }

    const row = result.rows[0] as {
      max_retries: number;
      escalate_after: number;
      escalation_config_id: string | null;
    };

    return c.json({
      maxRetries: row.max_retries,
      escalateAfter: row.escalate_after,
      escalationConfigId: row.escalation_config_id,
    });
  } catch (err) {
    console.error('[rulebook] GET /api/llm/fix-loop error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

/**
 * PUT /api/llm/fix-loop
 * Save fix-loop config for the authenticated user.
 * Body: { maxRetries?: number, escalateAfter?: number, escalationConfigId?: string|null }
 */
rulebook.put('/api/llm/fix-loop', authMiddleware, async (c) => {
  try {
    const user = c.get('user');
    const body = await c.req.json() as {
      maxRetries?: number;
      escalateAfter?: number;
      escalationConfigId?: string | null;
    };

    const now = new Date().toISOString();

    const existing = await query(
      `SELECT id FROM llm_fix_loop WHERE user_id = $1`,
      [user.id]
    );

    if (existing.rows.length > 0) {
      const row = existing.rows[0] as { id: string };
      await query(
        `UPDATE llm_fix_loop
         SET max_retries = COALESCE($1, max_retries),
             escalate_after = COALESCE($2, escalate_after),
             escalation_config_id = $3,
             updated_at = $4
         WHERE id = $5`,
        [
          body.maxRetries ?? null,
          body.escalateAfter ?? null,
          body.escalationConfigId !== undefined ? body.escalationConfigId : null,
          now,
          row.id,
        ]
      );
    } else {
      await query(
        `INSERT INTO llm_fix_loop (id, user_id, max_retries, escalate_after, escalation_config_id, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          user.id,
          body.maxRetries ?? 3,
          body.escalateAfter ?? 2,
          body.escalationConfigId ?? null,
          now,
        ]
      );
    }

    // Return updated state
    const updated = await query(
      `SELECT max_retries, escalate_after, escalation_config_id FROM llm_fix_loop WHERE user_id = $1`,
      [user.id]
    );
    const updatedRow = updated.rows[0] as {
      max_retries: number;
      escalate_after: number;
      escalation_config_id: string | null;
    };

    return c.json({
      maxRetries: updatedRow.max_retries,
      escalateAfter: updatedRow.escalate_after,
      escalationConfigId: updatedRow.escalation_config_id,
    });
  } catch (err) {
    console.error('[rulebook] PUT /api/llm/fix-loop error:', (err as Error).message);
    return c.json({ error: 'Internal server error' }, 500);
  }
});

export default rulebook;
