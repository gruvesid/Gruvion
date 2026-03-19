/**
 * Phase 3.1 — Workflow Executor.
 * Executes workflow graphs using topological sort and expression resolution.
 */

import { randomUUID } from 'crypto';
import { query } from './database';
import {
  createWorkflowContext,
  addNodeResult,
  resolveExpressions,
  type WorkflowContext,
} from './workflow-expressions';
import { getNodeHandler } from './workflow-nodes/handlers';
import type {
  WorkflowDefinition,
  WorkflowNode,
  WorkflowEdge,
  NodeExecutionStatus,
  WorkflowRunStatus,
} from './workflow-nodes/types';

/** Topologically sort nodes based on edges. */
function topologicalSort(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowNode[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const adjacencyList = new Map<string, string[]>();

  for (const node of nodes) {
    inDegree.set(node.id, 0);
    adjacencyList.set(node.id, []);
  }

  for (const edge of edges) {
    const targets = adjacencyList.get(edge.source);
    if (targets) {
      targets.push(edge.target);
    }
    inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1);
  }

  const queue: string[] = [];
  for (const [nodeId, degree] of inDegree) {
    if (degree === 0) {
      queue.push(nodeId);
    }
  }

  const sorted: WorkflowNode[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const node = nodeMap.get(current);
    if (node) {
      sorted.push(node);
    }

    for (const neighbor of adjacencyList.get(current) || []) {
      const newDegree = (inDegree.get(neighbor) || 1) - 1;
      inDegree.set(neighbor, newDegree);
      if (newDegree === 0) {
        queue.push(neighbor);
      }
    }
  }

  if (sorted.length !== nodes.length) {
    console.warn('[workflow-executor] Graph has cycles, some nodes not executed');
  }

  return sorted;
}

