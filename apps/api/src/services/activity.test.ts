/**
 * Tests for Activity/Personalization Service
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./database', () => ({
  query: vi.fn(),
}));

import { query } from './database';
import {
  recordActivity,
  recordClickSignal,
  getRecentlyViewed,
  getFrequentSources,
  getClickSignalsForQuery,
  getPersonalizationSignals,
  calculatePersonalizationBoosts,
  applyPersonalizationBoosts,
  deleteUserActivity,
} from './activity';

const mockQuery = vi.mocked(query);

describe('Activity/Personalization Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('recordActivity', () => {
    it('should record a view activity', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // INSERT
        .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // SELECT for upsert
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // INSERT preference

      await recordActivity('user-1', {
        activityType: 'view',
        resourceType: 'document',
        resourceId: 'doc-123',
        resourceTitle: 'Test Document',
        sourceType: 'confluence',
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO user_activity'),
        expect.arrayContaining(['user-1', 'view', 'document', 'doc-123'])
      );
    });

    it('should record activity without source type', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      await recordActivity('user-1', {
        activityType: 'search',
        resourceType: 'chunk',
        resourceId: 'q-1',
      });

      expect(mockQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe('recordClickSignal', () => {
    it('should record a click-through signal', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      await recordClickSignal('user-1', 'test query', 'doc-123', 3, 'confluence');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO user_click_signals'),
        ['user-1', 'test query', 'doc-123', 3, 'confluence']
      );
    });

    it('should record click signal without source type', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      await recordClickSignal('user-1', 'test query', 'doc-123', 1);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        ['user-1', 'test query', 'doc-123', 1, null]
      );
    });
  });

  describe('getRecentlyViewed', () => {
    it('should return recently viewed document IDs', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ resource_id: 'doc-1' }, { resource_id: 'doc-2' }],
        rowCount: 2,
      });

      const result = await getRecentlyViewed('user-1');

      expect(result).toHaveLength(2);
      expect(result).toContain('doc-1');
      expect(result).toContain('doc-2');
    });

    it('should respect limit and daysBack parameters', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      await getRecentlyViewed('user-1', 10, 7);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('LIMIT'),
        ['user-1', 7, 10]
      );
    });
  });

  describe('getFrequentSources', () => {
    it('should return frequent sources with access counts', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          { source_type: 'confluence', access_count: 100 },
          { source_type: 'drive', access_count: 75 },
        ],
        rowCount: 2,
      });

      const result = await getFrequentSources('user-1');

      expect(result).toHaveLength(2);
      expect(result[0].source_type).toBe('confluence');
      expect(result[0].access_count).toBe(100);
    });
  });

  describe('getClickSignalsForQuery', () => {
    it('should return click signals for a query', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ clicked_id: 'doc-1', clicked_rank: 2 }],
        rowCount: 1,
      });

      const result = await getClickSignalsForQuery('user-1', 'test query');

      expect(result).toHaveLength(1);
      expect(result[0].clicked_id).toBe('doc-1');
      expect(result[0].clicked_rank).toBe(2);
    });
  });

  describe('getPersonalizationSignals', () => {
    it('should aggregate all personalization signals', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [{ resource_id: 'doc-1' }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ source_type: 'confluence', access_count: 50 }], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [{ clicked_id: 'doc-1', clicked_rank: 1 }], rowCount: 1 });

      const result = await getPersonalizationSignals('user-1', 'test');

      expect(result).toHaveProperty('recentlyViewed');
      expect(result).toHaveProperty('frequentSources');
      expect(result).toHaveProperty('clickedResults');
      expect(result.recentlyViewed).toContain('doc-1');
    });

    it('should work without query text', async () => {
      mockQuery
        .mockResolvedValueOnce({ rows: [], rowCount: 0 })
        .mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await getPersonalizationSignals('user-1');

      expect(result.clickedResults).toHaveLength(0);
    });
  });

  describe('calculatePersonalizationBoosts', () => {
    it('should calculate boosts for recently viewed documents', () => {
      const signals = {
        recentlyViewed: ['doc-1', 'doc-2'],
        frequentSources: [],
        clickedResults: [],
      };

      const boosts = calculatePersonalizationBoosts(signals);

      expect(boosts.documentBoosts['doc-1']).toBe(0.3);
      expect(boosts.documentBoosts['doc-2']).toBe(0.3);
    });

    it('should calculate source preference boosts', () => {
      const signals = {
        recentlyViewed: [],
        frequentSources: [{ source_type: 'confluence', score: 0.5 }],
        clickedResults: [],
      };

      const boosts = calculatePersonalizationBoosts(signals);

      expect(boosts.sourceBoosts['confluence']).toBeCloseTo(0.075); // 0.15 * 0.5
    });

    it('should calculate click boosts', () => {
      const signals = {
        recentlyViewed: [],
        frequentSources: [],
        clickedResults: [{ query: 'test', clicked_id: 'doc-1' }],
      };

      const boosts = calculatePersonalizationBoosts(signals);

      expect(boosts.documentBoosts['doc-1']).toBe(0.15);
    });

    it('should combine multiple boost types', () => {
      const signals = {
        recentlyViewed: ['doc-1'],
        frequentSources: [],
        clickedResults: [{ query: 'test', clicked_id: 'doc-1' }],
      };

      const boosts = calculatePersonalizationBoosts(signals);

      expect(boosts.documentBoosts['doc-1']).toBeCloseTo(0.45); // 0.3 + 0.15
    });

    it('should return empty boosts when no signals', () => {
      const signals = {
        recentlyViewed: [],
        frequentSources: [],
        clickedResults: [],
      };

      const boosts = calculatePersonalizationBoosts(signals);

      expect(boosts.documentBoosts).toEqual({});
      expect(boosts.sourceBoosts).toEqual({});
    });
  });

  describe('applyPersonalizationBoosts', () => {
    it('should apply document boosts to search results', () => {
      const results = [
        { source_id: 'doc-1', score: 0.8 },
        { source_id: 'doc-2', score: 0.9 },
      ];

      const boosts = {
        documentBoosts: { 'doc-1': 0.3 },
        sourceBoosts: {},
      };

      const boosted = applyPersonalizationBoosts(results, boosts);

      // doc-1 gets boosted: 0.8 + 0.3 = 1.1, doc-2 stays at 0.9
      // After sorting by personalized_score, doc-1 (1.1) should be first
      expect(boosted[0].source_id).toBe('doc-1');
      expect(boosted[0].personalized_score).toBeCloseTo(1.1);
    });

    it('should apply source type boosts', () => {
      const results = [{ source_id: 'doc-1', source_type: 'confluence', score: 0.5 }];

      const boosts = {
        documentBoosts: {},
        sourceBoosts: { confluence: 0.15 },
      };

      const boosted = applyPersonalizationBoosts(results, boosts);

      expect(boosted[0].personalized_score).toBe(0.65);
    });

    it('should sort results by personalized score', () => {
      const results = [
        { source_id: 'doc-1', score: 0.5 },
        { source_id: 'doc-2', score: 0.8 },
      ];

      const boosts = {
        documentBoosts: { 'doc-1': 0.5 },
        sourceBoosts: {},
      };

      const boosted = applyPersonalizationBoosts(results, boosts);

      expect(boosted[0].source_id).toBe('doc-1'); // 0.5 + 0.5 = 1.0 > 0.8
    });

    it('should not modify score when no boosts apply', () => {
      const results = [{ source_id: 'doc-1', score: 0.8 }];
      const boosts = { documentBoosts: {}, sourceBoosts: {} };

      const boosted = applyPersonalizationBoosts(results, boosts);

      expect(boosted[0].personalized_score).toBe(0.8);
    });
  });

  describe('deleteUserActivity', () => {
    it('should delete all user activity data', async () => {
      mockQuery.mockResolvedValue({ rows: [], rowCount: 10 });

      await deleteUserActivity('user-1');

      expect(mockQuery).toHaveBeenCalledTimes(3);
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM user_activity'),
        ['user-1']
      );
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM user_click_signals'),
        ['user-1']
      );
      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('DELETE FROM user_source_preferences'),
        ['user-1']
      );
    });
  });
});
