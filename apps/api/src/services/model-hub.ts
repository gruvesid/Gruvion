/**
 * Phase 4.3 — Model Hub.
 * Multi-provider LLM routing with fallbacks, cost tracking, and task-based routing.
 */
import { query } from './database';
import { encrypt, decrypt } from '../utils/encryption';

/** Supported LLM providers. */
export type LLMProvider = 'openai' | 'anthropic' | 'gemini' | 'cohere' | 'mistral' | 'ollama';

/** Task types for intelligent routing. */
export type TaskType = 'chat' | 'embedding' | 'code' | 'analysis' | 'simple' | 'complex';

/** Model capability tiers. */
export type ModelTier = 'economy' | 'standard' | 'premium';

/** Provider configuration. */
export interface ProviderConfig {
  provider: LLMProvider;
  apiKey: string;
  baseUrl?: string;
  models: {
    chat: string;
    embedding?: string;
    code?: string;
  };
  isActive: boolean;
  priority: number;
}

/** Model metadata with pricing and capabilities. */
export interface ModelInfo {
  id: string;
  provider: LLMProvider;
  name: string;
  displayName: string;
  tier: ModelTier;
  contextWindow: number;
  inputPricePer1M: number;
  outputPricePer1M: number;
  capabilities: TaskType[];
  isDefault?: boolean;
}

/** Comprehensive model registry with pricing (USD per 1M tokens). */
export const MODEL_REGISTRY: ModelInfo[] = [
  // OpenAI
  { id: 'gpt-4o', provider: 'openai', name: 'gpt-4o', displayName: 'GPT-4o', tier: 'premium', contextWindow: 128000, inputPricePer1M: 2.5, outputPricePer1M: 10, capabilities: ['chat', 'code', 'analysis', 'complex'] },
  { id: 'gpt-4o-mini', provider: 'openai', name: 'gpt-4o-mini', displayName: 'GPT-4o Mini', tier: 'economy', contextWindow: 128000, inputPricePer1M: 0.15, outputPricePer1M: 0.6, capabilities: ['chat', 'simple', 'code'] },
  { id: 'gpt-4-turbo', provider: 'openai', name: 'gpt-4-turbo', displayName: 'GPT-4 Turbo', tier: 'premium', contextWindow: 128000, inputPricePer1M: 10, outputPricePer1M: 30, capabilities: ['chat', 'code', 'analysis', 'complex'] },
  { id: 'gpt-3.5-turbo', provider: 'openai', name: 'gpt-3.5-turbo', displayName: 'GPT-3.5 Turbo', tier: 'economy', contextWindow: 16385, inputPricePer1M: 0.5, outputPricePer1M: 1.5, capabilities: ['chat', 'simple'] },
  { id: 'text-embedding-3-small', provider: 'openai', name: 'text-embedding-3-small', displayName: 'Embedding 3 Small', tier: 'economy', contextWindow: 8191, inputPricePer1M: 0.02, outputPricePer1M: 0, capabilities: ['embedding'] },
  { id: 'text-embedding-3-large', provider: 'openai', name: 'text-embedding-3-large', displayName: 'Embedding 3 Large', tier: 'standard', contextWindow: 8191, inputPricePer1M: 0.13, outputPricePer1M: 0, capabilities: ['embedding'] },

  // Anthropic
  { id: 'claude-opus-4-20250514', provider: 'anthropic', name: 'claude-opus-4-20250514', displayName: 'Claude Opus 4', tier: 'premium', contextWindow: 200000, inputPricePer1M: 15, outputPricePer1M: 75, capabilities: ['chat', 'code', 'analysis', 'complex'] },
  { id: 'claude-sonnet-4-20250514', provider: 'anthropic', name: 'claude-sonnet-4-20250514', displayName: 'Claude Sonnet 4', tier: 'standard', contextWindow: 200000, inputPricePer1M: 3, outputPricePer1M: 15, capabilities: ['chat', 'code', 'analysis', 'complex'] },
  { id: 'claude-3-5-sonnet-20241022', provider: 'anthropic', name: 'claude-3-5-sonnet-20241022', displayName: 'Claude 3.5 Sonnet', tier: 'standard', contextWindow: 200000, inputPricePer1M: 3, outputPricePer1M: 15, capabilities: ['chat', 'code', 'analysis'] },
  { id: 'claude-3-5-haiku-20241022', provider: 'anthropic', name: 'claude-3-5-haiku-20241022', displayName: 'Claude 3.5 Haiku', tier: 'economy', contextWindow: 200000, inputPricePer1M: 0.8, outputPricePer1M: 4, capabilities: ['chat', 'simple', 'code'] },

  // Google Gemini
  { id: 'gemini-1.5-pro', provider: 'gemini', name: 'gemini-1.5-pro', displayName: 'Gemini 1.5 Pro', tier: 'standard', contextWindow: 2000000, inputPricePer1M: 1.25, outputPricePer1M: 5, capabilities: ['chat', 'code', 'analysis'] },
  { id: 'gemini-1.5-flash', provider: 'gemini', name: 'gemini-1.5-flash', displayName: 'Gemini 1.5 Flash', tier: 'economy', contextWindow: 1000000, inputPricePer1M: 0.075, outputPricePer1M: 0.3, capabilities: ['chat', 'simple'] },
  { id: 'gemini-2.0-flash', provider: 'gemini', name: 'gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', tier: 'economy', contextWindow: 1000000, inputPricePer1M: 0.1, outputPricePer1M: 0.4, capabilities: ['chat', 'simple', 'code'] },

  // Cohere
  { id: 'command-r-plus', provider: 'cohere', name: 'command-r-plus-08-2024', displayName: 'Command R+', tier: 'standard', contextWindow: 128000, inputPricePer1M: 2.5, outputPricePer1M: 10, capabilities: ['chat', 'analysis'] },
  { id: 'command-r', provider: 'cohere', name: 'command-r-08-2024', displayName: 'Command R', tier: 'economy', contextWindow: 128000, inputPricePer1M: 0.15, outputPricePer1M: 0.6, capabilities: ['chat', 'simple'] },
  { id: 'embed-english-v3', provider: 'cohere', name: 'embed-english-v3.0', displayName: 'Embed English v3', tier: 'economy', contextWindow: 512, inputPricePer1M: 0.1, outputPricePer1M: 0, capabilities: ['embedding'] },

  // Mistral
  { id: 'mistral-large', provider: 'mistral', name: 'mistral-large-latest', displayName: 'Mistral Large', tier: 'standard', contextWindow: 128000, inputPricePer1M: 2, outputPricePer1M: 6, capabilities: ['chat', 'code', 'analysis'] },
  { id: 'mistral-small', provider: 'mistral', name: 'mistral-small-latest', displayName: 'Mistral Small', tier: 'economy', contextWindow: 32000, inputPricePer1M: 0.2, outputPricePer1M: 0.6, capabilities: ['chat', 'simple'] },
];

