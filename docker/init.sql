-- ============================================
-- SF2D365 Migration Assistant
-- Complete Database Schema (All Phases)
-- ============================================

-- Enable extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================
-- Phase 1: Core Tables
-- ============================================

-- Users table
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE NOT NULL,
    name VARCHAR(255),
    avatar_url TEXT,
    google_id VARCHAR(255),
    password_hash VARCHAR(255),

    -- Subscription/Plan
    plan VARCHAR(50) DEFAULT 'free',

    -- Role & Approval (Phase 2A)
    role VARCHAR(50) DEFAULT 'user',
    approval_status VARCHAR(50) DEFAULT 'pending',
    approved_by UUID,
    approved_at TIMESTAMP WITH TIME ZONE,
    rejection_reason TEXT,

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    last_login_at TIMESTAMP WITH TIME ZONE,

    -- Status
    is_active BOOLEAN DEFAULT true,
    email_verified BOOLEAN DEFAULT false
);

-- Add self-referencing FK for approved_by after table creation
ALTER TABLE users ADD CONSTRAINT fk_users_approved_by FOREIGN KEY (approved_by) REFERENCES users(id);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_approval ON users(approval_status);

-- Salesforce Orgs table
CREATE TABLE salesforce_orgs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    -- Org Info
    org_id VARCHAR(255) NOT NULL,
    org_name VARCHAR(255),
    instance_url TEXT NOT NULL,

    -- OAuth Credentials (encrypted)
    client_id_encrypted TEXT NOT NULL,
    client_secret_encrypted TEXT NOT NULL,
    access_token_encrypted TEXT,
    refresh_token_encrypted TEXT,

    -- User Info
    sf_user_id VARCHAR(255),
    sf_username VARCHAR(255),

    -- Status
    connection_status VARCHAR(50) DEFAULT 'pending',
    last_sync_at TIMESTAMP WITH TIME ZONE,
    error_message TEXT,

    -- Metadata extraction status
    metadata_status VARCHAR(50) DEFAULT 'pending',

    -- Target CRM (Phase 7)
    target_crm_id UUID,

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

    UNIQUE(user_id, org_id)
);

CREATE INDEX idx_sf_orgs_user_id ON salesforce_orgs(user_id);
CREATE INDEX idx_sf_orgs_org_id ON salesforce_orgs(org_id);

-- Metadata Storage table
CREATE TABLE org_metadata (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,

    -- Metadata JSON
    metadata_json JSONB NOT NULL,

    -- Stats
    object_count INTEGER DEFAULT 0,
    field_count INTEGER DEFAULT 0,
    apex_class_count INTEGER DEFAULT 0,
    trigger_count INTEGER DEFAULT 0,
    flow_count INTEGER DEFAULT 0,

    -- Timestamps
    extracted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

    UNIQUE(org_id)
);

CREATE INDEX idx_metadata_json ON org_metadata USING GIN(metadata_json);

-- Chat Sessions table
CREATE TABLE chat_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    org_id UUID NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,

    title VARCHAR(255) DEFAULT 'New Chat',

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_chat_sessions_user ON chat_sessions(user_id);
CREATE INDEX idx_chat_sessions_org ON chat_sessions(org_id);

-- Chat Messages table
CREATE TABLE chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    session_id UUID NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,

    role VARCHAR(50) NOT NULL,
    content TEXT NOT NULL,

    -- Sources used for the response
    sources JSONB,

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_chat_messages_session ON chat_messages(session_id);
CREATE INDEX idx_chat_messages_created ON chat_messages(created_at);

