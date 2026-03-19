/**
 * Tests for Workflow Error Handler Service
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('./database', () => ({
  query: vi.fn(),
}));

import { query } from './database';
import {
  getWorkflowRetryConfig,
  getErrorWorkflowId,
  shouldRetry,
  handleWorkflowError,
  setErrorWorkflow,
  setRetryConfig,
  buildErrorWorkflowContext,
  getWorkflowErrorHistory,
  getWorkflowErrorStats,
} from './workflow-error-handler';

const mockQuery = vi.mocked(query);

describe('Workflow Error Handler Service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('getWorkflowRetryConfig', () => {
    it('should return custom config when workflow has config', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ retry_config: JSON.stringify({ maxRetries: 5, retryDelay: 2000 }) }],
        rowCount: 1,
      });

      const config = await getWorkflowRetryConfig('workflow-1');

      expect(config.maxRetries).toBe(5);
      expect(config.retryDelay).toBe(2000);
    });

    it('should return default config when workflow has no config', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{}], rowCount: 1 });

      const config = await getWorkflowRetryConfig('workflow-1');

      expect(config.maxRetries).toBe(0);
      expect(config.retryDelay).toBe(1000);
    });

    it('should return default config on error', async () => {
      mockQuery.mockRejectedValueOnce(new Error('DB error'));

      const config = await getWorkflowRetryConfig('workflow-1');

      expect(config.maxRetries).toBe(0);
    });
  });

  describe('getErrorWorkflowId', () => {
    it('should return error workflow ID when configured', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ error_workflow_id: 'error-wf-1' }],
        rowCount: 1,
      });

      const errorWfId = await getErrorWorkflowId('workflow-1');

      expect(errorWfId).toBe('error-wf-1');
    });

    it('should return null when no error workflow configured', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [{}], rowCount: 1 });

      const errorWfId = await getErrorWorkflowId('workflow-1');

      expect(errorWfId).toBeNull();
    });
  });

  describe('shouldRetry', () => {
    it('should return shouldRetry true when retries remain', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ retry_config: JSON.stringify({ maxRetries: 3, retryDelay: 1000 }) }],
        rowCount: 1,
      });

      const result = await shouldRetry('workflow-1', 0);

      expect(result.shouldRetry).toBe(true);
      expect(result.delay).toBe(1000);
    });

    it('should return shouldRetry false when max retries reached', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ retry_config: JSON.stringify({ maxRetries: 3, retryDelay: 1000 }) }],
        rowCount: 1,
      });

      const result = await shouldRetry('workflow-1', 3);

      expect(result.shouldRetry).toBe(false);
      expect(result.delay).toBe(0);
    });

    it('should calculate exponential backoff delay', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ retry_config: JSON.stringify({ maxRetries: 5, retryDelay: 1000, backoffMultiplier: 2 }) }],
        rowCount: 1,
      });

      const result = await shouldRetry('workflow-1', 2);

      expect(result.shouldRetry).toBe(true);
      expect(result.delay).toBe(4000); // 1000 * 2^2
    });

    it('should cap delay at maxDelay', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ retry_config: JSON.stringify({ maxRetries: 10, retryDelay: 1000, backoffMultiplier: 2, maxDelay: 5000 }) }],
        rowCount: 1,
      });

      const result = await shouldRetry('workflow-1', 5);

      expect(result.delay).toBe(5000);
    });
  });

  describe('handleWorkflowError', () => {
    it('should return retry action when retries available', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ retry_config: JSON.stringify({ maxRetries: 3, retryDelay: 1000 }) }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPDATE run

      const error = {
        workflowId: 'workflow-1',
        runId: 'run-1',
        error: 'Test error',
        timestamp: new Date().toISOString(),
      };

      const result = await handleWorkflowError('workflow-1', 'run-1', error, 0);

      expect(result.action).toBe('retry');
      expect(result.delay).toBe(1000);
    });

    it('should return error_workflow action when max retries exceeded and error workflow exists', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ retry_config: JSON.stringify({ maxRetries: 0 }) }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ error_workflow_id: 'error-wf-1' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({
          rows: [{ name: 'Test Workflow' }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // mark handled

      const error = {
        workflowId: 'workflow-1',
        runId: 'run-1',
        error: 'Test error',
        timestamp: new Date().toISOString(),
      };

      const result = await handleWorkflowError('workflow-1', 'run-1', error, 0);

      expect(result.action).toBe('error_workflow');
      expect(result.errorWorkflowId).toBe('error-wf-1');
      expect(result.errorContext).toBeDefined();
    });

    it('should return fail action when no retries and no error workflow', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ retry_config: JSON.stringify({ maxRetries: 0 }) }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [{}], rowCount: 1 }); // no error workflow

      const error = {
        workflowId: 'workflow-1',
        runId: 'run-1',
        error: 'Test error',
        timestamp: new Date().toISOString(),
      };

      const result = await handleWorkflowError('workflow-1', 'run-1', error, 0);

      expect(result.action).toBe('fail');
    });
  });

  describe('setErrorWorkflow', () => {
    it('should update error workflow ID', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      await setErrorWorkflow('workflow-1', 'error-wf-1');

      expect(mockQuery).toHaveBeenCalledWith(
        expect.stringContaining('UPDATE gruveon_workflows'),
        ['error-wf-1', 'workflow-1']
      );
    });

    it('should clear error workflow when null', async () => {
      mockQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      await setErrorWorkflow('workflow-1', null);

      expect(mockQuery).toHaveBeenCalledWith(
        expect.any(String),
        [null, 'workflow-1']
      );
    });
  });

  describe('setRetryConfig', () => {
    it('should merge with existing config', async () => {
      mockQuery
        .mockResolvedValueOnce({
          rows: [{ retry_config: JSON.stringify({ maxRetries: 3, retryDelay: 1000 }) }],
          rowCount: 1,
        })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }); // UPDATE

      await setRetryConfig('workflow-1', { maxRetries: 5 });

      expect(mockQuery).toHaveBeenLastCalledWith(
        expect.stringContaining('UPDATE gruveon_workflows'),
        [expect.stringContaining('"maxRetries":5'), 'workflow-1']
      );
    });
  });

  describe('buildErrorWorkflowContext', () => {
    it('should build proper context object', () => {
      const workflow = { id: 'wf-1', name: 'Test Workflow' };
      const error = {
        workflowId: 'wf-1',
        runId: 'run-1',
        error: 'Test error',
        timestamp: '2024-01-01T00:00:00Z',
      };

      const context = buildErrorWorkflowContext(workflow, 'run-1', error, 2, true);

      expect(context.originalWorkflow.id).toBe('wf-1');
      expect(context.originalWorkflow.name).toBe('Test Workflow');
      expect(context.originalWorkflow.runId).toBe('run-1');
      expect(context.error).toBe(error);
      expect(context.retryCount).toBe(2);
      expect(context.willRetry).toBe(true);
    });
  });

  describe('getWorkflowErrorHistory', () => {
    it('should return error history', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [
          { runId: 'run-1', error: 'Error 1', retryCount: 2, errorHandled: 1, createdAt: '2024-01-01' },
          { runId: 'run-2', error: 'Error 2', retryCount: 0, errorHandled: 0, createdAt: '2024-01-02' },
        ],
        rowCount: 2,
      });

      const history = await getWorkflowErrorHistory('workflow-1');

      expect(history).toHaveLength(2);
      expect(history[0].errorHandled).toBe(true);
      expect(history[1].errorHandled).toBe(false);
    });
  });

  describe('getWorkflowErrorStats', () => {
    it('should return error statistics', async () => {
      mockQuery.mockResolvedValueOnce({
        rows: [{ total: 100, failed: 10, retried: 5, handled: 3 }],
        rowCount: 1,
      });

      const stats = await getWorkflowErrorStats('workflow-1');

      expect(stats.totalRuns).toBe(100);
      expect(stats.failedRuns).toBe(10);
      expect(stats.retriedRuns).toBe(5);
      expect(stats.errorHandledRuns).toBe(3);
      expect(stats.failureRate).toBe(10);
    });

    it('should return empty stats on error', async () => {
      mockQuery.mockRejectedValueOnce(new Error('DB error'));

      const stats = await getWorkflowErrorStats('workflow-1');

      expect(stats.totalRuns).toBe(0);
      expect(stats.failureRate).toBe(0);
    });
  });
});
