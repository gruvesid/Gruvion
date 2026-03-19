/**
 * Phase 4.3 — Model Hub Routes.
 * API for model registry, routing, and cost tracking.
 */
import { Hono } from 'hono';
import { authMiddleware } from '../middleware/auth';
import { requirePermission } from '../services/rbac';
import { getOrgByIdForUser } from '../services/organization';
import {
  MODEL_REGISTRY,
  DEFAULT_FALLBACK_CHAINS,
  getModelInfo,
  getModelsByProvider,
  getModelsForTask,
  getCheapestModelForTask,
  routeRequest,
  getOrgCostSummary,
  getUserCostSummary,
  getAvailableProviders,
  calculateCost,
  type TaskType,
  type LLMProvider,
  type ModelTier,
} from '../services/model-hub';

const modelHub = new Hono();

/** Resolve org_id from header or query. */
async function resolveOrgId(c: { req: { header: (n: string) => string | undefined; query: (n: string) => string | undefined } }, userId: string): Promise<string | null> {
  const orgId = c.req.query('orgId') || c.req.header('X-Org-Id');
  if (!orgId || !String(orgId).trim()) return null;
  const org = await getOrgByIdForUser(String(orgId).trim(), userId);
  return org ? org.id : null;
}

/** GET /v1/model-hub/models — List all models in registry. */
modelHub.get('/model-hub/models', authMiddleware, async (c) => {
  const provider = c.req.query('provider') as LLMProvider | undefined;
  const task = c.req.query('task') as TaskType | undefined;
  const tier = c.req.query('tier') as ModelTier | undefined;

  let models = MODEL_REGISTRY;

  if (provider) {
    models = models.filter((m) => m.provider === provider);
  }

  if (task) {
    models = models.filter((m) => m.capabilities.includes(task));
  }

  if (tier) {
    models = models.filter((m) => m.tier === tier);
  }

  return c.json({
    models: models.map((m) => ({
      id: m.id,
      provider: m.provider,
      name: m.name,
      displayName: m.displayName,
      tier: m.tier,
      contextWindow: m.contextWindow,
      inputPricePer1M: m.inputPricePer1M,
      outputPricePer1M: m.outputPricePer1M,
      capabilities: m.capabilities,
    })),
    count: models.length,
  });
});

/** GET /v1/model-hub/models/:id — Get model details. */
modelHub.get('/model-hub/models/:id', authMiddleware, async (c) => {
  const id = c.req.param('id');
  const model = getModelInfo(id);

  if (!model) return c.json({ error: 'Model not found' }, 404);

  return c.json({ model });
});

/** GET /v1/model-hub/providers — List supported providers. */
modelHub.get('/model-hub/providers', authMiddleware, async (c) => {
  const providers = ['openai', 'anthropic', 'gemini', 'cohere', 'mistral', 'ollama'];
  const user = c.get('user');
  const availableProviders = await getAvailableProviders(user.id);

  return c.json({
    providers: providers.map((p) => ({
      id: p,
      name: p.charAt(0).toUpperCase() + p.slice(1),
      isConfigured: availableProviders.includes(p as LLMProvider),
      modelCount: getModelsByProvider(p as LLMProvider).length,
    })),
  });
});

/** GET /v1/model-hub/fallbacks — Get default fallback chains. */
modelHub.get('/model-hub/fallbacks', authMiddleware, async (c) => {
  const chains: { task: string; models: { id: string; name: string; provider: string }[] }[] = [];

  for (const [task, modelIds] of Object.entries(DEFAULT_FALLBACK_CHAINS)) {
    const models = modelIds
      .map((id) => {
        const m = getModelInfo(id);
        return m ? { id: m.id, name: m.displayName, provider: m.provider } : null;
      })
      .filter((m): m is { id: string; name: string; provider: string } => !!m);

    chains.push({ task, models });
  }

  return c.json({ fallbackChains: chains });
});