-- Data sync status (Salesforce records -> app/vector DB for Wisdom AI)
CREATE TABLE IF NOT EXISTS org_data_sync (
    org_id UUID PRIMARY KEY REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
    status VARCHAR(50) DEFAULT 'pending',
    last_synced_at TIMESTAMP WITH TIME ZONE,
    error_message TEXT,
    object_count INTEGER DEFAULT 0,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Synced record data per object (labels + API names preserved)
CREATE TABLE IF NOT EXISTS org_synced_data (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
    object_api_name VARCHAR(255) NOT NULL,
    object_label VARCHAR(255),
    field_schema_json JSONB,
    records_json JSONB NOT NULL,
    record_count INTEGER DEFAULT 0,
    synced_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(org_id, object_api_name)
);
CREATE INDEX IF NOT EXISTS idx_org_synced_data_org ON org_synced_data(org_id);

-- Wisdom AI reports/dashboards (stored in app)
CREATE TABLE IF NOT EXISTS wisdom_reports (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    report_type VARCHAR(50) NOT NULL,
    config_json JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wisdom_reports_org ON wisdom_reports(org_id);
CREATE INDEX IF NOT EXISTS idx_wisdom_reports_user ON wisdom_reports(user_id);

-- Audit Log table
CREATE TABLE audit_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES users(id) ON DELETE SET NULL,

    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(100),
    resource_id UUID,

    details JSONB,
    ip_address INET,
    user_agent TEXT,

    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX idx_audit_logs_action ON audit_logs(action);
CREATE INDEX idx_audit_logs_created ON audit_logs(created_at);

-- ============================================
-- Phase 2A: Admin Panel
-- ============================================

-- System Settings table
CREATE TABLE system_settings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    key VARCHAR(100) UNIQUE NOT NULL,
    value JSONB NOT NULL,
    description TEXT,
    updated_by UUID REFERENCES users(id),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Default settings
INSERT INTO system_settings (key, value, description) VALUES
('require_approval', 'true', 'Require admin approval for new users'),
('max_orgs_per_user', '5', 'Maximum Salesforce orgs per user'),
('allowed_domains', '[]', 'Allowed email domains for signup (empty = all)'),
('maintenance_mode', 'false', 'Enable maintenance mode');

-- ============================================
-- Phase 4B: Document Learning
-- ============================================

-- Document Categories
CREATE TABLE document_categories (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL UNIQUE,
    description TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Uploaded Documents
CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

    -- Document Info
    name VARCHAR(255) NOT NULL,
    original_filename VARCHAR(255) NOT NULL,
    file_type VARCHAR(50) NOT NULL,
    file_size INTEGER NOT NULL,
    file_path TEXT,

    -- Classification
    category_id UUID REFERENCES document_categories(id),
    tags TEXT[],

    -- Processing Status
    status VARCHAR(50) DEFAULT 'pending',
    chunk_count INTEGER DEFAULT 0,
    error_message TEXT,

    -- Metadata
    source_url TEXT,
    version VARCHAR(50),

    -- Access Control
    is_global BOOLEAN DEFAULT true,
    uploaded_by UUID REFERENCES users(id),

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    processed_at TIMESTAMP WITH TIME ZONE
);

CREATE INDEX idx_documents_category ON documents(category_id);
CREATE INDEX idx_documents_status ON documents(status);

-- Document Chunks (for vector search)
CREATE TABLE document_chunks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,

    -- Chunk Content
    chunk_index INTEGER NOT NULL,
    content TEXT NOT NULL,
    content_hash VARCHAR(64),

    -- Chunk Metadata
    section_title TEXT,
    page_number INTEGER,

    -- Timestamps
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),

    UNIQUE(document_id, chunk_index)
);

CREATE INDEX idx_document_chunks_document ON document_chunks(document_id);

-- Pre-populated categories
INSERT INTO document_categories (name, description) VALUES
('D365 Plugin Development', 'IPlugin interface, plugin registration, execution context'),
('D365 Entity & Fields', 'Entity metadata, column types, relationships'),
('D365 SDK & API', 'Organization service, Web API, QueryExpression, FetchXML'),
('Power Automate', 'Cloud flows, Dataverse connector, triggers, actions'),
('Power Apps', 'Model-driven apps, canvas apps, custom pages'),
('Migration Guides', 'SF to D365 migration patterns, best practices'),
('Code Examples', 'C# plugin samples, conversion examples'),
('Salesforce Reference', 'Apex, SOQL, triggers, flows documentation');

-- ============================================
-- Phase 7: Multi-CRM Architecture
-- ============================================