/** Get model info by ID. */
export function getModelInfo(modelId: string): ModelInfo | undefined {
  return MODEL_REGISTRY.find((m) => m.id === modelId || m.name === modelId);
}

/** Get models by provider. */
export function getModelsByProvider(provider: LLMProvider): ModelInfo[] {
  return MODEL_REGISTRY.filter((m) => m.provider === provider);
}

/** Get models by capability. */
export function getModelsForTask(task: TaskType): ModelInfo[] {
  return MODEL_REGISTRY.filter((m) => m.capabilities.includes(task));
}

/** Get cheapest model for a task. */
export function getCheapestModelForTask(task: TaskType, providers?: LLMProvider[]): ModelInfo | undefined {
  let models = getModelsForTask(task);
  if (providers?.length) {
    models = models.filter((m) => providers.includes(m.provider));
  }
  return models.sort((a, b) => a.inputPricePer1M + a.outputPricePer1M - (b.inputPricePer1M + b.outputPricePer1M))[0];
}

/** Calculate cost for a request. */
export function calculateCost(modelId: string, inputTokens: number, outputTokens: number): number {
  const model = getModelInfo(modelId);
  if (!model) return 0;
  return (inputTokens / 1_000_000) * model.inputPricePer1M + (outputTokens / 1_000_000) * model.outputPricePer1M;
}

/** Fallback chain configuration. */
export interface FallbackChain {
  id: string;
  name: string;
  models: string[];
  maxRetries: number;
  retryDelayMs: number;
}

/** Default fallback chains for different tasks. */
export const DEFAULT_FALLBACK_CHAINS: Record<TaskType, string[]> = {
  chat: ['gpt-4o-mini', 'claude-3-5-haiku-20241022', 'gemini-2.0-flash'],
  embedding: ['text-embedding-3-small', 'embed-english-v3'],
  code: ['gpt-4o', 'claude-sonnet-4-20250514', 'gemini-1.5-pro'],
  analysis: ['claude-sonnet-4-20250514', 'gpt-4o', 'gemini-1.5-pro'],
  simple: ['gpt-4o-mini', 'gemini-2.0-flash', 'mistral-small'],
  complex: ['claude-opus-4-20250514', 'gpt-4o', 'gemini-1.5-pro'],
};

/** Model Hub routing decision. */
export interface RoutingDecision {
  model: ModelInfo;
  fallbacks: ModelInfo[];
  reason: string;
}

/** Route a request to the best model based on task and available providers. */
export function routeRequest(
  task: TaskType,
  availableProviders: LLMProvider[],
  preferredModel?: string,
  tier?: ModelTier
): RoutingDecision | null {
  if (preferredModel) {
    const model = getModelInfo(preferredModel);
    if (model && availableProviders.includes(model.provider)) {
      const fallbackIds = DEFAULT_FALLBACK_CHAINS[task].filter((id) => id !== preferredModel);
      const fallbacks = fallbackIds
        .map((id) => getModelInfo(id))
        .filter((m): m is ModelInfo => !!m && availableProviders.includes(m.provider))
        .slice(0, 2);
      return { model, fallbacks, reason: 'User preference' };
    }
  }

  let candidates = getModelsForTask(task).filter((m) => availableProviders.includes(m.provider));

  if (tier) {
    const tiered = candidates.filter((m) => m.tier === tier);
    if (tiered.length) candidates = tiered;
  }

  if (!candidates.length) return null;

  candidates.sort((a, b) => {
    if (a.tier !== b.tier) {
      const tierOrder = { economy: 0, standard: 1, premium: 2 };
      return tierOrder[a.tier] - tierOrder[b.tier];
    }
    return a.inputPricePer1M + a.outputPricePer1M - (b.inputPricePer1M + b.outputPricePer1M);
  });

  const model = candidates[0];
  const fallbacks = candidates.slice(1, 3);

  return {
    model,
    fallbacks,
    reason: tier ? `Best ${tier} model for ${task}` : `Best model for ${task}`,
  };
}

