import Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import path from 'path';
import fs from 'fs';
import 'dotenv/config';

// ─── SQLite only ───
let sqliteDb: Database.Database | null = null;

function getSqliteDb(): Database.Database {
  if (!sqliteDb) {
    const customPath = process.env.SQLITE_DB_PATH?.trim();
    const defaultPath = path.join(__dirname, '..', '..', 'data', 'sf2d365.db');
    const dbPath = customPath ? path.resolve(customPath.replace(/\//g, path.sep)) : defaultPath;
    const dataDir = path.dirname(dbPath);
    if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
    if (customPath && dbPath !== defaultPath && !fs.existsSync(dbPath) && fs.existsSync(defaultPath)) {
      try {
        fs.copyFileSync(defaultPath, dbPath);
        console.log('[database] Copied existing DB to', dbPath);
      } catch (e) {
        console.warn('[database] Could not copy DB to new path:', (e as Error).message);
      }
    }

    sqliteDb = new Database(dbPath, { timeout: 60000 });
    sqliteDb.pragma('journal_mode = WAL');
    sqliteDb.pragma('foreign_keys = ON');
    // Run a PASSIVE checkpoint to move WAL frames to the main DB file without blocking.
    // PASSIVE mode never waits for readers/writers and returns immediately.
    // This prevents the first write from triggering a large blocking autocheckpoint.
    sqliteDb.pragma('wal_autocheckpoint = 0'); // disable automatic blocking checkpoints
    sqliteDb.pragma('wal_checkpoint(PASSIVE)'); // do a non-blocking checkpoint now
    sqliteDb.function('uuid_generate_v4', () => randomUUID());
    sqliteDb.function('NOW', () => new Date().toISOString());
    console.log('[database] SQLite at:', dbPath);
    initSqliteSchema(sqliteDb);
  }
  return sqliteDb!;
}

/**
 * Convert PostgreSQL-style query to SQLite-compatible query.
 * - $1, $2, ... → ?
 * - NOW() stays (registered as custom function)
 * - TIMESTAMP WITH TIME ZONE → TEXT
 * - JSONB → TEXT
 * - BOOLEAN DEFAULT true → INTEGER DEFAULT 1
 * - RETURNING clause handled specially
 */
function pgToSqlite(sql: string, params?: unknown[]): { sql: string; params: unknown[] } {
  let converted = sql;

  // Replace $N params with ? (must be in order)
  converted = converted.replace(/\$(\d+)/g, '?');

  // Replace PostgreSQL-specific syntax (SQLite doesn't use ::type casts)
  converted = converted.replace(/::jsonb/gi, '');
  converted = converted.replace(/::text/gi, '');
  converted = converted.replace(/::integer/gi, '');
  converted = converted.replace(/::bigint/gi, '');

  return { sql: converted, params: params || [] };
}

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 200;

async function runQuery(db: Database.Database, sql: string, sqliteParams: unknown[]) {
  const trimmed = sql.trim().toUpperCase();
  if (trimmed.startsWith('SELECT') || sql.includes('RETURNING')) {
    const stmt = db.prepare(sql);
    const rows = stmt.all(...sqliteParams);
    return { rows, rowCount: rows.length };
  } else {
    const stmt = db.prepare(sql);
    const result = stmt.run(...sqliteParams);
    return { rows: [], rowCount: result.changes };
  }
}

/**
 * Query function — SQLite only. Returns { rows: [...], rowCount: N }.
 * Retries on SQLITE_BUSY up to MAX_RETRIES times.
 */
export async function query(text: string, params?: unknown[]) {
  const db = getSqliteDb();
  const { sql, params: sqliteParams } = pgToSqlite(text, params);

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await runQuery(db, sql, sqliteParams);
    } catch (err: any) {
      const isBusy = err?.code === 'SQLITE_BUSY' || err?.message?.includes('locked');
      if (isBusy && attempt < MAX_RETRIES - 1) {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS * (attempt + 1)));
      } else {
        console.error('[database] Query error:', err.message, '\n  SQL:', sql.substring(0, 200));
        throw err;
      }
    }
  }
  throw new Error('Database query failed after retries');
}

/**
 * Transaction helper — SQLite only. Runs callback inside BEGIN/COMMIT/ROLLBACK.
 */