-- Supported Target CRMs
CREATE TABLE target_crms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),

    name VARCHAR(100) NOT NULL UNIQUE,
    display_name VARCHAR(100) NOT NULL,
    logo_url TEXT,
    description TEXT,

    -- Features
    supports_custom_objects BOOLEAN DEFAULT true,
    supports_automation BOOLEAN DEFAULT true,
    supports_code BOOLEAN DEFAULT false,

    -- Status
    is_active BOOLEAN DEFAULT true,
    is_beta BOOLEAN DEFAULT false,

    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- CRM Object Mappings
CREATE TABLE crm_object_mappings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    target_crm_id UUID NOT NULL REFERENCES target_crms(id),

    salesforce_object VARCHAR(100) NOT NULL,
    target_object VARCHAR(100) NOT NULL,
    target_object_label VARCHAR(100),

    notes TEXT,
    requires_custom BOOLEAN DEFAULT false,

    UNIQUE(target_crm_id, salesforce_object)
);

-- CRM Field Type Mappings
CREATE TABLE crm_field_type_mappings (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    target_crm_id UUID NOT NULL REFERENCES target_crms(id),

    salesforce_type VARCHAR(100) NOT NULL,
    target_type VARCHAR(100) NOT NULL,

    notes TEXT,

    UNIQUE(target_crm_id, salesforce_type)
);

-- Add FK from salesforce_orgs to target_crms
ALTER TABLE salesforce_orgs ADD CONSTRAINT fk_sf_orgs_target_crm
    FOREIGN KEY (target_crm_id) REFERENCES target_crms(id);

-- Seed Target CRMs
INSERT INTO target_crms (name, display_name, supports_code, description) VALUES
('dynamics365', 'Microsoft Dynamics 365', true, 'Full migration with C# plugin conversion'),
('hubspot', 'HubSpot CRM', false, 'Objects, fields, and workflow conversion'),
('zoho', 'Zoho CRM', true, 'Objects, fields, and Deluge script conversion'),
('pipedrive', 'Pipedrive', false, 'Basic object and field migration'),
('freshsales', 'Freshsales', false, 'Objects, fields, and workflow conversion');

-- Seed Object Mappings: Dynamics 365
INSERT INTO crm_object_mappings (target_crm_id, salesforce_object, target_object, target_object_label) VALUES
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Account', 'account', 'Account'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Contact', 'contact', 'Contact'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Lead', 'lead', 'Lead'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Opportunity', 'opportunity', 'Opportunity'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Case', 'incident', 'Case'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Task', 'task', 'Task'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Event', 'appointment', 'Appointment'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Campaign', 'campaign', 'Campaign'),
((SELECT id FROM target_crms WHERE name = 'dynamics365'), 'Product2', 'product', 'Product');

-- Seed Object Mappings: HubSpot
INSERT INTO crm_object_mappings (target_crm_id, salesforce_object, target_object, target_object_label) VALUES
((SELECT id FROM target_crms WHERE name = 'hubspot'), 'Account', 'company', 'Company'),
((SELECT id FROM target_crms WHERE name = 'hubspot'), 'Contact', 'contact', 'Contact'),
((SELECT id FROM target_crms WHERE name = 'hubspot'), 'Lead', 'contact', 'Contact (with lifecycle)'),
((SELECT id FROM target_crms WHERE name = 'hubspot'), 'Opportunity', 'deal', 'Deal'),
((SELECT id FROM target_crms WHERE name = 'hubspot'), 'Case', 'ticket', 'Ticket');

-- Seed Object Mappings: Zoho
INSERT INTO crm_object_mappings (target_crm_id, salesforce_object, target_object, target_object_label) VALUES
((SELECT id FROM target_crms WHERE name = 'zoho'), 'Account', 'Accounts', 'Account'),
((SELECT id FROM target_crms WHERE name = 'zoho'), 'Contact', 'Contacts', 'Contact'),
((SELECT id FROM target_crms WHERE name = 'zoho'), 'Lead', 'Leads', 'Lead'),
((SELECT id FROM target_crms WHERE name = 'zoho'), 'Opportunity', 'Deals', 'Deal'),
((SELECT id FROM target_crms WHERE name = 'zoho'), 'Case', 'Cases', 'Case');

