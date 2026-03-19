/**
 * Phase E.2: Error Workflow Handler
 * 
 * Handles workflow failures by:
 * 1. Triggering an error workflow (if configured)
 * 2. Implementing retry logic with exponential backoff
 * 3. Recording error history for debugging
 */

import { query } from './database';

export interface RetryConfig {
  maxRetries: number;
  retryDelay: number;
  backoffMultiplier?: number;
  maxDelay?: number;
}

export interface WorkflowError {
  workflowId: string;
  runId: string;
  nodeId?: string;
  error: string;
  stack?: string;
  timestamp: string;
  context?: Record<string, unknown>;
}

export interface ErrorWorkflowContext {
  originalWorkflow: {
    id: string;
    name: string;
    runId: string;
  };
  error: WorkflowError;
  retryCount: number;
  willRetry: boolean;
}

const DEFAULT_RETRY_CONFIG: RetryConfig = {
  maxRetries: 0,
  retryDelay: 1000,
  backoffMultiplier: 2,
  maxDelay: 60000,
};

export async function getWorkflowRetryConfig(workflowId: string): Promise<RetryConfig> {
  try {
    const { rows } = await query(
      'SELECT retry_config FROM gruveon_workflows WHERE id = ?',
      [workflowId]
    );
    const row = rows[0] as { retry_config?: string } | undefined;
    if (row?.retry_config) {
      const config = typeof row.retry_config === 'string' 
        ? JSON.parse(row.retry_config) 
        : row.retry_config;
      return { ...DEFAULT_RETRY_CONFIG, ...config };
    }
    return DEFAULT_RETRY_CONFIG;
  } catch {
    return DEFAULT_RETRY_CONFIG;
  }
}

export async function getErrorWorkflowId(workflowId: string): Promise<string | null> {
  try {
    const { rows } = await query(
      'SELECT error_workflow_id FROM gruveon_workflows WHERE id = ?',
      [workflowId]
    );
    const row = rows[0] as { error_workflow_id?: string } | undefined;
    return row?.error_workflow_id || null;
  } catch {
    return null;
  }
}

export async function updateRunRetryCount(runId: string, retryCount: number): Promise<void> {
  await query(
    'UPDATE gruveon_workflow_runs SET retry_count = ? WHERE id = ?',
    [retryCount, runId]
  );
}

export async function markErrorHandled(runId: string): Promise<void> {
  await query(
    'UPDATE gruveon_workflow_runs SET error_handled = 1 WHERE id = ?',
    [runId]
  );
}

export async function shouldRetry(
  workflowId: string,
  currentRetryCount: number
): Promise<{ shouldRetry: boolean; delay: number }> {
  const config = await getWorkflowRetryConfig(workflowId);
  
  if (currentRetryCount >= config.maxRetries) {
    return { shouldRetry: false, delay: 0 };
  }
  
  const backoff = config.backoffMultiplier || 2;
  const maxDelay = config.maxDelay || 60000;
  const delay = Math.min(
    config.retryDelay * Math.pow(backoff, currentRetryCount),
    maxDelay
  );
  
  return { shouldRetry: true, delay };
}

export function buildErrorWorkflowContext(
  workflow: { id: string; name: string },
  runId: string,
  error: WorkflowError,
  retryCount: number,
  willRetry: boolean
): ErrorWorkflowContext {
  return {
    originalWorkflow: {
      id: workflow.id,
      name: workflow.name,
      runId,
    },
    error,
    retryCount,
    willRetry,
  };
}

export async function handleWorkflowError(
  workflowId: string,
  runId: string,
  error: WorkflowError,
  currentRetryCount: number = 0
): Promise<{
  action: 'retry' | 'error_workflow' | 'fail';
  delay?: number;
  errorWorkflowId?: string;
  errorContext?: ErrorWorkflowContext;
}> {
  // First check if we should retry
  const { shouldRetry: canRetry, delay } = await shouldRetry(workflowId, currentRetryCount);
  
  if (canRetry) {
    await updateRunRetryCount(runId, currentRetryCount + 1);
    return { action: 'retry', delay };
  }
  
  // Check for error workflow
  const errorWorkflowId = await getErrorWorkflowId(workflowId);
  
  if (errorWorkflowId) {
    // Get workflow name for context
    const { rows } = await query(
      'SELECT name FROM gruveon_workflows WHERE id = ?',
      [workflowId]
    );
    const workflow = rows[0] as { name: string } | undefined;
    
    const errorContext = buildErrorWorkflowContext(
      { id: workflowId, name: workflow?.name || 'Unknown' },
      runId,
      error,
      currentRetryCount,
      false
    );
    
    await markErrorHandled(runId);
    
    return { 
      action: 'error_workflow', 
      errorWorkflowId,
      errorContext,
    };
  }
  
  return { action: 'fail' };
}

export async function setErrorWorkflow(
  workflowId: string,
  errorWorkflowId: string | null
): Promise<void> {
  await query(
    'UPDATE gruveon_workflows SET error_workflow_id = ?, updated_at = datetime(\'now\') WHERE id = ?',
    [errorWorkflowId, workflowId]
  );
}

export async function setRetryConfig(
  workflowId: string,
  config: Partial<RetryConfig>
): Promise<void> {
  const existing = await getWorkflowRetryConfig(workflowId);
  const merged = { ...existing, ...config };
  
  await query(
    'UPDATE gruveon_workflows SET retry_config = ?, updated_at = datetime(\'now\') WHERE id = ?',
    [JSON.stringify(merged), workflowId]
  );
}

export async function getWorkflowErrorHistory(
  workflowId: string,
  limit: number = 10
): Promise<Array<{
  runId: string;
  error: string;
  retryCount: number;
  errorHandled: boolean;
  createdAt: string;
}>> {
  const { rows } = await query(
    `SELECT id as runId, error, retry_count as retryCount, 
            error_handled as errorHandled, created_at as createdAt
     FROM gruveon_workflow_runs 
     WHERE workflow_id = ? AND status = 'failed'
     ORDER BY created_at DESC 
     LIMIT ?`,
    [workflowId, limit]
  );
  
  return (rows as any[]).map(row => ({
    ...row,
    errorHandled: row.errorHandled === 1,
  }));
}

export interface ErrorStats {
  totalRuns: number;
  failedRuns: number;
  retriedRuns: number;
  errorHandledRuns: number;
  failureRate: number;
}

export async function getWorkflowErrorStats(
  workflowId: string,
  days: number = 30
): Promise<ErrorStats> {
  try {
    const { rows } = await query(
      `SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
        SUM(CASE WHEN retry_count > 0 THEN 1 ELSE 0 END) as retried,
        SUM(CASE WHEN error_handled = 1 THEN 1 ELSE 0 END) as handled
       FROM gruveon_workflow_runs 
       WHERE workflow_id = ? AND created_at >= datetime('now', '-' || ? || ' days')`,
      [workflowId, days]
    );
    
    const stats = rows[0] as any;
    const total = stats?.total || 0;
    const failed = stats?.failed || 0;
    
    return {
      totalRuns: total,
      failedRuns: failed,
      retriedRuns: stats?.retried || 0,
      errorHandledRuns: stats?.handled || 0,
      failureRate: total > 0 ? Math.round((failed / total) * 100) : 0,
    };
  } catch {
    return {
      totalRuns: 0,
      failedRuns: 0,
      retriedRuns: 0,
      errorHandledRuns: 0,
      failureRate: 0,
    };
  }
}