export async function transaction<T>(
  callback: (client: { query: typeof query }) => Promise<T>
): Promise<T> {
  const db = getSqliteDb();
  db.exec('BEGIN');
  try {
    const result = await callback({ query });
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Always true — app uses SQLite only. */
export function isUsingSqlite(): boolean {
  return true;
}

/** Eager-init DB at startup. Call from API entry to avoid first-request init. */
export function initDb(): void {
  getSqliteDb();
}

/** Get direct access to the SQLite Database instance for batch operations. */
export function getDb(): Database.Database {
  return getSqliteDb();
}

// ─── SQLite Schema Initialization ───
function initSqliteSchema(db: Database.Database) {
  console.log('[database] Initializing SQLite schema...');

  db.exec(`
    -- Users table
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      email TEXT UNIQUE NOT NULL,
      name TEXT,
      avatar_url TEXT,
      google_id TEXT,
      password_hash TEXT,
      plan TEXT DEFAULT 'free',
      role TEXT DEFAULT 'user',
      approval_status TEXT DEFAULT 'pending',
      approved_by TEXT,
      approved_at TEXT,
      rejection_reason TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      last_login_at TEXT,
      is_active INTEGER DEFAULT 1,
      email_verified INTEGER DEFAULT 0
    );

    -- Salesforce Orgs
    CREATE TABLE IF NOT EXISTS salesforce_orgs (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL,
      org_name TEXT,
      instance_url TEXT NOT NULL,
      client_id_encrypted TEXT NOT NULL,
      client_secret_encrypted TEXT NOT NULL,
      access_token_encrypted TEXT,
      refresh_token_encrypted TEXT,
      sf_user_id TEXT,
      sf_username TEXT,
      connection_status TEXT DEFAULT 'pending',
      last_sync_at TEXT,
      error_message TEXT,
      metadata_status TEXT DEFAULT 'pending',
      target_crm_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      UNIQUE(user_id, org_id)
    );

    -- Metadata Storage
    CREATE TABLE IF NOT EXISTS org_metadata (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      org_id TEXT NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      metadata_json TEXT NOT NULL,
      object_count INTEGER DEFAULT 0,
      field_count INTEGER DEFAULT 0,
      apex_class_count INTEGER DEFAULT 0,
      trigger_count INTEGER DEFAULT 0,
      flow_count INTEGER DEFAULT 0,
      validation_rule_count INTEGER DEFAULT 0,
      lwc_count INTEGER DEFAULT 0,
      aura_count INTEGER DEFAULT 0,
      extracted_at TEXT DEFAULT (datetime('now')),
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id)
    );

    -- Chat Sessions
    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_id TEXT NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      title TEXT DEFAULT 'New Chat',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Chat Messages
    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      sources TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Audit Logs
    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      resource_type TEXT,
      resource_id TEXT,
      details TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- System Settings
    CREATE TABLE IF NOT EXISTS system_settings (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      key TEXT UNIQUE NOT NULL,
      value TEXT NOT NULL,
      description TEXT,
      updated_by TEXT REFERENCES users(id),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Document Categories
    CREATE TABLE IF NOT EXISTS document_categories (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Documents
    CREATE TABLE IF NOT EXISTS documents (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      name TEXT NOT NULL,
      original_filename TEXT NOT NULL,
      file_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      file_path TEXT,
      category_id TEXT REFERENCES document_categories(id),
      tags TEXT,
      status TEXT DEFAULT 'pending',
      chunk_count INTEGER DEFAULT 0,
      error_message TEXT,
      source_url TEXT,
      version TEXT,
      is_global INTEGER DEFAULT 1,
      uploaded_by TEXT REFERENCES users(id),
      created_at TEXT DEFAULT (datetime('now')),
      processed_at TEXT
    );

    -- Document Chunks
    CREATE TABLE IF NOT EXISTS document_chunks (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
      chunk_index INTEGER NOT NULL,
      content TEXT NOT NULL,
      content_hash TEXT,
      section_title TEXT,
      page_number INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(document_id, chunk_index)
    );

    -- Target CRMs
    CREATE TABLE IF NOT EXISTS target_crms (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      name TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      logo_url TEXT,
      description TEXT,
      supports_custom_objects INTEGER DEFAULT 1,
      supports_automation INTEGER DEFAULT 1,
      supports_code INTEGER DEFAULT 0,
      is_active INTEGER DEFAULT 1,
      is_beta INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- CRM Object Mappings
    CREATE TABLE IF NOT EXISTS crm_object_mappings (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      target_crm_id TEXT NOT NULL REFERENCES target_crms(id),
      salesforce_object TEXT NOT NULL,
      target_object TEXT NOT NULL,
      target_object_label TEXT,
      notes TEXT,
      requires_custom INTEGER DEFAULT 0,
      UNIQUE(target_crm_id, salesforce_object)
    );

    -- CRM Field Type Mappings
    CREATE TABLE IF NOT EXISTS crm_field_type_mappings (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      target_crm_id TEXT NOT NULL REFERENCES target_crms(id),
      salesforce_type TEXT NOT NULL,
      target_type TEXT NOT NULL,
      notes TEXT,
      UNIQUE(target_crm_id, salesforce_type)
    );

    -- Deployment History
    CREATE TABLE IF NOT EXISTS deployment_history (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      org_id TEXT NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity_name TEXT NOT NULL,
      entity_display_name TEXT,
      entity_logical_name TEXT,
      is_custom_entity INTEGER DEFAULT 0,
      fields_deployed INTEGER DEFAULT 0,
      fields_errored INTEGER DEFAULT 0,
      fields_skipped INTEGER DEFAULT 0,
      entity_created INTEGER DEFAULT 0,
      success INTEGER DEFAULT 0,
      errors TEXT,
      details TEXT,
      deployed_at TEXT DEFAULT (datetime('now'))
    );

    -- Deployment Plans
    CREATE TABLE IF NOT EXISTS deployment_plans (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      org_id TEXT NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      status TEXT DEFAULT 'draft',
      total_items INTEGER DEFAULT 0,
      completed_items INTEGER DEFAULT 0,
      failed_items INTEGER DEFAULT 0,
      deployed_at TEXT,
      duration_ms INTEGER,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Deployment Plan Items
    CREATE TABLE IF NOT EXISTS deployment_plan_items (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      plan_id TEXT NOT NULL REFERENCES deployment_plans(id) ON DELETE CASCADE,
      item_type TEXT NOT NULL,
      item_name TEXT NOT NULL,
      item_key TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      config TEXT NOT NULL,
      status TEXT DEFAULT 'pending',
      result TEXT,
      error_message TEXT,
      started_at TEXT,
      completed_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(plan_id, item_key)
    );

    -- Data sync status (Salesforce record data → app/vector DB)
    CREATE TABLE IF NOT EXISTS org_data_sync (
      org_id TEXT PRIMARY KEY REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      status TEXT DEFAULT 'pending',
      last_synced_at TEXT,
      error_message TEXT,
      object_count INTEGER DEFAULT 0,
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Synced record data per object (labels + API names preserved)
    CREATE TABLE IF NOT EXISTS org_synced_data (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      org_id TEXT NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      object_api_name TEXT NOT NULL,
      object_label TEXT,
      field_schema_json TEXT,
      records_json TEXT NOT NULL,
      record_count INTEGER DEFAULT 0,
      synced_at TEXT DEFAULT (datetime('now')),
      UNIQUE(org_id, object_api_name)
    );

    -- Wisdom AI reports/dashboards (stored in app)
    CREATE TABLE IF NOT EXISTS wisdom_reports (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      org_id TEXT NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      report_type TEXT NOT NULL,
      config_json TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- LLM Usage Logs
    CREATE TABLE IF NOT EXISTS llm_usage_logs (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      org_id TEXT REFERENCES salesforce_orgs(id) ON DELETE SET NULL,
      call_type TEXT NOT NULL,
      provider TEXT,
      model TEXT,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      total_tokens INTEGER DEFAULT 0,
      cost_usd REAL DEFAULT 0,
      duration_ms INTEGER,
      status TEXT DEFAULT 'success',
      error_message TEXT,
      metadata TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    -- Vector DB Configurations (Pinecone / Qdrant)
    CREATE TABLE IF NOT EXISTS vector_configs (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL CHECK (provider IN ('pinecone', 'qdrant')),
      api_key_encrypted TEXT NOT NULL,
      url TEXT,
      display_name TEXT,
      embedding_model TEXT,
      vector_size INTEGER,
      is_default INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    -- Indexes
    CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
    CREATE INDEX IF NOT EXISTS idx_sf_orgs_user_id ON salesforce_orgs(user_id);
    CREATE INDEX IF NOT EXISTS idx_sf_orgs_org_id ON salesforce_orgs(org_id);
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_user ON chat_sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_chat_sessions_org ON chat_sessions(org_id);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_session ON chat_messages(session_id);
CREATE INDEX IF NOT EXISTS idx_vector_configs_user ON vector_configs(user_id);
    CREATE INDEX IF NOT EXISTS idx_deployment_history_org ON deployment_history(org_id);
    CREATE INDEX IF NOT EXISTS idx_deployment_plans_org ON deployment_plans(org_id);
    CREATE INDEX IF NOT EXISTS idx_plan_items_plan ON deployment_plan_items(plan_id);
    CREATE INDEX IF NOT EXISTS idx_llm_usage_user ON llm_usage_logs(user_id);
    CREATE INDEX IF NOT EXISTS idx_llm_usage_org ON llm_usage_logs(org_id);
    CREATE INDEX IF NOT EXISTS idx_llm_usage_created ON llm_usage_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_org_synced_data_org ON org_synced_data(org_id);
    CREATE INDEX IF NOT EXISTS idx_wisdom_reports_org ON wisdom_reports(org_id);
    CREATE INDEX IF NOT EXISTS idx_wisdom_reports_user ON wisdom_reports(user_id);

    -- Trial requests (Ask for Trial flow)
    CREATE TABLE IF NOT EXISTS trial_requests (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      company TEXT,
      status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      activation_token TEXT,
      activation_expires_at TEXT,
      approved_by TEXT REFERENCES users(id),
      approved_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      UNIQUE(email)
    );
    CREATE INDEX IF NOT EXISTS idx_trial_requests_status ON trial_requests(status);
  `);

  // OTP / password reset codes (persists across API restarts)
  db.exec(`
    CREATE TABLE IF NOT EXISTS otp_tokens (
      id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code TEXT NOT NULL,
      attempts INTEGER DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_otp_tokens_email_purpose ON otp_tokens(email, purpose);
    CREATE INDEX IF NOT EXISTS idx_otp_tokens_expires ON otp_tokens(expires_at);
  `);

  // Migration: add trial_ends_at, features, and preferences to users
  try {
    const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
    const userNames = userCols.map((c) => c.name);
    if (!userNames.includes('trial_ends_at')) {
      db.exec('ALTER TABLE users ADD COLUMN trial_ends_at TEXT');
    }
    if (!userNames.includes('features')) {
      db.exec('ALTER TABLE users ADD COLUMN features TEXT');
    }
    if (!userNames.includes('preferences')) {
      db.exec('ALTER TABLE users ADD COLUMN preferences TEXT');
    }
  } catch (_) {}

  // Migration: add embedding_model and vector_size to vector_configs if missing
  try {
    const cols = db.prepare('PRAGMA table_info(vector_configs)').all() as { name: string }[];
    const names = cols.map((c) => c.name);
    if (!names.includes('embedding_model')) {
      db.exec('ALTER TABLE vector_configs ADD COLUMN embedding_model TEXT');
    }
    if (!names.includes('vector_size')) {
      db.exec('ALTER TABLE vector_configs ADD COLUMN vector_size INTEGER');
    }
  } catch (_) {}

  // Seed data (only if tables are empty)
  const settingsCount = db.prepare('SELECT COUNT(*) as cnt FROM system_settings').get() as any;
  if (settingsCount.cnt === 0) {
    db.exec(`
      INSERT INTO system_settings (key, value, description) VALUES
      ('require_approval', 'true', 'Require admin approval for new users'),
      ('max_orgs_per_user', '5', 'Maximum Salesforce orgs per user'),
      ('allowed_domains', '[]', 'Allowed email domains for signup'),
      ('maintenance_mode', 'false', 'Enable maintenance mode');
    `);
  }

  const crmCount = db.prepare('SELECT COUNT(*) as cnt FROM target_crms').get() as any;
  if (crmCount.cnt === 0) {
    db.exec(`
      INSERT INTO target_crms (name, display_name, supports_code, description) VALUES
      ('dynamics365', 'Microsoft Dynamics 365', 1, 'Full migration with C# plugin conversion'),
      ('hubspot', 'HubSpot CRM', 0, 'Objects, fields, and workflow conversion'),
      ('zoho', 'Zoho CRM', 1, 'Objects, fields, and Deluge script conversion'),
      ('pipedrive', 'Pipedrive', 0, 'Basic object and field migration'),
      ('freshsales', 'Freshsales', 0, 'Objects, fields, and workflow conversion');
    `);

    // Seed D365 object mappings
    const d365Id = (db.prepare("SELECT id FROM target_crms WHERE name = 'dynamics365'").get() as any)?.id;
    if (d365Id) {
      const stmt = db.prepare(`INSERT INTO crm_object_mappings (target_crm_id, salesforce_object, target_object, target_object_label) VALUES (?, ?, ?, ?)`);
      const mappings = [
        ['Account', 'account', 'Account'], ['Contact', 'contact', 'Contact'],
        ['Lead', 'lead', 'Lead'], ['Opportunity', 'opportunity', 'Opportunity'],
        ['Case', 'incident', 'Case'], ['Task', 'task', 'Task'],
        ['Event', 'appointment', 'Appointment'], ['Campaign', 'campaign', 'Campaign'],
        ['Product2', 'product', 'Product'],
      ];
      for (const [sf, target, label] of mappings) {
        stmt.run(d365Id, sf, target, label);
      }

      // Seed D365 field type mappings
      const fieldStmt = db.prepare(`INSERT INTO crm_field_type_mappings (target_crm_id, salesforce_type, target_type, notes) VALUES (?, ?, ?, ?)`);
      const fieldMappings: [string, string, string | null][] = [
        ['string', 'SingleLine.Text', null],
        ['textarea', 'Multiple Lines of Text', null],
        ['picklist', 'Option Set', null],
        ['multipicklist', 'MultiSelect Option Set', null],
        ['boolean', 'Two Options', null],
        ['currency', 'Currency', null],
        ['date', 'Date Only', null],
        ['datetime', 'Date and Time', null],
        ['reference', 'Lookup', 'Requires relationship configuration'],
        ['email', 'SingleLine.Email', null],
        ['phone', 'SingleLine.Phone', null],
        ['url', 'SingleLine.URL', null],
        ['int', 'Whole Number', null],
        ['double', 'Floating Point Number', null],
        ['percent', 'Decimal Number', null],
        ['id', 'Unique Identifier', 'Auto-generated by Dataverse'],
        ['base64', 'File', null],
        ['encryptedstring', 'SingleLine.Text', 'D365 does not have encrypted fields natively'],
        ['combobox', 'Option Set', null],
        ['address', 'Multiple Lines of Text', 'Composite field in SF — flatten in D365'],
        ['location', 'Floating Point Number', 'Latitude/Longitude as separate fields'],
        ['long', 'Whole Number', null],
        ['time', 'Date and Time', 'D365 has no standalone time type'],
      ];
      for (const [sfType, targetType, notes] of fieldMappings) {
        fieldStmt.run(d365Id, sfType, targetType, notes);
      }
    }
  }

  // Seed D365 field type mappings if not yet seeded (handles existing DBs)
  const fieldTypeCount = db.prepare('SELECT COUNT(*) as cnt FROM crm_field_type_mappings').get() as any;
  if (fieldTypeCount.cnt === 0) {
    const d365Row = db.prepare("SELECT id FROM target_crms WHERE name = 'dynamics365'").get() as any;
    if (d365Row) {
      const fieldStmt = db.prepare(`INSERT INTO crm_field_type_mappings (target_crm_id, salesforce_type, target_type, notes) VALUES (?, ?, ?, ?)`);
      const fieldMappings: [string, string, string | null][] = [
        ['string', 'SingleLine.Text', null],
        ['textarea', 'Multiple Lines of Text', null],
        ['picklist', 'Option Set', null],
        ['multipicklist', 'MultiSelect Option Set', null],
        ['boolean', 'Two Options', null],
        ['currency', 'Currency', null],
        ['date', 'Date Only', null],
        ['datetime', 'Date and Time', null],
        ['reference', 'Lookup', 'Requires relationship configuration'],
        ['email', 'SingleLine.Email', null],
        ['phone', 'SingleLine.Phone', null],
        ['url', 'SingleLine.URL', null],
        ['int', 'Whole Number', null],
        ['double', 'Floating Point Number', null],
        ['percent', 'Decimal Number', null],
        ['id', 'Unique Identifier', 'Auto-generated by Dataverse'],
        ['base64', 'File', null],
        ['encryptedstring', 'SingleLine.Text', 'D365 does not have encrypted fields natively'],
        ['combobox', 'Option Set', null],
        ['address', 'Multiple Lines of Text', 'Composite field in SF — flatten in D365'],
        ['location', 'Floating Point Number', 'Latitude/Longitude as separate fields'],
        ['long', 'Whole Number', null],
        ['time', 'Date and Time', 'D365 has no standalone time type'],
      ];
      for (const [sfType, targetType, notes] of fieldMappings) {
        fieldStmt.run(d365Row.id, sfType, targetType, notes);
      }
      console.log('[database] Seeded D365 field type mappings');
    }
  }

  const catCount = db.prepare('SELECT COUNT(*) as cnt FROM document_categories').get() as any;
  if (catCount.cnt === 0) {
    db.exec(`
      INSERT INTO document_categories (name, description) VALUES
      ('D365 Plugin Development', 'IPlugin interface, plugin registration, execution context'),
      ('D365 Entity & Fields', 'Entity metadata, column types, relationships'),
      ('D365 SDK & API', 'Organization service, Web API, QueryExpression, FetchXML'),
      ('Power Automate', 'Cloud flows, Dataverse connector, triggers, actions'),
      ('Power Apps', 'Model-driven apps, canvas apps, custom pages'),
      ('Migration Guides', 'SF to D365 migration patterns, best practices'),
      ('Code Examples', 'C# plugin samples, conversion examples'),
      ('Salesforce Reference', 'Apex, SOQL, triggers, flows documentation');
    `);
  }

  // Seed demo users
  const bcrypt = require('bcryptjs');
  const userCount = db.prepare('SELECT COUNT(*) as cnt FROM users').get() as any;
  if (userCount.cnt === 0) {
    const passwordHash = bcrypt.hashSync('TestPass123', 10);
    const insertUser = db.prepare(`
      INSERT INTO users (id, email, name, password_hash, role, approval_status, is_active, email_verified)
      VALUES (?, ?, ?, ?, 'admin', 'approved', 1, 1)
    `);
    insertUser.run('00000000-0000-0000-0000-000000000001', 'demo@gruve.ai', 'Demo User', passwordHash);
    insertUser.run('00000000-0000-0000-0000-000000000002', 'siddhrajsinh.atodaria@gruve.ai', 'Siddhrajsinh Atodaria', passwordHash);
    console.log('[database] Seeded demo users: demo@gruve.ai, siddhrajsinh.atodaria@gruve.ai (password: TestPass123)');
  }

  // Add target columns if missing (for D365/HubSpot/Zoho connection config)
  const alterColumns = [
    'ALTER TABLE salesforce_orgs ADD COLUMN target_config TEXT',
    'ALTER TABLE salesforce_orgs ADD COLUMN target_connection_status TEXT DEFAULT \'pending\'',
    'ALTER TABLE org_metadata ADD COLUMN lwc_count INTEGER DEFAULT 0',
    'ALTER TABLE org_metadata ADD COLUMN aura_count INTEGER DEFAULT 0',
    'ALTER TABLE org_metadata ADD COLUMN validation_rule_count INTEGER DEFAULT 0',
  ];
  for (const sql of alterColumns) {
    try { db.exec(sql); } catch { /* column already exists */ }
  }

  // Ensure org_data_sync and org_synced_data and wisdom_reports exist (for older DBs)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS org_data_sync (
        org_id TEXT PRIMARY KEY,
        status TEXT DEFAULT 'pending',
        last_synced_at TEXT,
        error_message TEXT,
        object_count INTEGER DEFAULT 0,
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS org_synced_data (
        id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
        org_id TEXT NOT NULL,
        object_api_name TEXT NOT NULL,
        object_label TEXT,
        field_schema_json TEXT,
        records_json TEXT NOT NULL,
        record_count INTEGER DEFAULT 0,
        synced_at TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, object_api_name)
      );
      CREATE TABLE IF NOT EXISTS wisdom_reports (
        id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
        org_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        report_type TEXT NOT NULL,
        config_json TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );
    `);
  } catch (e) { /* already in main schema */ }

  // Ensure extract_configs table exists (per-user per-org extraction configuration)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS extract_configs (
        id TEXT PRIMARY KEY DEFAULT (uuid_generate_v4()),
        user_id TEXT NOT NULL,
        org_id TEXT NOT NULL,
        config_json TEXT NOT NULL DEFAULT '{}',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        UNIQUE(user_id, org_id)
      );
    `);
  } catch (e) { /* already exists */ }

  // Orbit table renames — for existing DBs with legacy glean_* table names.
  // Safe to run on every startup: only renames if old table exists and new one doesn't.
  const orbitTableRenames: Array<[string, string]> = [
    ['glean_data_sources', 'orbit_data_sources'],
    ['glean_indexing_jobs', 'orbit_indexing_jobs'],
    ['glean_agents', 'orbit_agents'],
    ['glean_agent_runs', 'orbit_agent_runs'],
    ['glean_workflows', 'orbit_workflows'],
    ['glean_workflow_runs', 'orbit_workflow_runs'],
    ['glean_articles', 'orbit_articles'],
    ['glean_search_logs', 'orbit_search_logs'],
    ['glean_workspaces', 'orbit_workspaces'],
    ['glean_workspace_members', 'orbit_workspace_members'],
    ['glean_agent_api_keys', 'orbit_agent_api_keys'],
    ['glean_audit_log', 'orbit_audit_log'],
  ];
  for (const [oldName, newName] of orbitTableRenames) {
    try {
      const oldExists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(oldName);
      const newExists = db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(newName);
      if (oldExists && !newExists) {
        db.exec(`ALTER TABLE "${oldName}" RENAME TO "${newName}"`);
        console.log(`[database] Renamed table ${oldName} → ${newName}`);
      }
    } catch (e: any) { /* table doesn't exist or rename already done */ }
  }

  // Orbit Enterprise AI Platform tables
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_data_sources (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        source_type TEXT NOT NULL,
        config TEXT NOT NULL DEFAULT '{}',
        status TEXT DEFAULT 'pending',
        document_count INTEGER DEFAULT 0,
        error_message TEXT,
        collection_name TEXT,
        last_synced_at TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_sources_user ON orbit_data_sources(user_id);

      CREATE TABLE IF NOT EXISTS orbit_indexing_jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        source_id TEXT NOT NULL,
        status TEXT DEFAULT 'queued',
        progress INTEGER DEFAULT 0,
        total_chunks INTEGER DEFAULT 0,
        processed_chunks INTEGER DEFAULT 0,
        error_message TEXT,
        started_at TEXT,
        completed_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_jobs_source ON orbit_indexing_jobs(source_id);
      CREATE INDEX IF NOT EXISTS idx_orbit_jobs_user ON orbit_indexing_jobs(user_id);
    `);
  } catch (e) { /* already exists */ }

  // Orbit Agents tables
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_agents (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        instructions TEXT NOT NULL DEFAULT '',
        status TEXT DEFAULT 'active',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_agents_user ON orbit_agents(user_id);

      CREATE TABLE IF NOT EXISTS orbit_agent_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        agent_id TEXT NOT NULL,
        input TEXT NOT NULL,
        output TEXT,
        steps TEXT DEFAULT '[]',
        status TEXT DEFAULT 'running',
        sources_used TEXT DEFAULT '[]',
        error_message TEXT,
        started_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_agent_runs_agent ON orbit_agent_runs(agent_id);
      CREATE INDEX IF NOT EXISTS idx_orbit_agent_runs_user ON orbit_agent_runs(user_id);
    `);
  } catch (e) { /* already exists */ }

  // Orbit Workflows tables
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_workflows (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        trigger_type TEXT DEFAULT 'manual',
        steps TEXT NOT NULL DEFAULT '[]',
        status TEXT DEFAULT 'active',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_workflows_user ON orbit_workflows(user_id);

      CREATE TABLE IF NOT EXISTS orbit_workflow_runs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        workflow_id TEXT NOT NULL,
        trigger_input TEXT,
        step_outputs TEXT DEFAULT '[]',
        status TEXT DEFAULT 'running',
        error_message TEXT,
        started_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_workflow_runs_wf ON orbit_workflow_runs(workflow_id);
      CREATE INDEX IF NOT EXISTS idx_orbit_workflow_runs_user ON orbit_workflow_runs(user_id);
    `);
  } catch (e) { /* already exists */ }

  // Orbit Knowledge Base articles
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_articles (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        tags TEXT DEFAULT '[]',
        status TEXT DEFAULT 'draft',
        vector_indexed INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_articles_user ON orbit_articles(user_id);
    `);
  } catch (e) { /* already exists */ }

  // Orbit Search Logs (for analytics)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_search_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        query TEXT NOT NULL,
        result_count INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_search_logs_user ON orbit_search_logs(user_id);
      CREATE INDEX IF NOT EXISTS idx_orbit_search_logs_created ON orbit_search_logs(created_at);
    `);
  } catch (e) { /* already exists */ }

  // Orbit scheduled sync columns (added later — use ALTER TABLE with try/catch)
  try { db.exec(`ALTER TABLE orbit_data_sources ADD COLUMN sync_schedule TEXT DEFAULT 'none'`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_data_sources ADD COLUMN next_sync_at TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_data_sources ADD COLUMN workspace_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_orbit_sources_workspace ON orbit_data_sources(workspace_id)`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_data_sources ADD COLUMN org_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_orbit_sources_org ON orbit_data_sources(org_id)`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_workflows ADD COLUMN webhook_secret TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_workflows ADD COLUMN error_workflow_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_workflows ADD COLUMN schedule_type TEXT DEFAULT 'none'`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_workflows ADD COLUMN schedule_time TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_workflows ADD COLUMN next_run_at TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN tools TEXT DEFAULT '[]'`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN source_ids TEXT DEFAULT '[]'`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN salesforce_org_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN connector_instance_ids TEXT`); } catch (e) { /* already added */ }

  // Phase 3.2 — Agent Registry: org-scoped published agents
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN org_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN callable_by TEXT DEFAULT 'orbit'`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE orbit_agents ADD COLUMN is_published INTEGER DEFAULT 0`); } catch (e) { /* already added */ }
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_orbit_agents_org_published ON orbit_agents(org_id, is_published)`); } catch (e) { /* already exists */ }

  // Orbit Workspaces (Phase 3 — multi-user shared knowledge bases)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_workspaces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS orbit_workspace_members (
        id TEXT PRIMARY KEY,
        workspace_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'member',
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(workspace_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_ws_members_user ON orbit_workspace_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_orbit_ws_members_ws ON orbit_workspace_members(workspace_id);
    `);
  } catch (e) { /* already exists */ }

  // Orbit Agent API Keys (for embeddable widget)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_agent_api_keys (
        id TEXT PRIMARY KEY,
        agent_id TEXT NOT NULL,
        key_hash TEXT NOT NULL,
        name TEXT DEFAULT 'Embed',
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_agent_api_keys_agent ON orbit_agent_api_keys(agent_id);
    `);
  } catch (e) { /* already exists */ }

  // Orbit Audit Log (Phase 3 — compliance)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS orbit_audit_log (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        action TEXT NOT NULL,
        resource_type TEXT,
        resource_id TEXT,
        details TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_orbit_audit_user ON orbit_audit_log(user_id);
      CREATE INDEX IF NOT EXISTS idx_orbit_audit_created ON orbit_audit_log(created_at);
    `);
  } catch (e) { /* already exists */ }

  // Gruveon Phase 1: Connectors Hub (unified LLM + Vector + future types)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS connectors (
        id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id     TEXT NOT NULL,
        org_id      TEXT,
        name        TEXT NOT NULL,
        type        TEXT NOT NULL,
        category    TEXT NOT NULL,
        config      TEXT NOT NULL,
        status      TEXT DEFAULT 'active',
        last_tested TEXT,
        is_default  INTEGER DEFAULT 0,
        created_at  TEXT DEFAULT (datetime('now')),
        updated_at  TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_connectors_user ON connectors(user_id);
      CREATE INDEX IF NOT EXISTS idx_connectors_type ON connectors(user_id, type);
      CREATE INDEX IF NOT EXISTS idx_connectors_org ON connectors(org_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase 2.3: add org_id to connectors if missing, backfill from user's first org
  try {
    const connCols = db.prepare('PRAGMA table_info(connectors)').all() as { name: string }[];
    const hasOrgId = connCols.some((c) => c.name === 'org_id');
    if (!hasOrgId) {
      db.exec('ALTER TABLE connectors ADD COLUMN org_id TEXT');
      console.log('[database] Added org_id to connectors');
    }
    // Backfill: set org_id for any connector where it is null (user's first org)
    const nullRows = db.prepare('SELECT id, user_id FROM connectors WHERE org_id IS NULL').all() as { id: string; user_id: string }[];
    for (const row of nullRows) {
      const org = db.prepare('SELECT org_id FROM org_members WHERE user_id = ? LIMIT 1').get(row.user_id) as { org_id: string } | undefined;
      if (org?.org_id) {
        db.prepare('UPDATE connectors SET org_id = ? WHERE id = ?').run(org.org_id, row.id);
      }
    }
    if (nullRows.length > 0) {
      console.log('[database] Backfilled org_id for', nullRows.length, 'connectors');
    }
  } catch (e) {
    // ignore if column exists or table structure differs
  }

  // Gruveon Phase 1: Platform audit log - ensure block is closed
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id       TEXT NOT NULL,
        action        TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id   TEXT,
        source_app    TEXT,
        metadata      TEXT,
        ip_address    TEXT,
        severity      TEXT DEFAULT 'info',
        created_at    TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_audit_user_time ON audit_log(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
    `);
  } catch (e) { /* already exists */ }

  // Gruveon Phase 1.4: Workflow scheduler (cron + webhook triggers)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS workflow_schedules (
        id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id        TEXT NOT NULL,
        workflow_id    TEXT NOT NULL,
        trigger_type   TEXT NOT NULL,
        cron_expr      TEXT,
        cron_timezone  TEXT DEFAULT 'UTC',
        webhook_token  TEXT,
        is_active      INTEGER DEFAULT 1,
        last_run_at    TEXT,
        next_run_at    TEXT,
        run_count      INTEGER DEFAULT 0,
        created_at     TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_schedules_workflow ON workflow_schedules(workflow_id);
      CREATE INDEX IF NOT EXISTS idx_schedules_next_run ON workflow_schedules(next_run_at) WHERE is_active = 1;
      CREATE INDEX IF NOT EXISTS idx_schedules_webhook_token ON workflow_schedules(webhook_token) WHERE webhook_token IS NOT NULL;
    `);
  } catch (e) { /* already exists */ }

  // Gruveon Phase 1.5: API key infrastructure
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS api_keys (
        id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id        TEXT NOT NULL,
        created_by    TEXT NOT NULL,
        name          TEXT NOT NULL,
        key_hash      TEXT NOT NULL,
        key_prefix    TEXT NOT NULL,
        environment   TEXT DEFAULT 'live',
        scopes        TEXT DEFAULT '[]',
        allowed_ips   TEXT,
        rate_limit    INTEGER DEFAULT 1000,
        last_used_at  TEXT,
        expires_at    TEXT,
        is_active     INTEGER DEFAULT 1,
        created_at    TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_api_keys_org ON api_keys(org_id);
      CREATE INDEX IF NOT EXISTS idx_api_keys_prefix ON api_keys(key_prefix);

      CREATE TABLE IF NOT EXISTS api_key_usage_log (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        key_id       TEXT NOT NULL,
        org_id       TEXT NOT NULL,
        endpoint     TEXT NOT NULL,
        method       TEXT NOT NULL,
        status_code  INTEGER,
        tokens_used  INTEGER DEFAULT 0,
        latency_ms   INTEGER,
        ip_address   TEXT,
        error_code   TEXT,
        created_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_api_usage_key ON api_key_usage_log(key_id, created_at DESC);
    `);
  } catch (e) { /* already exists */ }

  // Phase 2: Organization model (Gruveon tenant = company)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS organizations (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        name         TEXT NOT NULL,
        slug         TEXT UNIQUE NOT NULL,
        plan         TEXT DEFAULT 'starter',
        settings     TEXT DEFAULT '{}',
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now'))
      );

      CREATE TABLE IF NOT EXISTS org_members (
        id        TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id    TEXT NOT NULL,
        user_id   TEXT NOT NULL,
        role      TEXT DEFAULT 'editor',
        joined_at TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_org_members_user ON org_members(user_id);
      CREATE INDEX IF NOT EXISTS idx_org_members_org ON org_members(org_id);

      CREATE TABLE IF NOT EXISTS teams (
        id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id     TEXT NOT NULL,
        name       TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_teams_org ON teams(org_id);

      CREATE TABLE IF NOT EXISTS team_members (
        team_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role    TEXT DEFAULT 'member',
        PRIMARY KEY (team_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS org_invites (
        id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id     TEXT NOT NULL,
        email      TEXT NOT NULL,
        role       TEXT DEFAULT 'editor',
        token      TEXT UNIQUE NOT NULL,
        invited_by TEXT NOT NULL,
        accepted   INTEGER DEFAULT 0,
        expires_at TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_org_invites_token ON org_invites(token);
      CREATE INDEX IF NOT EXISTS idx_org_invites_org ON org_invites(org_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase 2.3: Knowledge Base (collections + articles, markdown, optional vector index)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_collections (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id      TEXT NOT NULL,
        name         TEXT NOT NULL,
        slug         TEXT NOT NULL,
        description  TEXT,
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now')),
        UNIQUE(user_id, slug)
      );
      CREATE INDEX IF NOT EXISTS idx_knowledge_collections_user ON knowledge_collections(user_id);

      CREATE TABLE IF NOT EXISTS knowledge_articles (
        id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id         TEXT NOT NULL,
        collection_id   TEXT REFERENCES knowledge_collections(id) ON DELETE CASCADE,
        title           TEXT NOT NULL,
        slug            TEXT NOT NULL,
        content         TEXT NOT NULL DEFAULT '',
        content_md      TEXT,
        tags            TEXT DEFAULT '[]',
        status          TEXT DEFAULT 'draft',
        vector_indexed  INTEGER DEFAULT 0,
        created_at      TEXT DEFAULT (datetime('now')),
        updated_at      TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_knowledge_articles_user ON knowledge_articles(user_id);
      CREATE INDEX IF NOT EXISTS idx_knowledge_articles_collection ON knowledge_articles(collection_id);
      CREATE INDEX IF NOT EXISTS idx_knowledge_articles_status ON knowledge_articles(status);

      CREATE TABLE IF NOT EXISTS knowledge_go_links (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id      TEXT NOT NULL,
        slug         TEXT NOT NULL,
        article_id   TEXT REFERENCES knowledge_articles(id) ON DELETE CASCADE,
        target_url   TEXT,
        description  TEXT,
        click_count  INTEGER DEFAULT 0,
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now')),
        UNIQUE(user_id, slug)
      );
      CREATE INDEX IF NOT EXISTS idx_go_links_user ON knowledge_go_links(user_id);
      CREATE INDEX IF NOT EXISTS idx_go_links_slug ON knowledge_go_links(slug);
    `);
  } catch (e) { /* already exists */ }

  // Phase 3.5: Agent Memory (three-tier: session, user, agent, org)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS agent_memories (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(12)))),
        org_id       TEXT NOT NULL,
        agent_id     TEXT,
        user_id      TEXT,
        scope        TEXT NOT NULL,
        memory_type  TEXT DEFAULT 'fact',
        key          TEXT,
        value        TEXT NOT NULL,
        embedding_id TEXT,
        source_run   TEXT,
        importance   REAL DEFAULT 0.5,
        access_count INTEGER DEFAULT 0,
        last_accessed TEXT,
        expires_at   TEXT,
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_memories_agent_scope ON agent_memories(agent_id, scope);
      CREATE INDEX IF NOT EXISTS idx_memories_user_agent ON agent_memories(user_id, agent_id);
      CREATE INDEX IF NOT EXISTS idx_memories_org ON agent_memories(org_id, scope);
      CREATE INDEX IF NOT EXISTS idx_memories_key ON agent_memories(agent_id, key);
    `);
  } catch (e) { /* already exists */ }

  // Phase 4.1: SSO configs (SAML & OIDC)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS sso_configs (
        id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id      TEXT NOT NULL,
        provider    TEXT NOT NULL,
        config      TEXT NOT NULL,
        is_active   INTEGER DEFAULT 1,
        created_at  TEXT DEFAULT (datetime('now')),
        updated_at  TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_sso_configs_org ON sso_configs(org_id);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_sso_configs_org_provider ON sso_configs(org_id, provider);
    `);
  } catch (e) { /* already exists */ }

  // Phase 4.2: Secret Vault — per-org key envelopes
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS key_envelopes (
        id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id     TEXT UNIQUE NOT NULL,
        envelope   TEXT NOT NULL,
        version    INTEGER DEFAULT 1,
        rotated_at TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_key_envelopes_org ON key_envelopes(org_id);
    `);
  } catch (e) { /* already exists */ }

  // Gruveon Pulse — project signal intelligence
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pulse_projects (
        id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id          TEXT NOT NULL,
        org_id           TEXT,
        name             TEXT NOT NULL,
        connector_id     TEXT NOT NULL,
        connector_instance_id TEXT NOT NULL,
        monitoring_email TEXT,
        config           TEXT NOT NULL DEFAULT '{}',
        status           TEXT DEFAULT 'active',
        last_ingested_at TEXT,
        created_at       TEXT DEFAULT (datetime('now')),
        updated_at       TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_projects_user ON pulse_projects(user_id);
      CREATE INDEX IF NOT EXISTS idx_pulse_projects_org ON pulse_projects(org_id);
      CREATE INDEX IF NOT EXISTS idx_pulse_projects_status ON pulse_projects(status);

      CREATE TABLE IF NOT EXISTS pulse_emails (
        id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id       TEXT NOT NULL,
        project_id    TEXT NOT NULL,
        external_id   TEXT NOT NULL,
        thread_id     TEXT,
        subject       TEXT,
        body_plain    TEXT,
        body_html     TEXT,
        sender_email  TEXT,
        sender_name   TEXT,
        to_recipients TEXT,
        received_at   TEXT NOT NULL,
        ingested_at   TEXT DEFAULT (datetime('now')),
        metadata      TEXT,
        UNIQUE(project_id, external_id)
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_emails_project ON pulse_emails(project_id);
      CREATE INDEX IF NOT EXISTS idx_pulse_emails_received ON pulse_emails(project_id, received_at DESC);

      CREATE TABLE IF NOT EXISTS pulse_signals (
        id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id     TEXT NOT NULL,
        project_id  TEXT NOT NULL,
        email_id    TEXT NOT NULL,
        signal_type TEXT NOT NULL,
        subtype     TEXT,
        confidence  REAL DEFAULT 1.0,
        snippet     TEXT,
        raw_span    TEXT,
        created_at  TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_signals_email ON pulse_signals(email_id);
      CREATE INDEX IF NOT EXISTS idx_pulse_signals_project ON pulse_signals(project_id);

      CREATE TABLE IF NOT EXISTS pulse_sentiments (
        id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id        TEXT NOT NULL,
        project_id     TEXT NOT NULL,
        email_id       TEXT NOT NULL,
        score          REAL NOT NULL,
        label          TEXT,
        velocity_delta REAL,
        created_at     TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_sentiments_email ON pulse_sentiments(email_id);
      CREATE INDEX IF NOT EXISTS idx_pulse_sentiments_project ON pulse_sentiments(project_id);

      CREATE TABLE IF NOT EXISTS pulse_health_scores (
        id            TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id       TEXT NOT NULL,
        project_id    TEXT NOT NULL,
        score         TEXT NOT NULL,
        score_numeric REAL NOT NULL,
        factors       TEXT NOT NULL,
        computed_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_health_project ON pulse_health_scores(project_id, computed_at DESC);

      CREATE TABLE IF NOT EXISTS pulse_executive_summaries (
        id               TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id          TEXT NOT NULL,
        project_id       TEXT NOT NULL,
        period_start     TEXT NOT NULL,
        period_end       TEXT NOT NULL,
        summary_text     TEXT NOT NULL,
        risk_themes      TEXT,
        suggested_actions TEXT,
        created_at       TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_summaries_project ON pulse_executive_summaries(project_id, period_end DESC);

      CREATE TABLE IF NOT EXISTS pulse_email_ingest_log (
        id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        project_id     TEXT NOT NULL,
        user_id        TEXT NOT NULL,
        status         TEXT NOT NULL DEFAULT 'success',
        new_count      INTEGER NOT NULL DEFAULT 0,
        skipped_count  INTEGER NOT NULL DEFAULT 0,
        error_message  TEXT,
        started_at     TEXT DEFAULT (datetime('now')),
        completed_at   TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_ingest_log_project ON pulse_email_ingest_log(project_id, started_at DESC);
    `);
  } catch (e) { /* already exists */ }

  // Pulse Dashboard Builder
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pulse_dashboards (
        id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        project_id  TEXT NOT NULL,
        user_id     TEXT NOT NULL,
        name        TEXT NOT NULL DEFAULT 'Untitled Dashboard',
        status      TEXT NOT NULL DEFAULT 'draft',
        created_at  TEXT DEFAULT (datetime('now')),
        updated_at  TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_dashboards_project ON pulse_dashboards(project_id);

      CREATE TABLE IF NOT EXISTS pulse_dashboard_components (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        dashboard_id TEXT NOT NULL,
        project_id   TEXT NOT NULL,
        type         TEXT NOT NULL DEFAULT 'kpi',
        x            INTEGER NOT NULL DEFAULT 0,
        y            INTEGER NOT NULL DEFAULT 0,
        w            INTEGER NOT NULL DEFAULT 4,
        h            INTEGER NOT NULL DEFAULT 3,
        title        TEXT,
        prompt       TEXT,
        config       TEXT NOT NULL DEFAULT '{}',
        last_result  TEXT,
        last_run_at  TEXT,
        created_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_dash_components ON pulse_dashboard_components(dashboard_id);
    `);
  } catch (e) { /* already exists */ }

  // Pulse Custom Signal Rules
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pulse_custom_rules (
        id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        project_id  TEXT NOT NULL,
        user_id     TEXT NOT NULL,
        name        TEXT NOT NULL,
        signal_type TEXT NOT NULL DEFAULT 'escalation',
        keywords    TEXT NOT NULL DEFAULT '[]',
        regex       TEXT,
        confidence  REAL NOT NULL DEFAULT 0.8,
        active      INTEGER NOT NULL DEFAULT 1,
        created_at  TEXT DEFAULT (datetime('now')),
        updated_at  TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_custom_rules_project ON pulse_custom_rules(project_id, active);
    `);
  } catch (e) { /* already exists */ }

  // Phase 9B: Pulse Action Items
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pulse_action_items (
        id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        project_id  TEXT NOT NULL REFERENCES pulse_projects(id) ON DELETE CASCADE,
        user_id     TEXT NOT NULL,
        summary_id  TEXT,
        title       TEXT NOT NULL,
        notes       TEXT,
        status      TEXT NOT NULL DEFAULT 'open',
        priority    TEXT NOT NULL DEFAULT 'medium',
        due_date    TEXT,
        created_at  TEXT DEFAULT (datetime('now')),
        updated_at  TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_action_items_project ON pulse_action_items(project_id, status);
    `);
  } catch (e) { /* already exists */ }

  // Phase 9C: Pulse Notes
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pulse_notes (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        project_id   TEXT NOT NULL REFERENCES pulse_projects(id) ON DELETE CASCADE,
        user_id      TEXT NOT NULL,
        entity_type  TEXT NOT NULL,
        entity_id    TEXT NOT NULL,
        body         TEXT NOT NULL,
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_notes_entity ON pulse_notes(entity_type, entity_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase 9C: Signal feedback columns
  try { db.exec(`ALTER TABLE pulse_signals ADD COLUMN feedback TEXT`); } catch {}
  try { db.exec(`ALTER TABLE pulse_signals ADD COLUMN feedback_at TEXT`); } catch {}
  try { db.exec(`ALTER TABLE pulse_signals ADD COLUMN feedback_by TEXT`); } catch {}

  // Phase 10A: SLA rules table
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS pulse_sla_rules (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        project_id   TEXT NOT NULL REFERENCES pulse_projects(id) ON DELETE CASCADE,
        user_id      TEXT NOT NULL,
        name         TEXT NOT NULL,
        window_hours INTEGER NOT NULL DEFAULT 24,
        applies_to   TEXT NOT NULL DEFAULT 'all',
        alert_email  TEXT,
        active       INTEGER DEFAULT 1,
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_pulse_sla_rules_project ON pulse_sla_rules(project_id, active);
    `);
  } catch (e) { /* already exists */ }

  // Phase 10A: SLA + reply tracking columns on pulse_emails
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN replied_at TEXT`); } catch {}
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN reply_message_id TEXT`); } catch {}
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN sla_alerted_at TEXT`); } catch {}

  // Phase 10A: Digest toggle on pulse_projects
  try { db.exec(`ALTER TABLE pulse_projects ADD COLUMN digest_enabled INTEGER DEFAULT 1`); } catch {}

  // Phase 10B: Signal deduplication unique index
  try { db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_pulse_signals_dedup ON pulse_signals(email_id, signal_type, subtype)`); } catch {}
  // Phase 10B: Sentiment deduplication unique index (one sentiment per email)
  try { db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_pulse_sentiments_dedup ON pulse_sentiments(email_id)`); } catch {}
  // Phase 10B: Soft-delete column on pulse_projects
  try { db.exec(`ALTER TABLE pulse_projects ADD COLUMN deleted_at TEXT`); } catch {}
  // Phase 10B: message_id column for external reply detection
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN message_id TEXT`); } catch {}

  // Phase 10C: Performance indexes
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_pulse_signals_project_created ON pulse_signals(project_id, created_at DESC)`); } catch {}

  // Phase 11: Context-aware signal scoring
  // closing_only: appreciation signals suppressed because they appeared only in email closing
  // (social convention "Thank you" / "Best regards") or co-occurred with an escalation signal.
  try { db.exec(`ALTER TABLE pulse_signals ADD COLUMN closing_only INTEGER DEFAULT 0`); } catch {}
  // Phase 12: Store LLM intent classification result on each email
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN llm_intent TEXT`); } catch {}
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN llm_reason TEXT`); } catch {}
  try { db.exec(`ALTER TABLE pulse_emails ADD COLUMN llm_confidence REAL`); } catch {}
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_pulse_emails_replied ON pulse_emails(project_id, replied_at)`); } catch {}
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_pulse_emails_message_id ON pulse_emails(project_id, message_id)`); } catch {}
  try { db.exec(`CREATE INDEX IF NOT EXISTS idx_pulse_health_project_computed ON pulse_health_scores(project_id, computed_at DESC)`); } catch {}

  // Phase 3.1: Gruveon Workflow Engine — graph-based workflows
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS gruveon_workflows (
        id                   TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id              TEXT NOT NULL,
        org_id               TEXT,
        name                 TEXT NOT NULL,
        description          TEXT,
        definition           TEXT NOT NULL DEFAULT '{"nodes":[],"edges":[]}',
        trigger_type         TEXT DEFAULT 'manual',
        webhook_token        TEXT,
        cron_expr            TEXT,
        cron_timezone        TEXT DEFAULT 'UTC',
        is_active            INTEGER DEFAULT 1,
        version              INTEGER DEFAULT 1,
        tags                 TEXT DEFAULT '[]',
        error_workflow_id    TEXT,
        retry_config         TEXT DEFAULT '{"maxRetries":0,"retryDelay":1000}',
        created_at           TEXT DEFAULT (datetime('now')),
        updated_at           TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_gruveon_workflows_user ON gruveon_workflows(user_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_workflows_org ON gruveon_workflows(org_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_workflows_webhook ON gruveon_workflows(webhook_token);

      CREATE TABLE IF NOT EXISTS gruveon_workflow_runs (
        id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        workflow_id    TEXT NOT NULL,
        user_id        TEXT NOT NULL,
        status         TEXT DEFAULT 'pending',
        trigger_type   TEXT DEFAULT 'manual',
        trigger_input  TEXT,
        node_statuses  TEXT DEFAULT '[]',
        final_output   TEXT,
        error          TEXT,
        started_at     TEXT DEFAULT (datetime('now')),
        completed_at   TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_gruveon_runs_workflow ON gruveon_workflow_runs(workflow_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_runs_user ON gruveon_workflow_runs(user_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_runs_status ON gruveon_workflow_runs(status);

      CREATE TABLE IF NOT EXISTS gruveon_workflow_schedules (
        id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        workflow_id    TEXT NOT NULL,
        user_id        TEXT NOT NULL,
        cron_expr      TEXT NOT NULL,
        timezone       TEXT DEFAULT 'UTC',
        is_active      INTEGER DEFAULT 1,
        last_run_at    TEXT,
        next_run_at    TEXT,
        run_count      INTEGER DEFAULT 0,
        created_at     TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_gruveon_schedules_workflow ON gruveon_workflow_schedules(workflow_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_schedules_next ON gruveon_workflow_schedules(next_run_at) WHERE is_active = 1;
    `);
  } catch (e) { /* already exists */ }

  // Phase E.2: Error Workflow Handler - migration for existing tables
  try { db.exec(`ALTER TABLE gruveon_workflows ADD COLUMN error_workflow_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE gruveon_workflows ADD COLUMN retry_config TEXT DEFAULT '{"maxRetries":0,"retryDelay":1000}'`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE gruveon_workflow_runs ADD COLUMN retry_count INTEGER DEFAULT 0`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE gruveon_workflow_runs ADD COLUMN parent_run_id TEXT`); } catch (e) { /* already added */ }
  try { db.exec(`ALTER TABLE gruveon_workflow_runs ADD COLUMN error_handled INTEGER DEFAULT 0`); } catch (e) { /* already added */ }

  // Phase 5.3: Gruveon Build — no-code app builder
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS build_apps (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id      TEXT NOT NULL,
        org_id       TEXT,
        name         TEXT NOT NULL,
        description  TEXT,
        icon         TEXT DEFAULT 'layout',
        status       TEXT DEFAULT 'draft',
        canvas       TEXT DEFAULT '[]',
        data_sources TEXT DEFAULT '[]',
        logic        TEXT DEFAULT '[]',
        settings     TEXT DEFAULT '{}',
        published_at TEXT,
        published_url TEXT,
        embed_key    TEXT,
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_build_apps_user ON build_apps(user_id);
      CREATE INDEX IF NOT EXISTS idx_build_apps_org ON build_apps(org_id);
      CREATE INDEX IF NOT EXISTS idx_build_apps_embed ON build_apps(embed_key);

      CREATE TABLE IF NOT EXISTS build_app_versions (
        id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        app_id     TEXT NOT NULL,
        version    INTEGER NOT NULL,
        canvas     TEXT NOT NULL,
        data_sources TEXT NOT NULL,
        logic      TEXT NOT NULL,
        settings   TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(app_id, version)
      );
      CREATE INDEX IF NOT EXISTS idx_build_versions_app ON build_app_versions(app_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase 3.3: Gruveon Connector Framework — credentials vault & connector instances
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS gruveon_credentials (
        id                   TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id              TEXT NOT NULL,
        org_id               TEXT,
        connector_id         TEXT NOT NULL,
        name                 TEXT NOT NULL,
        auth_type            TEXT NOT NULL,
        encrypted_data       TEXT NOT NULL,
        iv                   TEXT NOT NULL,
        access_token_expiry  TEXT,
        refresh_token_expiry TEXT,
        created_at           TEXT DEFAULT (datetime('now')),
        updated_at           TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_gruveon_credentials_user ON gruveon_credentials(user_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_credentials_connector ON gruveon_credentials(connector_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_credentials_org ON gruveon_credentials(org_id);

      CREATE TABLE IF NOT EXISTS gruveon_connector_instances (
        id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        connector_id    TEXT NOT NULL,
        user_id         TEXT NOT NULL,
        org_id          TEXT,
        name            TEXT NOT NULL,
        credential_id   TEXT NOT NULL,
        config          TEXT DEFAULT '{}',
        is_active       INTEGER DEFAULT 1,
        last_tested_at  TEXT,
        last_used_at    TEXT,
        created_at      TEXT DEFAULT (datetime('now')),
        updated_at      TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_gruveon_instances_user ON gruveon_connector_instances(user_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_instances_connector ON gruveon_connector_instances(connector_id);
      CREATE INDEX IF NOT EXISTS idx_gruveon_instances_org ON gruveon_connector_instances(org_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase D.1: Enterprise Graph (person/document relationships)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS graph_persons (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id       TEXT NOT NULL,
        email        TEXT NOT NULL,
        name         TEXT,
        title        TEXT,
        department   TEXT,
        manager_id   TEXT,
        profile_data TEXT DEFAULT '{}',
        external_ids TEXT DEFAULT '{}',
        created_at   TEXT DEFAULT (datetime('now')),
        updated_at   TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, email)
      );
      CREATE INDEX IF NOT EXISTS idx_graph_persons_org ON graph_persons(org_id);
      CREATE INDEX IF NOT EXISTS idx_graph_persons_email ON graph_persons(email);
      CREATE INDEX IF NOT EXISTS idx_graph_persons_manager ON graph_persons(manager_id);

      CREATE TABLE IF NOT EXISTS graph_documents (
        id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id          TEXT NOT NULL,
        source_type     TEXT NOT NULL,
        source_id       TEXT NOT NULL,
        title           TEXT,
        url             TEXT,
        collection_name TEXT,
        created_by      TEXT,
        created_at      TEXT DEFAULT (datetime('now')),
        updated_at      TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, source_type, source_id)
      );
      CREATE INDEX IF NOT EXISTS idx_graph_docs_org ON graph_documents(org_id);
      CREATE INDEX IF NOT EXISTS idx_graph_docs_source ON graph_documents(source_type, source_id);
      CREATE INDEX IF NOT EXISTS idx_graph_docs_creator ON graph_documents(created_by);

      CREATE TABLE IF NOT EXISTS graph_relationships (
        id             TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id         TEXT NOT NULL,
        from_type      TEXT NOT NULL,
        from_id        TEXT NOT NULL,
        to_type        TEXT NOT NULL,
        to_id          TEXT NOT NULL,
        relation_type  TEXT NOT NULL,
        weight         REAL DEFAULT 1.0,
        metadata       TEXT DEFAULT '{}',
        created_at     TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, from_type, from_id, to_type, to_id, relation_type)
      );
      CREATE INDEX IF NOT EXISTS idx_graph_rel_org ON graph_relationships(org_id);
      CREATE INDEX IF NOT EXISTS idx_graph_rel_from ON graph_relationships(from_type, from_id);
      CREATE INDEX IF NOT EXISTS idx_graph_rel_to ON graph_relationships(to_type, to_id);
      CREATE INDEX IF NOT EXISTS idx_graph_rel_type ON graph_relationships(relation_type);

      CREATE TABLE IF NOT EXISTS graph_teams (
        id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id     TEXT NOT NULL,
        name       TEXT NOT NULL,
        parent_id  TEXT,
        metadata   TEXT DEFAULT '{}',
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_graph_teams_org ON graph_teams(org_id);
      CREATE INDEX IF NOT EXISTS idx_graph_teams_parent ON graph_teams(parent_id);

      CREATE TABLE IF NOT EXISTS graph_topics (
        id         TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id     TEXT NOT NULL,
        name       TEXT NOT NULL,
        category   TEXT,
        metadata   TEXT DEFAULT '{}',
        created_at TEXT DEFAULT (datetime('now')),
        UNIQUE(org_id, name)
      );
      CREATE INDEX IF NOT EXISTS idx_graph_topics_org ON graph_topics(org_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase B.2: User Activity Tracking (for search personalization)
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_activity (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id      TEXT NOT NULL,
        org_id       TEXT,
        activity_type TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id   TEXT NOT NULL,
        resource_title TEXT,
        source_type   TEXT,
        collection_name TEXT,
        metadata      TEXT DEFAULT '{}',
        created_at    TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_user_activity_user ON user_activity(user_id, activity_type);
      CREATE INDEX IF NOT EXISTS idx_user_activity_resource ON user_activity(user_id, resource_type, resource_id);
      CREATE INDEX IF NOT EXISTS idx_user_activity_created ON user_activity(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_user_activity_source ON user_activity(user_id, source_type);

      CREATE TABLE IF NOT EXISTS user_click_signals (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id      TEXT NOT NULL,
        query        TEXT NOT NULL,
        clicked_id   TEXT NOT NULL,
        clicked_rank INTEGER,
        source_type  TEXT,
        created_at   TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_click_signals_user ON user_click_signals(user_id);
      CREATE INDEX IF NOT EXISTS idx_click_signals_query ON user_click_signals(query);

      CREATE TABLE IF NOT EXISTS user_source_preferences (
        id           TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        user_id      TEXT NOT NULL,
        source_type  TEXT NOT NULL,
        access_count INTEGER DEFAULT 1,
        last_accessed TEXT DEFAULT (datetime('now')),
        UNIQUE(user_id, source_type)
      );
      CREATE INDEX IF NOT EXISTS idx_source_pref_user ON user_source_preferences(user_id);
    `);
  } catch (e) { /* already exists */ }

  // Phase 4.1: Security Audit Log — comprehensive security event tracking
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS security_audit_log (
        id                TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        timestamp         TEXT NOT NULL,
        category          TEXT NOT NULL,
        action            TEXT NOT NULL,
        severity          TEXT NOT NULL DEFAULT 'info',
        user_id           TEXT,
        org_id            TEXT,
        resource_type     TEXT,
        resource_id       TEXT,
        details           TEXT DEFAULT '{}',
        ip_address        TEXT,
        user_agent        TEXT,
        session_id        TEXT,
        request_id        TEXT,
        duration          INTEGER,
        outcome           TEXT NOT NULL DEFAULT 'success',
        risk_score        REAL,
        created_at        TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_security_audit_timestamp ON security_audit_log(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_security_audit_user ON security_audit_log(user_id);
      CREATE INDEX IF NOT EXISTS idx_security_audit_org ON security_audit_log(org_id);
      CREATE INDEX IF NOT EXISTS idx_security_audit_category ON security_audit_log(category);
      CREATE INDEX IF NOT EXISTS idx_security_audit_severity ON security_audit_log(severity);
      CREATE INDEX IF NOT EXISTS idx_security_audit_risk ON security_audit_log(risk_score) WHERE risk_score >= 0.6;
    `);
  } catch (e) { /* already exists */ }

  // ── Converter: converted_items ──
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS converted_items (
        id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id          TEXT NOT NULL,
        user_id         TEXT NOT NULL,
        component_name  TEXT NOT NULL,
        component_type  TEXT NOT NULL DEFAULT 'apex_class',
        source_code     TEXT,
        converted_code  TEXT NOT NULL,
        target_crm      TEXT NOT NULL DEFAULT 'dynamics365',
        target_language TEXT NOT NULL DEFAULT 'C#',
        notes           TEXT,
        validate_result TEXT,
        input_tokens    INTEGER DEFAULT 0,
        output_tokens   INTEGER DEFAULT 0,
        model           TEXT,
        cost_usd        REAL DEFAULT 0,
        duration_ms     INTEGER DEFAULT 0,
        created_at      TEXT DEFAULT (datetime('now')),
        updated_at      TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_converted_items_org ON converted_items(org_id, created_at DESC);
    `);
    console.log('[database] converted_items table ready');
  } catch (e: any) { console.error('[database] converted_items error:', e?.message); }

  // ── Converter: deployment_logs ──
  try {
    db.exec(`
      CREATE TABLE IF NOT EXISTS deployment_logs (
        id              TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
        org_id          TEXT NOT NULL,
        user_id         TEXT NOT NULL,
        conversion_id   TEXT,
        component_name  TEXT,
        component_type  TEXT,
        target_crm      TEXT NOT NULL DEFAULT 'dynamics365',
        environment_id  TEXT,
        environment_name TEXT,
        status          TEXT NOT NULL DEFAULT 'pending',
        flow_id         TEXT,
        edit_url        TEXT,
        run_url         TEXT,
        error_message   TEXT,
        log_text        TEXT,
        deployed_at     TEXT,
        created_at      TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS idx_deployment_logs_org ON deployment_logs(org_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_deployment_logs_conversion ON deployment_logs(conversion_id);
    `);
    console.log('[database] deployment_logs table ready');
  } catch (e: any) { console.error('[database] deployment_logs error:', e?.message); }

  // ── Migrate: add log_text column if it doesn't exist yet ──
  try { db.exec(`ALTER TABLE deployment_logs ADD COLUMN log_text TEXT`); } catch { /* already exists */ }

  console.log('[database] SQLite schema ready');
}
