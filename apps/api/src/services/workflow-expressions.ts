/**
 * Workflow Expression Engine
 * Resolves expressions like {{$node['x'].json.field}} in workflow node configs.
 */

export interface NodeResult {
  json: Record<string, unknown>;
  binary?: Buffer;
  error?: string;
}

export interface WorkflowContext {
  triggerData: Record<string, unknown>;
  nodeResults: Map<string, NodeResult>;
  env: Record<string, string>;
  variables: Record<string, unknown>;
  userId?: string;
}

/**
 * Create a new workflow execution context.
 */
export function createWorkflowContext(
  triggerData: Record<string, unknown> = {},
  userId?: string,
  env: Record<string, string> = {}
): WorkflowContext {
  return {
    triggerData,
    nodeResults: new Map(),
    env: { ...process.env, ...env } as Record<string, string>,
    variables: {},
    userId,
  };
}

/**
 * Add a node's result to the context.
 */
export function addNodeResult(
  context: WorkflowContext,
  nodeId: string,
  result: NodeResult
): void {
  context.nodeResults.set(nodeId, result);
}

/**
 * Get a node's result from the context.
 */
export function getNodeResult(
  context: WorkflowContext,
  nodeId: string
): NodeResult | undefined {
  return context.nodeResults.get(nodeId);
}

/**
 * Resolve expressions in a string or object.
 * Supports:
 *   {{trigger.field}} - Access trigger data
 *   {{$node['nodeId'].json.field}} - Access previous node output
 *   {{env.VARIABLE}} - Access environment variable
 *   {{$var.name}} - Access workflow variables
 *   {{$now}} - Current ISO timestamp
 *   {{$uuid}} - Generate UUID
 */
export function resolveExpressions(
  value: unknown,
  context: WorkflowContext
): unknown {
  if (typeof value === 'string') {
    return resolveStringExpressions(value, context);
  }

  if (Array.isArray(value)) {
    return value.map((item) => resolveExpressions(item, context));
  }

  if (typeof value === 'object' && value !== null) {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      result[key] = resolveExpressions(val, context);
    }
    return result;
  }

  return value;
}

/**
 * Resolve all {{...}} expressions in a string.
 */
function resolveStringExpressions(str: string, context: WorkflowContext): string {
  const expressionRegex = /\{\{([^}]+)\}\}/g;

  return str.replace(expressionRegex, (match, expression) => {
    try {
      const result = evaluateExpression(expression.trim(), context);
      if (result === undefined || result === null) {
        return '';
      }
      if (typeof result === 'object') {
        return JSON.stringify(result);
      }
      return String(result);
    } catch (error) {
      console.error(`Failed to evaluate expression: ${expression}`, error);
      return match;
    }
  });
}

/**
 * Evaluate a single expression.
 */
function evaluateExpression(expression: string, context: WorkflowContext): unknown {
  // Handle special variables
  if (expression === '$now') {
    return new Date().toISOString();
  }

  if (expression === '$uuid') {
    return crypto.randomUUID();
  }

  // Handle trigger.* expressions
  if (expression.startsWith('trigger.')) {
    const path = expression.substring(8);
    return getNestedValue(context.triggerData, path);
  }

  // Handle env.* expressions
  if (expression.startsWith('env.')) {
    const varName = expression.substring(4);
    return context.env[varName] || '';
  }

  // Handle $var.* expressions
  if (expression.startsWith('$var.')) {
    const varName = expression.substring(5);
    return context.variables[varName];
  }

  // Handle $node['nodeId'].json.* expressions
  const nodeMatch = expression.match(/^\$node\[['"]([^'"]+)['"]\]\.json(?:\.(.+))?$/);
  if (nodeMatch) {
    const [, nodeId, path] = nodeMatch;
    const nodeResult = context.nodeResults.get(nodeId);
    if (!nodeResult) {
      return undefined;
    }
    if (!path) {
      return nodeResult.json;
    }
    return getNestedValue(nodeResult.json, path);
  }

  // Handle simple $nodeId.field format
  const simpleNodeMatch = expression.match(/^\$([a-zA-Z_][a-zA-Z0-9_]*)\.(.+)$/);
  if (simpleNodeMatch) {
    const [, nodeId, path] = simpleNodeMatch;
    const nodeResult = context.nodeResults.get(nodeId);
    if (!nodeResult) {
      return undefined;
    }
    return getNestedValue(nodeResult.json, path);
  }

  // Handle $input (previous node's output for linear workflows)
  if (expression === '$input' || expression.startsWith('$input.')) {
    const lastNodeId = Array.from(context.nodeResults.keys()).pop();
    if (!lastNodeId) {
      return undefined;
    }
    const nodeResult = context.nodeResults.get(lastNodeId);
    if (!nodeResult) {
      return undefined;
    }
    if (expression === '$input') {
      return nodeResult.json;
    }
    const path = expression.substring(7);
    return getNestedValue(nodeResult.json, path);
  }

  return undefined;
}

/**
 * Get a nested value from an object using dot notation.
 * Supports array indexing: "items[0].name" or "items.0.name"
 */
function getNestedValue(obj: unknown, path: string): unknown {
  if (!path) return obj;
  if (obj === null || obj === undefined) return undefined;

  const parts = path.split('.').flatMap((part) => {
    // Handle array indexing like "items[0]"
    const match = part.match(/^([^[]+)\[(\d+)\]$/);
    if (match) {
      return [match[1], match[2]];
    }
    return [part];
  });

  let current: unknown = obj;
  for (const part of parts) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== 'object') {
      return undefined;
    }
    const index = parseInt(part, 10);
    if (!isNaN(index) && Array.isArray(current)) {
      current = current[index];
    } else {
      current = (current as Record<string, unknown>)[part];
    }
  }

  return current;
}

/**
 * Set a workflow variable.
 */
export function setVariable(
  context: WorkflowContext,
  name: string,
  value: unknown
): void {
  context.variables[name] = value;
}

/**
 * Check if a string contains any expressions.
 */
export function hasExpressions(value: unknown): boolean {
  if (typeof value === 'string') {
    return /\{\{[^}]+\}\}/.test(value);
  }
  if (Array.isArray(value)) {
    return value.some(hasExpressions);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).some(hasExpressions);
  }
  return false;
}

/**
 * Extract all expression references from a value.
 * Useful for dependency analysis.
 */
export function extractExpressionReferences(value: unknown): string[] {
  const refs: string[] = [];
  const expressionRegex = /\{\{([^}]+)\}\}/g;

  function extract(v: unknown) {
    if (typeof v === 'string') {
      let match;
      while ((match = expressionRegex.exec(v)) !== null) {
        refs.push(match[1].trim());
      }
    } else if (Array.isArray(v)) {
      v.forEach(extract);
    } else if (typeof v === 'object' && v !== null) {
      Object.values(v).forEach(extract);
    }
  }

  extract(value);
  return refs;
}