/** Find trigger nodes (nodes with no incoming edges). */
function findTriggerNodes(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowNode[] {
  const targetIds = new Set(edges.map((e) => e.target));
  return nodes.filter((n) => !targetIds.has(n.id) || n.type.startsWith('trigger_'));
}

/** Get downstream nodes for a given node. */
function getDownstreamNodes(nodeId: string, edges: WorkflowEdge[], handle?: string): string[] {
  return edges
    .filter((e) => e.source === nodeId && (!handle || e.sourceHandle === handle))
    .map((e) => e.target);
}

/** Execute a single workflow run. */
export async function executeWorkflow(
  workflow: WorkflowDefinition,
  input: Record<string, unknown> = {},
  userId: string,
  options: {
    runId?: string;
    dryRun?: boolean;
    onNodeStart?: (nodeId: string) => void;
    onNodeComplete?: (nodeId: string, result: NodeExecutionStatus) => void;
  } = {}
): Promise<WorkflowRunStatus> {
  const runId = options.runId || randomUUID();
  const startedAt = new Date().toISOString();

  const context = createWorkflowContext(input, userId);
  const nodeStatuses: NodeExecutionStatus[] = [];

  const nodes = workflow.nodes.filter((n) => !n.disabled);
  const edges = workflow.edges;
  const sortedNodes = topologicalSort(nodes, edges);

  const executedNodes = new Set<string>();
  const skippedNodes = new Set<string>();
  const nodeNameMap = new Map(nodes.map((n) => [n.id, n.name]));

  if (!options.dryRun) {
    await query(
      `INSERT INTO gruveon_workflow_runs (id, workflow_id, user_id, status, trigger_input, started_at)
       VALUES (?, ?, ?, 'running', ?, datetime('now'))`,
      [runId, workflow.id, userId, JSON.stringify(input)]
    );
  }

  let finalOutput: unknown = null;
  let workflowError: string | undefined;

  try {
    for (const node of sortedNodes) {
      if (skippedNodes.has(node.id)) {
        nodeStatuses.push({
          nodeId: node.id,
          nodeName: node.name,
          status: 'skipped',
        });
        continue;
      }

      const handler = getNodeHandler(node.type);
      if (!handler) {
        nodeStatuses.push({
          nodeId: node.id,
          nodeName: node.name,
          status: 'failed',
          error: `Unknown node type: ${node.type}`,
        });
        if (workflow.settings?.errorHandling !== 'continue') {
          throw new Error(`Unknown node type: ${node.type}`);
        }
        continue;
      }

      options.onNodeStart?.(node.id);

      const nodeStartTime = new Date().toISOString();
      const resolvedConfig = resolveExpressions(node.config, context);

      const result = await handler(node, context, resolvedConfig);

      addNodeResult(context, node.name, result.output, result.error);

      const status: NodeExecutionStatus = {
        nodeId: node.id,
        nodeName: node.name,
        status: result.success ? 'completed' : 'failed',
        startedAt: nodeStartTime,
        completedAt: new Date().toISOString(),
        duration: result.duration,
        output: result.output,
        error: result.error,
      };

      nodeStatuses.push(status);
      executedNodes.add(node.id);
      options.onNodeComplete?.(node.id, status);

      if (!result.success && workflow.settings?.errorHandling !== 'continue') {
        throw new Error(result.error || `Node ${node.name} failed`);
      }

      if (result.nextNodes) {
        const allDownstream = getDownstreamNodes(node.id, edges);
        for (const downstreamId of allDownstream) {
          const edge = edges.find((e) => e.source === node.id && e.target === downstreamId);
          if (edge?.sourceHandle && !result.nextNodes.includes(edge.sourceHandle)) {
            skippedNodes.add(downstreamId);
          }
        }
      }

      finalOutput = result.output;
    }
  } catch (e) {
    workflowError = (e as Error).message;
  }

  const completedAt = new Date().toISOString();
  const finalStatus: WorkflowRunStatus = {
    id: runId,
    workflowId: workflow.id,
    status: workflowError ? 'failed' : 'completed',
    startedAt,
    completedAt,
    triggerInput: input,
    nodeStatuses,
    finalOutput,
    error: workflowError,
  };

  if (!options.dryRun) {
    await query(
      `UPDATE gruveon_workflow_runs
       SET status = ?, node_statuses = ?, final_output = ?, error = ?, completed_at = datetime('now')
       WHERE id = ?`,
      [
        finalStatus.status,
        JSON.stringify(nodeStatuses),
        JSON.stringify(finalOutput),
        workflowError || null,
        runId,
      ]
    );
  }

  return finalStatus;
}

/** Parse workflow definition from JSON. */
export function parseWorkflowDefinition(
  id: string,
  name: string,
  definition: unknown
): WorkflowDefinition {
  const def = definition as Record<string, unknown>;

  return {
    id,
    name,
    description: (def.description as string) || undefined,
    nodes: (def.nodes as WorkflowNode[]) || [],
    edges: (def.edges as WorkflowEdge[]) || [],
    variables: (def.variables as Record<string, unknown>) || {},
    settings: (def.settings as WorkflowDefinition['settings']) || {},
  };
}

/** Validate workflow definition. */
export function validateWorkflowDefinition(
  definition: WorkflowDefinition
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!definition.nodes || !Array.isArray(definition.nodes)) {
    errors.push('nodes must be an array');
  }

  if (!definition.edges || !Array.isArray(definition.edges)) {
    errors.push('edges must be an array');
  }

  const nodeIds = new Set(definition.nodes.map((n) => n.id));
  const nodeNames = new Set<string>();

  for (const node of definition.nodes) {
    if (!node.id) {
      errors.push('Each node must have an id');
    }
    if (!node.name) {
      errors.push(`Node ${node.id} must have a name`);
    }
    if (!node.type) {
      errors.push(`Node ${node.name || node.id} must have a type`);
    }
    if (nodeNames.has(node.name)) {
      errors.push(`Duplicate node name: ${node.name}`);
    }
    nodeNames.add(node.name);
  }

  for (const edge of definition.edges) {
    if (!nodeIds.has(edge.source)) {
      errors.push(`Edge references unknown source node: ${edge.source}`);
    }
    if (!nodeIds.has(edge.target)) {
      errors.push(`Edge references unknown target node: ${edge.target}`);
    }
  }

  const triggers = definition.nodes.filter((n) => n.type.startsWith('trigger_'));
  if (triggers.length === 0) {
    errors.push('Workflow must have at least one trigger node');
  }

  return { valid: errors.length === 0, errors };
}

/** Get workflow run history. */
export async function getWorkflowRuns(
  workflowId: string,
  userId: string,
  limit: number = 20
): Promise<WorkflowRunStatus[]> {
  const result = await query(
    `SELECT * FROM gruveon_workflow_runs 
     WHERE workflow_id = ? AND user_id = ?
     ORDER BY started_at DESC LIMIT ?`,
    [workflowId, userId, limit]
  );

  return result.rows.map((row: any) => ({
    id: row.id,
    workflowId: row.workflow_id,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    triggerInput: row.trigger_input ? JSON.parse(row.trigger_input) : undefined,
    nodeStatuses: row.node_statuses ? JSON.parse(row.node_statuses) : [],
    finalOutput: row.final_output ? JSON.parse(row.final_output) : undefined,
    error: row.error,
  }));
}

/** Get single workflow run. */
export async function getWorkflowRun(runId: string, userId: string): Promise<WorkflowRunStatus | null> {
  const result = await query(
    `SELECT * FROM gruveon_workflow_runs WHERE id = ? AND user_id = ?`,
    [runId, userId]
  );

  if (!result.rows.length) {
    return null;
  }

  const row = result.rows[0] as any;
  return {
    id: row.id,
    workflowId: row.workflow_id,
    status: row.status,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    triggerInput: row.trigger_input ? JSON.parse(row.trigger_input) : undefined,
    nodeStatuses: row.node_statuses ? JSON.parse(row.node_statuses) : [],
    finalOutput: row.final_output ? JSON.parse(row.final_output) : undefined,
    error: row.error,
  };
}