/** POST /v1/model-hub/route — Route a request to the best model. */
modelHub.post('/model-hub/route', authMiddleware, async (c) => {
  const user = c.get('user');
  const body = await c.req.json().catch(() => ({}));
  const { task, preferredModel, tier } = body as { task?: TaskType; preferredModel?: string; tier?: ModelTier };

  if (!task) {
    return c.json({ error: 'task is required (chat, embedding, code, analysis, simple, complex)' }, 400);
  }

  const availableProviders = await getAvailableProviders(user.id);

  if (!availableProviders.length) {
    return c.json({ error: 'No LLM providers configured. Add a connector in Connectors > LLM.' }, 400);
  }

  const decision = routeRequest(task, availableProviders, preferredModel, tier);

  if (!decision) {
    return c.json({ error: `No available model for task: ${task}` }, 400);
  }

  return c.json({
    recommendation: {
      model: {
        id: decision.model.id,
        name: decision.model.displayName,
        provider: decision.model.provider,
        tier: decision.model.tier,
        inputPricePer1M: decision.model.inputPricePer1M,
        outputPricePer1M: decision.model.outputPricePer1M,
      },
      fallbacks: decision.fallbacks.map((m) => ({
        id: m.id,
        name: m.displayName,
        provider: m.provider,
      })),
      reason: decision.reason,
    },
  });
});

/** POST /v1/model-hub/calculate-cost — Calculate cost for tokens. */
modelHub.post('/model-hub/calculate-cost', authMiddleware, async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { model, inputTokens, outputTokens } = body as { model?: string; inputTokens?: number; outputTokens?: number };

  if (!model) return c.json({ error: 'model is required' }, 400);

  const modelInfo = getModelInfo(model);
  if (!modelInfo) return c.json({ error: 'Model not found' }, 404);

  const input = inputTokens || 0;
  const output = outputTokens || 0;
  const cost = calculateCost(model, input, output);

  return c.json({
    model: modelInfo.displayName,
    inputTokens: input,
    outputTokens: output,
    totalTokens: input + output,
    inputCost: (input / 1_000_000) * modelInfo.inputPricePer1M,
    outputCost: (output / 1_000_000) * modelInfo.outputPricePer1M,
    totalCost: cost,
    currency: 'USD',
  });
});

/** GET /v1/model-hub/cost/org — Get org cost summary. */
modelHub.get('/model-hub/cost/org', authMiddleware, requirePermission('metrics:read'), async (c) => {
  const user = c.get('user');
  const orgId = await resolveOrgId(c, user.id);

  if (!orgId) {
    return c.json({ error: 'orgId or X-Org-Id required' }, 400);
  }

  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');

  const summary = await getOrgCostSummary(orgId, startDate, endDate);

  return c.json({
    orgId,
    period: { startDate: startDate || 'all-time', endDate: endDate || 'now' },
    ...summary,
    currency: 'USD',
  });
});

/** GET /v1/model-hub/cost/user — Get user cost summary. */
modelHub.get('/model-hub/cost/user', authMiddleware, async (c) => {
  const user = c.get('user');
  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');

  const summary = await getUserCostSummary(user.id, startDate, endDate);

  return c.json({
    userId: user.id,
    period: { startDate: startDate || 'all-time', endDate: endDate || 'now' },
    ...summary,
    currency: 'USD',
  });
});

/** GET /v1/model-hub/cheapest — Get cheapest model for a task. */
modelHub.get('/model-hub/cheapest', authMiddleware, async (c) => {
  const user = c.get('user');
  const task = c.req.query('task') as TaskType | undefined;

  if (!task) {
    return c.json({ error: 'task query param is required' }, 400);
  }

  const availableProviders = await getAvailableProviders(user.id);
  const model = getCheapestModelForTask(task, availableProviders.length ? availableProviders : undefined);

  if (!model) {
    return c.json({ error: `No model available for task: ${task}` }, 404);
  }

  return c.json({
    model: {
      id: model.id,
      name: model.displayName,
      provider: model.provider,
      tier: model.tier,
      inputPricePer1M: model.inputPricePer1M,
      outputPricePer1M: model.outputPricePer1M,
    },
    task,
    isAvailable: availableProviders.includes(model.provider),
  });
});

export default modelHub;