-- ============================================
-- Deployment History
-- ============================================

CREATE TABLE deployment_history (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    -- What was deployed
    entity_name TEXT NOT NULL,
    entity_display_name TEXT,
    entity_logical_name TEXT,
    is_custom_entity BOOLEAN DEFAULT FALSE,

    -- Results
    fields_deployed INTEGER DEFAULT 0,
    fields_errored INTEGER DEFAULT 0,
    fields_skipped INTEGER DEFAULT 0,
    entity_created BOOLEAN DEFAULT FALSE,
    success BOOLEAN DEFAULT FALSE,

    -- Error details
    errors TEXT,
    details TEXT,

    -- Timestamps
    deployed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_deployment_history_org ON deployment_history(org_id);
CREATE INDEX idx_deployment_history_deployed ON deployment_history(deployed_at DESC);

-- ============================================
-- Deployment Plans
-- ============================================

CREATE TABLE deployment_plans (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    org_id UUID NOT NULL REFERENCES salesforce_orgs(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    description TEXT,
    status VARCHAR(50) DEFAULT 'draft',
    total_items INTEGER DEFAULT 0,
    completed_items INTEGER DEFAULT 0,
    failed_items INTEGER DEFAULT 0,
    deployed_at TIMESTAMP WITH TIME ZONE,
    duration_ms INTEGER,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE TABLE deployment_plan_items (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    plan_id UUID NOT NULL REFERENCES deployment_plans(id) ON DELETE CASCADE,
    item_type VARCHAR(50) NOT NULL,
    item_name VARCHAR(255) NOT NULL,
    item_key VARCHAR(255) NOT NULL,
    sort_order INTEGER DEFAULT 0,
    config JSONB NOT NULL,
    status VARCHAR(50) DEFAULT 'pending',
    result JSONB,
    error_message TEXT,
    started_at TIMESTAMP WITH TIME ZONE,
    completed_at TIMESTAMP WITH TIME ZONE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(plan_id, item_key)
);

CREATE INDEX idx_deployment_plans_org ON deployment_plans(org_id);
CREATE INDEX idx_deployment_plans_user ON deployment_plans(user_id);
CREATE INDEX idx_plan_items_plan ON deployment_plan_items(plan_id);

-- ============================================
-- LLM Usage Logs
-- ============================================

CREATE TABLE llm_usage_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    org_id UUID REFERENCES salesforce_orgs(id) ON DELETE SET NULL,
    call_type VARCHAR(50) NOT NULL,
    provider VARCHAR(100),
    model VARCHAR(100),
    input_tokens INTEGER DEFAULT 0,
    output_tokens INTEGER DEFAULT 0,
    total_tokens INTEGER DEFAULT 0,
    cost_usd DOUBLE PRECISION DEFAULT 0,
    duration_ms INTEGER,
    status VARCHAR(50) DEFAULT 'success',
    error_message TEXT,
    metadata JSONB,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_llm_usage_user ON llm_usage_logs(user_id);
CREATE INDEX idx_llm_usage_org ON llm_usage_logs(org_id);
CREATE INDEX idx_llm_usage_created ON llm_usage_logs(created_at DESC);
CREATE INDEX idx_llm_usage_call_type ON llm_usage_logs(call_type);

-- ============================================
-- Vector DB Configurations (Pinecone / Qdrant)
-- ============================================

CREATE TABLE vector_configs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    provider VARCHAR(50) NOT NULL CHECK (provider IN ('pinecone', 'qdrant')),
    api_key_encrypted TEXT NOT NULL,
    url TEXT,
    display_name TEXT,
    is_default BOOLEAN DEFAULT false,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX idx_vector_configs_user ON vector_configs(user_id);

-- ============================================
-- Seed Admin User (optional - for first login)
-- ============================================
-- The first user who logs in via Google OAuth will be created automatically.
-- To make a user admin, run:
-- UPDATE users SET role = 'admin', approval_status = 'approved' WHERE email = 'your-email@example.com';

-- ============================================
-- Done!
-- ============================================
