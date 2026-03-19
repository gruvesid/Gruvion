/**
 * Tests for Knowledge Base Service - Go Links functionality
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// Mock the database module
vi.mock('./database', () => ({
  query: vi.fn(),
}));

import { query } from './database';
import {
  listGoLinks,
  getGoLinkBySlug,
  getGoLinkById,
  createGoLink,
  updateGoLink,
  deleteGoLink,
  incrementGoLinkClickCount,
  resolveGoLink,
} from './knowledge';

const mockQuery = vi.mocked(query);

describe('Go Links Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('listGoLinks', () => {
    it('should return all go links for a user', async () => {
      const mockLinks = [
        { id: '1', slug: 'benefits', target_url: 'https://example.com/benefits', user_id: 'user1', click_count: 5 },
        { id: '2', slug: 'oncall', target_url: 'https://example.com/oncall', user_id: 'user1', click_count: 10 },
      ];
      mockQuery.mockResolvedValueOnce({ rows: mockLinks, rowCount: 2 });

      const result = await listGoLinks('user1');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('SELECT'),
        ['user1']
      );
      expect(result).toHaveLength(2);
      expect(result[0].slug).toBe('benefits');
    });

    it('should return empty array when no links exist', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await listGoLinks('user1');

      expect(result).toEqual([]);
    });
  });

  describe('getGoLinkBySlug', () => {
    it('should return go link by slug (case-insensitive)', async () => {
      const mockLink = { id: '1', slug: 'benefits', target_url: 'https://example.com' };
      mockQuery.mockResolvedValueOnce({ rows: [mockLink], rowCount: 1 });

      const result = await getGoLinkBySlug('BENEFITS');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('slug = ?'),
        ['benefits']
      );
      expect(result?.slug).toBe('benefits');
    });

    it('should return null when slug not found', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await getGoLinkBySlug('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('createGoLink', () => {
    it('should create a new go link', async () => {
      const newLink = { id: '1', slug: 'test', target_url: 'https://test.com', user_id: 'user1' };
      mockQuery.mockResolvedValueOnce({ rows: [newLink], rowCount: 1 });

      const result = await createGoLink('user1', {
        slug: 'TEST',
        targetUrl: 'https://test.com',
      });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO knowledge_go_links'),
        expect.arrayContaining(['user1', 'test', 'https://test.com'])
      );
      expect(result.slug).toBe('test');
    });

    it('should lowercase the slug', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{ id: '1', slug: 'mylink' }], rowCount: 1 });

      await createGoLink('user1', { slug: 'MyLink', targetUrl: 'https://test.com' });

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        expect.arrayContaining(['mylink'])
      );
    });
  });

  describe('updateGoLink', () => {
    it('should update an existing go link', async () => {
      const existingLink = { id: '1', slug: 'old', target_url: 'https://old.com', user_id: 'user1' };
      const updatedLink = { id: '1', slug: 'new', target_url: 'https://new.com', user_id: 'user1' };
      
      mockQuery
        .mockResolvedValueOnce({ rows: [existingLink], rowCount: 1 }) // getGoLinkById
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // UPDATE
        .mockResolvedValueOnce({ rows: [updatedLink], rowCount: 1 }); // getGoLinkById again

      const result = await updateGoLink('1', 'user1', { slug: 'new', targetUrl: 'https://new.com' });

      expect(result?.slug).toBe('new');
    });

    it('should return null when link not found', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await updateGoLink('nonexistent', 'user1', { slug: 'new' });

      expect(result).toBeNull();
    });
  });

  describe('deleteGoLink', () => {
    it('should delete a go link and return true', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const result = await deleteGoLink('1', 'user1');

      expect(result).toBe(true);
    });

    it('should return false when link not found', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await deleteGoLink('nonexistent', 'user1');

      expect(result).toBe(false);
    });
  });

  describe('incrementGoLinkClickCount', () => {
    it('should increment click count for a slug', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      await incrementGoLinkClickCount('benefits');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('click_count = click_count + 1'),
        ['benefits']
      );
    });
  });

  describe('resolveGoLink', () => {
    it('should resolve to URL when target_url is set', async () => {
      const mockLink = { id: '1', slug: 'test', target_url: 'https://example.com', article_id: null };
      mockQuery
        .mockResolvedValueOnce({ rows: [mockLink], rowCount: 1 }) // getGoLinkBySlug
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // incrementGoLinkClickCount

      const result = await resolveGoLink('test');

      expect(result).toEqual({ type: 'url', target: 'https://example.com' });
    });

    it('should resolve to article when article_id is set', async () => {
      const mockLink = { id: '1', slug: 'test', target_url: null, article_id: 'article-123' };
      mockQuery
        .mockResolvedValueOnce({ rows: [mockLink], rowCount: 1 })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const result = await resolveGoLink('test');

      expect(result).toEqual({ type: 'article', target: '/knowledge/articles/article-123' });
    });

    it('should return null when slug not found', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await resolveGoLink('nonexistent');

      expect(result).toBeNull();
    });
  });
});
