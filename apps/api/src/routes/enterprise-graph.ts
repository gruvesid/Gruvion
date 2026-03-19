/**
 * Phase D.1: Enterprise Graph API Routes
 * 
 * Manage person/document relationships and entity resolution.
 */

import { Hono } from 'hono';
import { authMiddleware, requirePermission } from '../middleware/auth';
import {
  upsertPerson,
  getPersonById,
  listPersons,
  upsertDocument,
  createRelationship,
  getRelationshipsFrom,
  getRelationshipsTo,
  upsertTeam,
  getTeamMembers,
  upsertTopic,
  getDocumentsByAuthor,
  getDocumentCollaborators,
  getRelatedDocuments,
  getPersonNetwork,
  resolvePersonIdentity,
  calculateGraphBoosts,
  type EntityType,
  type RelationType,
} from '../services/enterprise-graph';

const graph = new Hono();

// ─── Persons ───

graph.get('/graph/persons', authMiddleware, requirePermission('admin:read'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const orgId = c.req.query('orgId') || user.orgId;
  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const limit = parseInt(c.req.query('limit') || '100');
  const offset = parseInt(c.req.query('offset') || '0');

  const persons = await listPersons(orgId, { limit, offset });
  return c.json({ persons, count: persons.length });
});

graph.post('/graph/persons', authMiddleware, requirePermission('admin:write'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.orgId || user.orgId;

  if (!orgId || !body.email) {
    return c.json({ error: 'orgId and email required' }, 400);
  }

  try {
    const person = await upsertPerson(orgId, {
      email: body.email,
      name: body.name,
      title: body.title,
      department: body.department,
      managerId: body.managerId,
      profileData: body.profileData,
      externalIds: body.externalIds,
    });
    return c.json({ person });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

graph.get('/graph/persons/:id', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const person = await getPersonById(id);
  if (!person) return c.json({ error: 'Person not found' }, 404);
  return c.json({ person });
});

graph.get('/graph/persons/:id/network', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const id = c.req.param('id');
  const orgId = c.req.query('orgId') || user.orgId;
  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const network = await getPersonNetwork(orgId, id);
  return c.json(network);
});

graph.get('/graph/persons/:id/documents', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const id = c.req.param('id');
  const orgId = c.req.query('orgId') || user.orgId;
  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const documents = await getDocumentsByAuthor(orgId, id);
  return c.json({ documents, count: documents.length });
});

// ─── Documents ───

graph.post('/graph/documents', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.orgId || user.orgId;

  if (!orgId || !body.sourceType || !body.sourceId) {
    return c.json({ error: 'orgId, sourceType, and sourceId required' }, 400);
  }

  try {
    const doc = await upsertDocument(orgId, {
      sourceType: body.sourceType,
      sourceId: body.sourceId,
      title: body.title,
      url: body.url,
      collectionName: body.collectionName,
      createdBy: body.createdBy,
    });
    return c.json({ document: doc });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

graph.get('/graph/documents/:id/collaborators', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const id = c.req.param('id');
  const orgId = c.req.query('orgId') || user.orgId;
  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const collaborators = await getDocumentCollaborators(orgId, id);
  return c.json({ collaborators, count: collaborators.length });
});

graph.get('/graph/documents/:id/related', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const id = c.req.param('id');
  const orgId = c.req.query('orgId') || user.orgId;
  const limit = parseInt(c.req.query('limit') || '10');
  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const related = await getRelatedDocuments(orgId, id, limit);
  return c.json({ documents: related, count: related.length });
});

// ─── Relationships ───

graph.post('/graph/relationships', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.orgId || user.orgId;

  if (!orgId || !body.fromType || !body.fromId || !body.toType || !body.toId || !body.relationType) {
    return c.json({ error: 'Missing required fields' }, 400);
  }

  try {
    const rel = await createRelationship(orgId, {
      fromType: body.fromType as EntityType,
      fromId: body.fromId,
      toType: body.toType as EntityType,
      toId: body.toId,
      relationType: body.relationType as RelationType,
      weight: body.weight,
      metadata: body.metadata,
    });
    return c.json({ relationship: rel });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

graph.get('/graph/relationships', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const orgId = c.req.query('orgId') || user.orgId;
  const fromType = c.req.query('fromType') as EntityType | undefined;
  const fromId = c.req.query('fromId');
  const toType = c.req.query('toType') as EntityType | undefined;
  const toId = c.req.query('toId');
  const relationType = c.req.query('relationType') as RelationType | undefined;

  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  if (fromType && fromId) {
    const rels = await getRelationshipsFrom(orgId, fromType, fromId, relationType);
    return c.json({ relationships: rels, count: rels.length });
  }

  if (toType && toId) {
    const rels = await getRelationshipsTo(orgId, toType, toId, relationType);
    return c.json({ relationships: rels, count: rels.length });
  }

  return c.json({ error: 'Provide fromType+fromId or toType+toId' }, 400);
});

// ─── Teams ───

graph.post('/graph/teams', authMiddleware, requirePermission('admin:write'), async (c) => {
  const user = c.get('user') as { orgId?: string };
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.orgId || user.orgId;

  if (!orgId || !body.name) {
    return c.json({ error: 'orgId and name required' }, 400);
  }

  try {
    const team = await upsertTeam(orgId, {
      name: body.name,
      parentId: body.parentId,
      metadata: body.metadata,
    });
    return c.json({ team });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

graph.get('/graph/teams/:id/members', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const id = c.req.param('id');
  const orgId = c.req.query('orgId') || user.orgId;
  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const members = await getTeamMembers(orgId, id);
  return c.json({ members, count: members.length });
});

// ─── Topics ───

graph.post('/graph/topics', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.orgId || user.orgId;

  if (!orgId || !body.name) {
    return c.json({ error: 'orgId and name required' }, 400);
  }

  try {
    const topic = await upsertTopic(orgId, {
      name: body.name,
      category: body.category,
      metadata: body.metadata,
    });
    return c.json({ topic });
  } catch (e: any) {
    return c.json({ error: e.message }, 500);
  }
});

// ─── Entity Resolution ───

graph.post('/graph/resolve-person', authMiddleware, async (c) => {
  const user = c.get('user') as { orgId?: string };
  const body = await c.req.json().catch(() => ({}));
  const orgId = body.orgId || user.orgId;

  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const person = await resolvePersonIdentity(orgId, body.identifiers || body);
  if (!person) {
    return c.json({ found: false, person: null });
  }
  return c.json({ found: true, person });
});

// ─── Search Boosts ───

graph.get('/graph/boosts', authMiddleware, async (c) => {
  const user = c.get('user') as { id: string; orgId?: string };
  const orgId = c.req.query('orgId') || user.orgId;

  if (!orgId) return c.json({ error: 'orgId required' }, 400);

  const boosts = await calculateGraphBoosts(orgId, user.id);
  return c.json(boosts);
});

export default graph;
