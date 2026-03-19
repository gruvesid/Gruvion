/**
 * Phase 2 tests: Schedule + Webhook triggers for Orbit workflows
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { getNextWorkflowRunAt } from './orbit';

describe('Orbit Phase 2: Schedule + Webhook', () => {
  describe('getNextWorkflowRunAt', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2025-03-05T09:00:00.000Z'));
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('returns null for "none" schedule type', () => {
      expect(getNextWorkflowRunAt('none', '09:00')).toBeNull();
    });

    it('returns null for empty schedule type', () => {
      expect(getNextWorkflowRunAt('', '09:00')).toBeNull();
    });

    it('returns next hour for hourly schedule', () => {
      const result = getNextWorkflowRunAt('hourly', '09:00');
      expect(result).not.toBeNull();
      expect(typeof result).toBe('string');
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      const parsed = new Date(result!.replace(' ', 'T') + 'Z');
      const now = new Date('2025-03-05T09:00:00.000Z');
      expect(parsed.getTime()).toBeGreaterThanOrEqual(now.getTime() + 59 * 60 * 1000);
      expect(parsed.getTime()).toBeLessThanOrEqual(now.getTime() + 61 * 60 * 1000);
    });

    it('returns next day at schedule_time for daily', () => {
      const result = getNextWorkflowRunAt('daily', '09:00');
      expect(result).not.toBeNull();
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      const datePart = result!.split(' ')[0];
      expect(datePart).toBe('2025-03-06');
    });

    it('returns next week at schedule_time for weekly', () => {
      const result = getNextWorkflowRunAt('weekly', '09:00');
      expect(result).not.toBeNull();
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
      const datePart = result!.split(' ')[0];
      expect(datePart).toBe('2025-03-12');
    });

    it('defaults to 09:00 when schedule_time empty', () => {
      const result = getNextWorkflowRunAt('daily', '');
      expect(result).not.toBeNull();
      const datePart = result!.split(' ')[0];
      expect(datePart).toBe('2025-03-06');
    });

    it('returns null for unknown schedule type', () => {
      expect(getNextWorkflowRunAt('custom', '09:00')).toBeNull();
    });

    it('uses schedule_time for daily (e.g. 14:30)', () => {
      const result = getNextWorkflowRunAt('daily', '14:30');
      expect(result).not.toBeNull();
      const datePart = result!.split(' ')[0];
      expect(datePart).toBe('2025-03-06');
    });
  });
});
