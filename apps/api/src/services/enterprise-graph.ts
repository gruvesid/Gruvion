/**
 * Phase D.1: Enterprise Graph Service
 * 
 * Manages person/document relationships for intelligent search:
 * - Entity types: Person, Document, Team, Topic
 * - Relationship types: authored, edited, viewed, member_of, reports_to, relates_to, tagged_with
 * - Entity resolution for person identity mapping across systems
 */

import { query } from './database';

// ─── Types ───

export type EntityType = 'person' | 'document' | 'team' | 'topic';
export type RelationType = 
  | 'authored' 
  | 'edited' 
  | 'viewed' 
  | 'mentioned_in'
  | 'member_of' 
  | 'reports_to' 
  | 'relates_to' 
  | 'tagged_with'
  | 'sourced_from';

export interface GraphPerson {
  id: string;
  org_id: string;
  email: string;
  name: string | null;
  title: string | null;
  department: string | null;
  manager_id: string | null;
  profile_data: Record<string, unknown>;
  external_ids: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface GraphDocument {
  id: string;
  org_id: string;
  source_type: string;
  source_id: string;
  title: string | null;
  url: string | null;
  collection_name: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GraphRelationship {
  id: string;
  org_id: string;
  from_type: EntityType;
  from_id: string;
  to_type: EntityType;
  to_id: string;
  relation_type: RelationType;
  weight: number;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface GraphTeam {
  id: string;
  org_id: string;
  name: string;
  parent_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface GraphTopic {
  id: string;
  org_id: string;
  name: string;
  category: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ─── Person Operations ───

export async function upsertPerson(
  orgId: string,
  data: {
    email: string;
    name?: string;
    title?: string;
    department?: string;
    managerId?: string;
    profileData?: Record<string, unknown>;
    externalIds?: Record<string, string>;
  }
): Promise<GraphPerson> {
  const existing = await getPersonByEmail(orgId, data.email);
  
  if (existing) {
    // Update existing
    const profileData = { ...existing.profile_data, ...data.profileData };
    const externalIds = { ...existing.external_ids, ...data.externalIds };
    
    await query(
      `UPDATE graph_persons SET 
        name = COALESCE(?, name),
        title = COALESCE(?, title),
        department = COALESCE(?, department),
        manager_id = COALESCE(?, manager_id),
        profile_data = ?,
        external_ids = ?,
        updated_at = datetime('now')
       WHERE id = ?`,
      [
        data.name ?? null,
        data.title ?? null,
        data.department ?? null,
        data.managerId ?? null,
        JSON.stringify(profileData),
        JSON.stringify(externalIds),
        existing.id,
      ]
    );
    return (await getPersonById(existing.id))!;
  }

  // Insert new
  const { rows } = await query(
    `INSERT INTO graph_persons (org_id, email, name, title, department, manager_id, profile_data, external_ids)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     RETURNING *`,
    [
      orgId,
      data.email.toLowerCase(),
      data.name ?? null,
      data.title ?? null,
      data.department ?? null,
      data.managerId ?? null,
      JSON.stringify(data.profileData ?? {}),
      JSON.stringify(data.externalIds ?? {}),
    ]
  );
  const row = (rows as any[])[0];
  return parsePerson(row);
}

export async function getPersonById(id: string): Promise<GraphPerson | null> {
  const { rows } = await query('SELECT * FROM graph_persons WHERE id = ?', [id]);
  const row = rows[0] as any;
  return row ? parsePerson(row) : null;
}

export async function getPersonByEmail(orgId: string, email: string): Promise<GraphPerson | null> {
  const { rows } = await query(
    'SELECT * FROM graph_persons WHERE org_id = ? AND email = ?',
    [orgId, email.toLowerCase()]
  );
  const row = rows[0] as any;
  return row ? parsePerson(row) : null;
}

export async function listPersons(orgId: string, opts?: { limit?: number; offset?: number }): Promise<GraphPerson[]> {
  const limit = Math.min(opts?.limit ?? 100, 500);
  const offset = opts?.offset ?? 0;
  const { rows } = await query(
    'SELECT * FROM graph_persons WHERE org_id = ? ORDER BY name LIMIT ? OFFSET ?',
    [orgId, limit, offset]
  );
  return (rows as any[]).map(parsePerson);
}

function parsePerson(row: any): GraphPerson {
  return {
    ...row,
    profile_data: typeof row.profile_data === 'string' ? JSON.parse(row.profile_data) : row.profile_data || {},
    external_ids: typeof row.external_ids === 'string' ? JSON.parse(row.external_ids) : row.external_ids || {},
  };
}

// ─── Document Operations ───

export async function upsertDocument(
  orgId: string,
  data: {
    sourceType: string;
    sourceId: string;
    title?: string;
    url?: string;
    collectionName?: string;
    createdBy?: string;
  }
): Promise<GraphDocument> {
  const existing = await getDocumentBySource(orgId, data.sourceType, data.sourceId);
  
  if (existing) {
    await query(
      `UPDATE graph_documents SET 
        title = COALESCE(?, title),
        url = COALESCE(?, url),
        collection_name = COALESCE(?, collection_name),
        created_by = COALESCE(?, created_by),
        updated_at = datetime('now')
       WHERE id = ?`,
      [data.title ?? null, data.url ?? null, data.collectionName ?? null, data.createdBy ?? null, existing.id]
    );
    return (await getDocumentById(existing.id))!;
  }

  const { rows } = await query(
    `INSERT INTO graph_documents (org_id, source_type, source_id, title, url, collection_name, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     RETURNING *`,
    [orgId, data.sourceType, data.sourceId, data.title ?? null, data.url ?? null, data.collectionName ?? null, data.createdBy ?? null]
  );
  return (rows as any[])[0] as GraphDocument;
}

export async function getDocumentById(id: string): Promise<GraphDocument | null> {
  const { rows } = await query('SELECT * FROM graph_documents WHERE id = ?', [id]);
  return (rows[0] as GraphDocument) ?? null;
}

export async function getDocumentBySource(orgId: string, sourceType: string, sourceId: string): Promise<GraphDocument | null> {
  const { rows } = await query(
    'SELECT * FROM graph_documents WHERE org_id = ? AND source_type = ? AND source_id = ?',
    [orgId, sourceType, sourceId]
  );
  return (rows[0] as GraphDocument) ?? null;
}

// ─── Relationship Operations ───

export async function createRelationship(
  orgId: string,
  data: {
    fromType: EntityType;
    fromId: string;
    toType: EntityType;
    toId: string;
    relationType: RelationType;
    weight?: number;
    metadata?: Record<string, unknown>;
  }
): Promise<GraphRelationship> {
  // Use upsert to handle duplicates
  const { rows } = await query(
    `INSERT INTO graph_relationships (org_id, from_type, from_id, to_type, to_id, relation_type, weight, metadata)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(org_id, from_type, from_id, to_type, to_id, relation_type) 
     DO UPDATE SET weight = ?, metadata = ?, created_at = datetime('now')
     RETURNING *`,
    [
      orgId,
      data.fromType,
      data.fromId,
      data.toType,
      data.toId,
      data.relationType,
      data.weight ?? 1.0,
      JSON.stringify(data.metadata ?? {}),
      data.weight ?? 1.0,
      JSON.stringify(data.metadata ?? {}),
    ]
  );
  const row = (rows as any[])[0];
  return parseRelationship(row);
}

export async function getRelationshipsFrom(
  orgId: string,
  fromType: EntityType,
  fromId: string,
  relationType?: RelationType
): Promise<GraphRelationship[]> {
  let sql = 'SELECT * FROM graph_relationships WHERE org_id = ? AND from_type = ? AND from_id = ?';
  const params: unknown[] = [orgId, fromType, fromId];
  
  if (relationType) {
    sql += ' AND relation_type = ?';
    params.push(relationType);
  }
  
  const { rows } = await query(sql, params);
  return (rows as any[]).map(parseRelationship);
}

export async function getRelationshipsTo(
  orgId: string,
  toType: EntityType,
  toId: string,
  relationType?: RelationType
): Promise<GraphRelationship[]> {
  let sql = 'SELECT * FROM graph_relationships WHERE org_id = ? AND to_type = ? AND to_id = ?';
  const params: unknown[] = [orgId, toType, toId];
  
  if (relationType) {
    sql += ' AND relation_type = ?';
    params.push(relationType);
  }
  
  const { rows } = await query(sql, params);
  return (rows as any[]).map(parseRelationship);
}

function parseRelationship(row: any): GraphRelationship {
  return {
    ...row,
    metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
  };
}

// ─── Team Operations ───

export async function upsertTeam(
  orgId: string,
  data: { name: string; parentId?: string; metadata?: Record<string, unknown> }
): Promise<GraphTeam> {
  const { rows } = await query(
    `INSERT INTO graph_teams (org_id, name, parent_id, metadata)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(org_id, name) DO UPDATE SET parent_id = ?, metadata = ?
     RETURNING *`,
    [
      orgId,
      data.name,
      data.parentId ?? null,
      JSON.stringify(data.metadata ?? {}),
      data.parentId ?? null,
      JSON.stringify(data.metadata ?? {}),
    ]
  );
  const row = (rows as any[])[0];
  return parseTeam(row);
}

export async function getTeamMembers(orgId: string, teamId: string): Promise<GraphPerson[]> {
  const { rows } = await query(
    `SELECT p.* FROM graph_persons p
     JOIN graph_relationships r ON r.from_type = 'person' AND r.from_id = p.id
     WHERE r.org_id = ? AND r.to_type = 'team' AND r.to_id = ? AND r.relation_type = 'member_of'`,
    [orgId, teamId]
  );
  return (rows as any[]).map(parsePerson);
}

function parseTeam(row: any): GraphTeam {
  return {
    ...row,
    metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
  };
}

// ─── Topic Operations ───

export async function upsertTopic(
  orgId: string,
  data: { name: string; category?: string; metadata?: Record<string, unknown> }
): Promise<GraphTopic> {
  const { rows } = await query(
    `INSERT INTO graph_topics (org_id, name, category, metadata)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(org_id, name) DO UPDATE SET category = COALESCE(?, category), metadata = ?
     RETURNING *`,
    [
      orgId,
      data.name,
      data.category ?? null,
      JSON.stringify(data.metadata ?? {}),
      data.category ?? null,
      JSON.stringify(data.metadata ?? {}),
    ]
  );
  const row = (rows as any[])[0];
  return parseTopic(row);
}

function parseTopic(row: any): GraphTopic {
  return {
    ...row,
    metadata: typeof row.metadata === 'string' ? JSON.parse(row.metadata) : row.metadata || {},
  };
}

// ─── Graph Queries ───

export async function getDocumentsByAuthor(orgId: string, personId: string): Promise<GraphDocument[]> {
  const { rows } = await query(
    `SELECT d.* FROM graph_documents d
     JOIN graph_relationships r ON r.to_type = 'document' AND r.to_id = d.id
     WHERE r.org_id = ? AND r.from_type = 'person' AND r.from_id = ? AND r.relation_type = 'authored'
     ORDER BY d.created_at DESC`,
    [orgId, personId]
  );
  return rows as GraphDocument[];
}

export async function getDocumentCollaborators(orgId: string, documentId: string): Promise<GraphPerson[]> {
  const { rows } = await query(
    `SELECT DISTINCT p.*, r.relation_type FROM graph_persons p
     JOIN graph_relationships r ON r.from_type = 'person' AND r.from_id = p.id
     WHERE r.org_id = ? AND r.to_type = 'document' AND r.to_id = ?
       AND r.relation_type IN ('authored', 'edited', 'viewed')
     ORDER BY r.weight DESC`,
    [orgId, documentId]
  );
  return (rows as any[]).map(parsePerson);
}

export async function getRelatedDocuments(orgId: string, documentId: string, limit: number = 10): Promise<GraphDocument[]> {
  const { rows } = await query(
    `SELECT d.* FROM graph_documents d
     JOIN graph_relationships r ON r.to_type = 'document' AND r.to_id = d.id
     WHERE r.org_id = ? AND r.from_type = 'document' AND r.from_id = ? AND r.relation_type = 'relates_to'
     ORDER BY r.weight DESC
     LIMIT ?`,
    [orgId, documentId, limit]
  );
  return rows as GraphDocument[];
}

export async function getPersonNetwork(orgId: string, personId: string): Promise<{
  reports: GraphPerson[];
  manager: GraphPerson | null;
  teammates: GraphPerson[];
}> {
  // Get direct reports
  const { rows: reportRows } = await query(
    `SELECT p.* FROM graph_persons p
     JOIN graph_relationships r ON r.from_type = 'person' AND r.from_id = p.id
     WHERE r.org_id = ? AND r.to_type = 'person' AND r.to_id = ? AND r.relation_type = 'reports_to'`,
    [orgId, personId]
  );
  
  // Get manager
  const { rows: managerRows } = await query(
    `SELECT p.* FROM graph_persons p
     JOIN graph_relationships r ON r.to_type = 'person' AND r.to_id = p.id
     WHERE r.org_id = ? AND r.from_type = 'person' AND r.from_id = ? AND r.relation_type = 'reports_to'`,
    [orgId, personId]
  );
  
  // Get teammates (same team)
  const { rows: teammateRows } = await query(
    `SELECT DISTINCT p.* FROM graph_persons p
     JOIN graph_relationships r1 ON r1.from_type = 'person' AND r1.from_id = p.id
     JOIN graph_relationships r2 ON r2.to_type = 'team' AND r2.to_id = r1.to_id
     WHERE r2.org_id = ? AND r2.from_type = 'person' AND r2.from_id = ?
       AND r1.relation_type = 'member_of' AND r2.relation_type = 'member_of'
       AND p.id != ?`,
    [orgId, personId, personId]
  );

  return {
    reports: (reportRows as any[]).map(parsePerson),
    manager: managerRows[0] ? parsePerson(managerRows[0] as any) : null,
    teammates: (teammateRows as any[]).map(parsePerson),
  };
}

// ─── Entity Resolution ───

export async function resolvePersonIdentity(
  orgId: string,
  identifiers: {
    email?: string;
    slackId?: string;
    googleId?: string;
    salesforceId?: string;
    [key: string]: string | undefined;
  }
): Promise<GraphPerson | null> {
  // Try email first
  if (identifiers.email) {
    const person = await getPersonByEmail(orgId, identifiers.email);
    if (person) return person;
  }
  
  // Try external IDs
  for (const [key, value] of Object.entries(identifiers)) {
    if (!value || key === 'email') continue;
    
    const { rows } = await query(
      `SELECT * FROM graph_persons WHERE org_id = ? AND json_extract(external_ids, '$.' || ?) = ?`,
      [orgId, key, value]
    );
    
    if (rows[0]) {
      return parsePerson(rows[0] as any);
    }
  }
  
  return null;
}

// ─── Graph Boost for Search ───

export interface GraphBoost {
  authoredBy: string[];
  editedBy: string[];
  teamMembers: string[];
  relatedTopics: string[];
}

export async function calculateGraphBoosts(
  orgId: string,
  userId: string
): Promise<{ documentBoosts: Record<string, number>; topicBoosts: Record<string, number> }> {
  const documentBoosts: Record<string, number> = {};
  const topicBoosts: Record<string, number> = {};

  // Get user's person record
  const { rows: personRows } = await query(
    'SELECT id FROM graph_persons WHERE org_id = ? AND external_ids LIKE ?',
    [orgId, `%"userId":"${userId}"%`]
  );
  
  if (!personRows[0]) {
    return { documentBoosts, topicBoosts };
  }
  
  const personId = (personRows[0] as any).id;

  // Boost documents authored by user (+0.2)
  const authored = await getDocumentsByAuthor(orgId, personId);
  for (const doc of authored) {
    documentBoosts[doc.source_id] = (documentBoosts[doc.source_id] || 0) + 0.2;
  }

  // Boost documents from teammates (+0.15)
  const { teammates } = await getPersonNetwork(orgId, personId);
  for (const teammate of teammates) {
    const teammateDocsFetch = await getDocumentsByAuthor(orgId, teammate.id);
    for (const doc of teammateDocsFetch) {
      documentBoosts[doc.source_id] = (documentBoosts[doc.source_id] || 0) + 0.15;
    }
  }

  // Boost topics user is interested in (+0.1)
  const topicRels = await getRelationshipsFrom(orgId, 'person', personId, 'tagged_with');
  for (const rel of topicRels) {
    topicBoosts[rel.to_id] = (topicBoosts[rel.to_id] || 0) + 0.1 * rel.weight;
  }

  return { documentBoosts, topicBoosts };
}
