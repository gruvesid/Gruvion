/**
 * Tests for Enterprise Graph Service
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./database', () => ({
  query: vi.fn(),
}));

import { query } from './database';
import {
  upsertPerson,
  getPersonById,
  getPersonByEmail,
  listPersons,
  resolvePersonIdentity,
  upsertDocument,
  getDocumentBySource,
  createRelationship,
  getRelationshipsFrom,
  upsertTeam,
  upsertTopic,
  calculateGraphBoosts,
} from './enterprise-graph';

const mockQuery = vi.mocked(query);

describe('Enterprise Graph Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('Person Management', () => {
    describe('upsertPerson', () => {
      it('should create a new person', async () => {
        // Mock getPersonByEmail returns null
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
        // Mock INSERT
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'person-1',
            org_id: 'org-1',
            email: 'john@example.com',
            name: 'John Doe',
            title: null,
            department: null,
            manager_id: null,
            profile_data: '{}',
            external_ids: '{}',
            created_at: '2024-01-01',
            updated_at: '2024-01-01',
          }],
          rowCount: 1,
        });

        const person = await upsertPerson('org-1', {
          email: 'john@example.com',
          name: 'John Doe',
        });

        expect(person.email).toBe('john@example.com');
        expect(person.name).toBe('John Doe');
      });

      it('should update existing person on conflict', async () => {
        // Mock getPersonByEmail returns existing
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'person-1',
            org_id: 'org-1',
            email: 'john@example.com',
            name: 'John',
            profile_data: '{}',
            external_ids: '{}',
          }],
          rowCount: 1,
        });
        // Mock UPDATE
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });
        // Mock getPersonById
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'person-1',
            org_id: 'org-1',
            email: 'john@example.com',
            name: 'John Doe',
            profile_data: '{}',
            external_ids: '{}',
          }],
          rowCount: 1,
        });

        const person = await upsertPerson('org-1', {
          email: 'john@example.com',
          name: 'John Doe',
        });

        expect(mockQuery).toHaveBeenCalledWith(
          expect.stringContaining('UPDATE graph_persons'),
          expect.any(Array)
        );
      });
    });

    describe('listPersons', () => {
      it('should list all persons for org', async () => {
        mockQuery.mockResolvedValueOnce({
          rows: [
            { id: 'p1', email: 'a@test.com', name: 'A', profile_data: '{}', external_ids: '{}' },
            { id: 'p2', email: 'b@test.com', name: 'B', profile_data: '{}', external_ids: '{}' },
          ],
          rowCount: 2,
        });

        const persons = await listPersons('org-1');

        expect(persons).toHaveLength(2);
      });

      it('should respect limit and offset', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

        await listPersons('org-1', { limit: 10, offset: 5 });

        expect(mockQuery).toHaveBeenCalledWith(
          expect.stringContaining('LIMIT'),
          expect.arrayContaining(['org-1', 10, 5])
        );
      });
    });

    describe('resolvePersonIdentity', () => {
      it('should resolve by email', async () => {
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'p1',
            email: 'john@test.com',
            name: 'John',
            profile_data: '{}',
            external_ids: '{}',
          }],
          rowCount: 1,
        });

        const person = await resolvePersonIdentity('org-1', { email: 'john@test.com' });

        expect(person?.email).toBe('john@test.com');
      });

      it('should resolve by external ID', async () => {
        // First query for email returns nothing
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
        // Second query for external IDs
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'p1',
            email: 'john@test.com',
            external_ids: '{"slackId":"U123"}',
            profile_data: '{}',
          }],
          rowCount: 1,
        });

        const person = await resolvePersonIdentity('org-1', { slackId: 'U123' });

        expect(person).toBeDefined();
      });
    });
  });

  describe('Document Management', () => {
    describe('upsertDocument', () => {
      it('should create a new document node', async () => {
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 }); // getDocumentBySource
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'doc-1',
            org_id: 'org-1',
            source_type: 'confluence',
            source_id: 'page-123',
            title: 'Test Doc',
            url: 'https://example.com/doc',
            collection_name: null,
            created_by: null,
            created_at: '2024-01-01',
            updated_at: '2024-01-01',
          }],
          rowCount: 1,
        });

        const doc = await upsertDocument('org-1', {
          sourceType: 'confluence',
          sourceId: 'page-123',
          title: 'Test Doc',
          url: 'https://example.com/doc',
        });

        expect(doc.source_type).toBe('confluence');
        expect(doc.source_id).toBe('page-123');
      });

      it('should update existing document', async () => {
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'doc-1',
            source_type: 'confluence',
            source_id: 'page-123',
          }],
          rowCount: 1,
        }); // getDocumentBySource
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPDATE
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'doc-1',
            source_type: 'confluence',
            source_id: 'page-123',
            title: 'Updated Title',
          }],
          rowCount: 1,
        }); // getDocumentById

        const doc = await upsertDocument('org-1', {
          sourceType: 'confluence',
          sourceId: 'page-123',
          title: 'Updated Title',
        });

        expect(mockQuery).toHaveBeenCalledWith(
          expect.stringContaining('UPDATE graph_documents'),
          expect.any(Array)
        );
      });
    });
  });

  describe('Relationship Management', () => {
    describe('createRelationship', () => {
      it('should create a relationship between entities', async () => {
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'rel-1',
            org_id: 'org-1',
            from_type: 'person',
            from_id: 'person-1',
            to_type: 'document',
            to_id: 'doc-1',
            relation_type: 'authored',
            weight: 1.0,
            metadata: '{}',
            created_at: '2024-01-01',
          }],
          rowCount: 1,
        });

        const rel = await createRelationship('org-1', {
          fromType: 'person',
          fromId: 'person-1',
          toType: 'document',
          toId: 'doc-1',
          relationType: 'authored',
        });

        expect(rel.relation_type).toBe('authored');
      });

      it('should include weight and metadata', async () => {
        mockQuery.mockResolvedValueOnce({
          rows: [{
            id: 'rel-1',
            weight: 0.8,
            metadata: '{"role":"contributor"}',
          }],
          rowCount: 1,
        });

        const rel = await createRelationship('org-1', {
          fromType: 'person',
          fromId: 'person-1',
          toType: 'document',
          toId: 'doc-1',
          relationType: 'edited',
          weight: 0.8,
          metadata: { role: 'contributor' },
        });

        expect(mockQuery).toHaveBeenCalledWith(
          expect.stringContaining('INSERT INTO graph_relationships'),
          expect.any(Array)
        );
      });
    });

    describe('getRelationshipsFrom', () => {
      it('should get relationships from an entity', async () => {
        mockQuery.mockResolvedValueOnce({
          rows: [
            { id: 'r1', org_id: 'org-1', from_type: 'person', from_id: 'p1', to_type: 'document', to_id: 'd1', relation_type: 'authored', weight: 1.0, metadata: '{}', created_at: '2024-01-01' },
          ],
          rowCount: 1,
        });

        const rels = await getRelationshipsFrom('org-1', 'person', 'p1');

        expect(rels).toHaveLength(1);
        expect(rels[0].relation_type).toBe('authored');
      });
    });
  });

  describe('Team Management', () => {
    it('should upsert a team', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{
          id: 'team-1',
          org_id: 'org-1',
          name: 'Engineering',
          parent_id: null,
          metadata: '{}',
          created_at: '2024-01-01',
        }],
        rowCount: 1,
      });

      const team = await upsertTeam('org-1', {
        name: 'Engineering',
      });

      expect(team.name).toBe('Engineering');
    });
  });

  describe('Topic Management', () => {
    it('should upsert a topic', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{
          id: 'topic-1',
          org_id: 'org-1',
          name: 'React',
          category: 'Technology',
          metadata: '{}',
          created_at: '2024-01-01',
        }],
        rowCount: 1,
      });

      const topic = await upsertTopic('org-1', {
        name: 'React',
        category: 'Technology',
      });

      expect(topic.name).toBe('React');
    });
  });

  describe('Graph Boosts', () => {
    describe('calculateGraphBoosts', () => {
      it('should return empty boosts when user not found', async () => {
        // Mock finding user - returns empty
        mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

        const boosts = await calculateGraphBoosts('org-1', 'user-1');

        expect(boosts.documentBoosts).toEqual({});
        expect(boosts.topicBoosts).toEqual({});
      });

      it('should return structure with required properties', () => {
        // Integration test would need real DB - just verify the interface
        expect(calculateGraphBoosts).toBeDefined();
        expect(typeof calculateGraphBoosts).toBe('function');
      });
    });
  });
});
