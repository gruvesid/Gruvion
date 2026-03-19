/**
 * Phase 3.1 — Workflow Node Types and Interfaces.
 */

import type { WorkflowContext } from '../workflow-expressions';

/** Supported node types. */
export type NodeType =
  | 'trigger_manual'
  | 'trigger_webhook'
  | 'trigger_schedule'
  | 'http_request'
  | 'code'
  | 'if'
  | 'switch'
  | 'loop'
  | 'set'
  | 'merge'
  | 'wait'
  | 'vector_search'
  | 'rag_chat'
  | 'llm_transform'
  | 'agent_run'
  | 'send_email'
  | 'send_slack'
  | 'salesforce'
  | 'subworkflow';

/** Node definition in a workflow graph. */
export interface WorkflowNode {
  id: string;
  name: string;
  type: NodeType;
  position: { x: number; y: number };
  config: Record<string, unknown>;
  disabled?: boolean;
}

/** Edge connecting two nodes. */
export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string;
  targetHandle?: string;
  condition?: string;
}

/** Complete workflow definition. */
export interface WorkflowDefinition {
  id: string;
  name: string;
  description?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  variables?: Record<string, unknown>;
  settings?: {
    timezone?: string;
    errorHandling?: 'stop' | 'continue';
    timeout?: number;
  };
}

/** Result of executing a single node. */
export interface NodeExecutionResult {
  success: boolean;
  output: unknown;
  error?: string;
  duration: number;
  nextNodes?: string[];
}

/** Node handler function signature. */
export type NodeHandler = (
  node: WorkflowNode,
  context: WorkflowContext,
  resolvedConfig: Record<string, unknown>
) => Promise<NodeExecutionResult>;

/** Node handler metadata. */
export interface NodeHandlerInfo {
  type: NodeType;
  name: string;
  description: string;
  category: 'trigger' | 'action' | 'logic' | 'integration' | 'ai';
  icon: string;
  configSchema: Record<string, ConfigField>;
  handler: NodeHandler;
}

/** Config field definition for node configuration. */
export interface ConfigField {
  type: 'string' | 'number' | 'boolean' | 'select' | 'code' | 'json' | 'expression';
  label: string;
  description?: string;
  required?: boolean;
  default?: unknown;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

/** Execution status for a node in a run. */
export interface NodeExecutionStatus {
  nodeId: string;
  nodeName: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  startedAt?: string;
  completedAt?: string;
  duration?: number;
  output?: unknown;
  error?: string;
}

/** Workflow run status. */
export interface WorkflowRunStatus {
  id: string;
  workflowId: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  startedAt: string;
  completedAt?: string;
  triggerInput?: unknown;
  nodeStatuses: NodeExecutionStatus[];
  finalOutput?: unknown;
  error?: string;
}