/** Get org cost summary. */
export async function getOrgCostSummary(orgId: string, startDate?: string, endDate?: string): Promise<{
  totalCost: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  callCount: number;
  byModel: { model: string; cost: number; calls: number }[];
  byProvider: { provider: string; cost: number; calls: number }[];
}> {
  let sql = `
    SELECT 
      model,
      provider,
      SUM(cost_usd) as total_cost,
      SUM(input_tokens) as total_input,
      SUM(output_tokens) as total_output,
      COUNT(*) as call_count
    FROM llm_usage_logs
    WHERE org_id = ?
  `;
  const params: unknown[] = [orgId];

  if (startDate) {
    sql += ' AND created_at >= ?';
    params.push(startDate);
  }
  if (endDate) {
    sql += ' AND created_at <= ?';
    params.push(endDate);
  }

  sql += ' GROUP BY model, provider';

  const result = await query(sql, params);
  const rows = result.rows as { model: string; provider: string; total_cost: number; total_input: number; total_output: number; call_count: number }[];

  const byModel: Record<string, { cost: number; calls: number }> = {};
  const byProvider: Record<string, { cost: number; calls: number }> = {};
  let totalCost = 0;
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let callCount = 0;

  for (const row of rows) {
    totalCost += row.total_cost || 0;
    totalInputTokens += row.total_input || 0;
    totalOutputTokens += row.total_output || 0;
    callCount += row.call_count || 0;

    if (row.model) {
      byModel[row.model] = byModel[row.model] || { cost: 0, calls: 0 };
      byModel[row.model].cost += row.total_cost || 0;
      byModel[row.model].calls += row.call_count || 0;
    }

    if (row.provider) {
      byProvider[row.provider] = byProvider[row.provider] || { cost: 0, calls: 0 };
      byProvider[row.provider].cost += row.total_cost || 0;
      byProvider[row.provider].calls += row.call_count || 0;
    }
  }

  return {
    totalCost,
    totalInputTokens,
    totalOutputTokens,
    callCount,
    byModel: Object.entries(byModel).map(([model, data]) => ({ model, ...data })),
    byProvider: Object.entries(byProvider).map(([provider, data]) => ({ provider, ...data })),
  };
}

/** Get user cost summary. */
export async function getUserCostSummary(userId: string, startDate?: string, endDate?: string): Promise<{
  totalCost: number;
  totalTokens: number;
  callCount: number;
  byModel: { model: string; cost: number; calls: number }[];
}> {
  let sql = `
    SELECT 
      model,
      SUM(cost_usd) as total_cost,
      SUM(total_tokens) as total_tokens,
      COUNT(*) as call_count
    FROM llm_usage_logs
    WHERE user_id = ?
  `;
  const params: unknown[] = [userId];

  if (startDate) {
    sql += ' AND created_at >= ?';
    params.push(startDate);
  }
  if (endDate) {
    sql += ' AND created_at <= ?';
    params.push(endDate);
  }

  sql += ' GROUP BY model';

  const result = await query(sql, params);
  const rows = result.rows as { model: string; total_cost: number; total_tokens: number; call_count: number }[];

  let totalCost = 0;
  let totalTokens = 0;
  let callCount = 0;
  const byModel: { model: string; cost: number; calls: number }[] = [];

  for (const row of rows) {
    totalCost += row.total_cost || 0;
    totalTokens += row.total_tokens || 0;
    callCount += row.call_count || 0;
    if (row.model) {
      byModel.push({ model: row.model, cost: row.total_cost || 0, calls: row.call_count || 0 });
    }
  }

  return { totalCost, totalTokens, callCount, byModel };
}

/** Get available providers for a user (from connectors). */
export async function getAvailableProviders(userId: string): Promise<LLMProvider[]> {
  const result = await query(
    "SELECT DISTINCT type FROM connectors WHERE user_id = ? AND category = 'llm' AND status != 'error'",
    [userId]
  );
  return (result.rows as { type: string }[]).map((r) => r.type as LLMProvider);
}

/** Check if a provider is healthy (simple health check). */
export async function checkProviderHealth(provider: LLMProvider, apiKey: string): Promise<boolean> {
  try {
    switch (provider) {
      case 'openai':
        const openaiRes = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        return openaiRes.ok;

      case 'anthropic':
        return true;

      case 'gemini':
        return true;

      default:
        return true;
    }
  } catch {
    return false;
  }
}
