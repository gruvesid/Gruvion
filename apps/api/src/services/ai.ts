// Default 8001 matches scripts/start-ai-service.js on Windows (8000 often reserved). Override with AI_SERVICE_URL in .env.
export const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://localhost:8001';

export interface VectorConfigPayload {
  provider: string;
  api_key: string;
  url?: string | null;
  embedding_model?: string | null;
  vector_size?: number | null;
}

async function getVectorConfigForUser(userId: string | null | undefined): Promise<VectorConfigPayload | null> {
  if (!userId) return null;
  try {
    const { getDefaultOrFirstVectorConfig } = await import('./vector-config');
    const config = await getDefaultOrFirstVectorConfig(userId);
    if (!config) return null;
    return {
      provider: config.provider,
      api_key: config.apiKey,
      url: config.url ?? undefined,
      embedding_model: config.embeddingModel ?? undefined,
      vector_size: config.vectorSize ?? undefined,
    };
  } catch {
    return null;
  }
}

/** Get embedding vectors for texts (AI service /embed). Optional embedding_model, vector_size, llmApiKey (user's OpenAI key from LLM connector). */
export async function getEmbeddings(
  texts: string[],
  options?: { embeddingModel?: string | null; vectorSize?: number | null; llmApiKey?: string | null }
): Promise<number[][]> {
  if (!texts.length) return [];
  const body: { texts: string[]; embedding_model?: string; vector_size?: number; api_key?: string } = { texts };
  if (options?.embeddingModel?.trim()) body.embedding_model = options.embeddingModel.trim();
  if (options?.vectorSize != null && options.vectorSize > 0) body.vector_size = options.vectorSize;
  if (options?.llmApiKey?.trim()) body.api_key = options.llmApiKey.trim();
  const res = await fetch(`${AI_SERVICE_URL}/embed`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Embed failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { vectors?: number[][] };
  return Array.isArray(data.vectors) ? data.vectors : [];
}

/** Check if the AI service is reachable (for Qdrant indexing validation). */
export async function checkAiServiceHealth(): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch(`${AI_SERVICE_URL}/health`, { method: 'GET' });
    if (!res.ok) return { ok: false, message: `AI service returned ${res.status}` };
    return { ok: true };
  } catch (e: any) {
    const msg = e?.cause?.code === 'ECONNREFUSED'
      ? `AI service not reachable at ${AI_SERVICE_URL}. Start it: pnpm dev:ai (from repo root).`
      : (e?.message || String(e));
    return { ok: false, message: msg };
  }
}

/** Vector DB status: backend, reachable, collections. Used by Settings and health UIs. */
export async function getVectorDbStatus(): Promise<{
  backend: 'qdrant' | 'faiss';
  reachable: boolean;
  collections: string[];
  qdrantUrl: string | null;
  dashboardUrl: string | null;
  aiServiceReachable: boolean;
  error?: string;
  hint?: string;
}> {
  const empty = {
    backend: 'qdrant' as const,
    reachable: false,
    collections: [] as string[],
    qdrantUrl: null as string | null,
    dashboardUrl: null as string | null,
    aiServiceReachable: false,
  };
  try {
    const healthRes = await fetch(`${AI_SERVICE_URL}/health`, { method: 'GET' });
    if (!healthRes.ok) {
      const is404 = healthRes.status === 404;
      return {
        ...empty,
        error: is404
          ? 'AI service not found (404).'
          : `AI service returned ${healthRes.status}`,
        hint: is404
          ? `Start the AI service: pnpm dev:ai. If it runs elsewhere, set AI_SERVICE_URL in .env (e.g. http://localhost:8001).`
          : undefined,
      };
    }
    const health = (await healthRes.json()) as {
      vector_store_backend?: string;
      qdrant_url?: string;
      qdrant_reachable?: boolean;
    };
    const backend = (health.vector_store_backend || 'qdrant').trim().toLowerCase();
    const backendTyped = backend === 'faiss' ? 'faiss' : 'qdrant';
    const qdrantUrl = health.qdrant_url || null;
    const reachable = !!health.qdrant_reachable;

    const coll = await getQdrantCollections();
    const collections = coll.collections || [];
    const dashboardUrl =
      qdrantUrl && backendTyped === 'qdrant'
        ? qdrantUrl.replace(/\/?$/, '') + '/dashboard'
        : null;

    const collFailed = !!coll.error;
    return {
      backend: backendTyped,
      reachable,
      collections,
      qdrantUrl: coll.qdrant_url || qdrantUrl || null,
      dashboardUrl,
      aiServiceReachable: true,
      error: collFailed ? coll.error : undefined,
      hint: collFailed && coll.error?.includes('404')
        ? 'Ensure AI service is up to date (apps/ai-service) and has the /qdrant-collections route.'
        : undefined,
    };
  } catch (e: any) {
    const isRefused = e?.cause?.code === 'ECONNREFUSED';
    const error = isRefused
      ? 'AI service not reachable (port 8000).'
      : (e?.message || String(e));
    return {
      ...empty,
      error,
      hint: isRefused
        ? 'Start the AI service: cd apps/ai-service && uvicorn app.main:app --reload --port 8000'
        : undefined,
    };
  }
}

/** List Qdrant collection names from the same instance the AI service uses (default store from env). */
export async function getQdrantCollections(): Promise<{ collections: string[]; qdrant_url?: string; error?: string }> {
  try {
    const res = await fetch(`${AI_SERVICE_URL}/qdrant-collections`, { method: 'GET' });
    if (!res.ok) return { collections: [], error: `AI service returned ${res.status}` };
    const data = (await res.json()) as { collections?: string[]; qdrant_url?: string; error?: string };
    return {
      collections: Array.isArray(data.collections) ? data.collections : [],
      qdrant_url: data.qdrant_url,
      error: data.error,
    };
  } catch (e: any) {
    return {
      collections: [],
      error: e?.cause?.code === 'ECONNREFUSED' ? 'AI service not reachable' : (e?.message || String(e)),
    };
  }
}

/** List collection names using the user's Connect Vector config (Qdrant Cloud / Pinecone). Use for status check. */
export async function getCollectionsForUserVector(userId: string | null | undefined): Promise<{
  collections: string[];
  qdrant_url?: string;
  error?: string;
}> {
  const config = await getVectorConfigForUser(userId);
  if (!config) return { collections: [], error: 'No vector config. Add one in Connect Vector.' };
  const result = await testVectorConnection(config);
  if (!result.success) {
    return { collections: [], qdrant_url: config.url ?? undefined, error: result.error ?? 'Failed to list collections.' };
  }
  const url = config.provider === 'qdrant' ? (config.url ?? undefined) : undefined;
  return {
    collections: Array.isArray(result.collections) ? result.collections : [],
    qdrant_url: url,
    error: undefined,
  };
}

/** Test vector DB connection with given config (for Connect Vector validate). */
export async function testVectorConnection(config: VectorConfigPayload): Promise<{
  success: boolean;
  collections?: string[];
  error?: string;
}> {
  const body = JSON.stringify({
    vector_config: {
      provider: config.provider,
      api_key: config.apiKey,
      url: config.url ?? undefined,
    },
  });
  const opts = { method: 'POST' as const, headers: { 'Content-Type': 'application/json' }, body };

  const tryUrl = async (baseUrl: string): Promise<Response> => {
    let res = await fetch(`${baseUrl}/api/vector/collections`, opts);
    if (res.status === 404) res = await fetch(`${baseUrl}/vector/collections`, opts);
    return res;
  };

  let res: Response;
  try {
    res = await tryUrl(AI_SERVICE_URL);
    // If 404 or connection failed and configured URL is port 8000, retry with 8001 (Windows default)
    if ((!res.ok && res.status === 404) || res.status === 502) {
      const fallback = 'http://localhost:8001';
      if (AI_SERVICE_URL.replace(/\/$/, '').endsWith(':8000') && AI_SERVICE_URL.startsWith('http://localhost')) {
        res = await tryUrl(fallback);
      }
    }
  } catch (e: any) {
    if (e?.cause?.code === 'ECONNREFUSED' && AI_SERVICE_URL.replace(/\/$/, '').endsWith(':8000') && AI_SERVICE_URL.startsWith('http://localhost')) {
      try {
        res = await tryUrl('http://localhost:8001');
      } catch {
        const msg = `AI service not reachable at ${AI_SERVICE_URL}. Start it: pnpm dev:ai (from repo root). Set AI_SERVICE_URL in .env to http://localhost:8001.`;
        return { success: false, error: msg };
      }
    } else {
      const msg = e?.cause?.code === 'ECONNREFUSED'
        ? `AI service not reachable at ${AI_SERVICE_URL}. Start it: pnpm dev:ai (from repo root). Set AI_SERVICE_URL in .env (e.g. http://localhost:8001).`
        : (e?.message || String(e));
      return { success: false, error: msg };
    }
  }

  try {
    if (!res.ok) {
      const text = await res.text();
      if (res.status === 404) {
        return {
          success: false,
          error: `AI service vector test endpoint not found at ${AI_SERVICE_URL}. Start the AI service: pnpm dev:ai (from repo root). Set AI_SERVICE_URL in .env to http://localhost:8001.`,
        };
      }
      return { success: false, error: text || `AI service returned ${res.status}` };
    }
    const data = (await res.json()) as { collections?: string[]; error?: string };
    if (data.error) return { success: false, error: data.error };
    return {
      success: true,
      collections: Array.isArray(data.collections) ? data.collections : [],
    };
  } catch (e: any) {
    return { success: false, error: e?.message || String(e) };
  }
}

export interface LLMOverride {
  provider: string;
  apiKey: string;
  model: string;
}

export async function chatWithAI(data: {
  orgId: string;
  message: string;
  history?: { role: string; content: string }[];
  targetCrm?: string;
  llmConfig?: LLMOverride | null;
  orgName?: string | null;
  userId?: string | null;
}) {
  try {
    const vectorConfig = await getVectorConfigForUser(data.userId);
    const res = await fetch(`${AI_SERVICE_URL}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        org_id: data.orgId,
        message: data.message,
        history: data.history || [],
        target_crm: data.targetCrm || 'dynamics365',
        ...(data.llmConfig && {
          llm_provider: data.llmConfig.provider,
          llm_api_key: data.llmConfig.apiKey,
          llm_model: data.llmConfig.model,
        }),
        ...(data.orgName && { org_name: data.orgName }),
        ...(vectorConfig && { vector_config: vectorConfig }),
      }),
    });

    if (!res.ok) {
      throw new Error(`AI Service error: ${res.status}`);
    }

    return res.json();
  } catch (error: any) {
    if (error?.cause?.code === 'ECONNREFUSED') {
      console.warn('[ai-service] AI service unavailable at', AI_SERVICE_URL);
      return {
        response: 'The AI service is not currently running. Please start the AI service (port 8000) and try again.',
        sources: [],
        target_crm: data.targetCrm || 'dynamics365',
      };
    }
    throw error;
  }
}

export async function indexMetadata(
  orgId: string,
  metadata: Record<string, unknown>,
  orgName?: string | null,
  userId?: string | null
) {
  try {
    const vectorConfig = await getVectorConfigForUser(userId);
    const res = await fetch(`${AI_SERVICE_URL}/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        org_id: orgId,
        metadata,
        ...(orgName && { org_name: orgName }),
        ...(vectorConfig && { vector_config: vectorConfig }),
      }),
    });

    if (!res.ok) {
      const text = await res.text();
      const msg = text ? `${res.status}: ${text.slice(0, 200)}` : `Index error: ${res.status}`;
      console.warn(`[ai-service] Index failed:`, msg);
      return { success: false, message: msg };
    }

    return res.json();
  } catch (error: any) {
    if (error?.cause?.code === 'ECONNREFUSED') {
      console.warn('[ai-service] AI service unavailable — skipping metadata indexing for org', orgId);
      return { success: false, message: 'AI service not reachable (port 8001)' };
    }
    throw error;
  }
}

export async function migrateCode(data: {
  code: string;
  componentType: string;
  orgId: string;
  targetCrm?: string;
  llmConfig?: LLMOverride | null;
  rulebookSystemPrompt?: string | null;
  rulebookRules?: string | null;
  fieldMappingContext?: string | null;
}) {
  try {
    const res = await fetch(`${AI_SERVICE_URL}/migrate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: data.code,
        component_type: data.componentType,
        org_id: data.orgId,
        target_crm: data.targetCrm || 'dynamics365',
        ...(data.llmConfig && {
          llm_provider: data.llmConfig.provider,
          llm_api_key: data.llmConfig.apiKey,
          llm_model: data.llmConfig.model,
        }),
        ...(data.rulebookSystemPrompt && { rulebook_system_prompt: data.rulebookSystemPrompt }),
        ...(data.rulebookRules && { rulebook_rules: data.rulebookRules }),
        ...(data.fieldMappingContext && { field_mapping_context: data.fieldMappingContext }),
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`AI Service migrate error: ${res.status}${text ? ` — ${text.slice(0, 200)}` : ''}`);
    }

    return res.json();
  } catch (error: any) {
    if (error?.cause?.code === 'ECONNREFUSED') {
      throw new Error('AI service is not running. Please start it on port 8001 (uvicorn app.main:app --port 8001).');
    }
    throw error;
  }
}

export async function deleteOrgVectors(
  orgId: string,
  orgName?: string | null,
  userId?: string | null
) {
  try {
    const vectorConfig = await getVectorConfigForUser(userId);
    const body = {
      ...(orgName && { org_name: orgName }),
      ...(vectorConfig && { vector_config: vectorConfig }),
    };
    const res = await fetch(`${AI_SERVICE_URL}/delete/${orgId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: Object.keys(body).length ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      console.warn(`[ai-service] Delete vectors failed with status ${res.status}`);
      return { message: `Delete error: ${res.status}` };
    }

    return res.json();
  } catch (error: any) {
    if (error?.cause?.code === 'ECONNREFUSED') {
      console.warn('[ai-service] AI service unavailable — skipping vector deletion for org', orgId);
      return { message: 'AI service unavailable' };
    }
    throw error;
  }
}

/** Wisdom AI: index synced object schema into vector store for natural language search. Call after data sync. */
export async function indexWisdom(
  orgId: string,
  objects: { apiName: string; label: string; recordCount: number; fieldNames?: string[]; relationships?: { fromField: string; toObject: string }[] }[],
  orgName?: string | null,
  userId?: string | null
) {
  try {
    const vectorConfig = await getVectorConfigForUser(userId);
    const res = await fetch(`${AI_SERVICE_URL}/wisdom/index`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        org_id: orgId,
        objects,
        ...(orgName && { org_name: orgName }),
        ...(vectorConfig && { vector_config: vectorConfig }),
      }),
    });
    if (!res.ok) {
      const text = await res.text();
      const msg = text ? `${res.status}: ${text.slice(0, 200)}` : `Wisdom index error: ${res.status}`;
      console.warn('[ai-service] Wisdom index failed:', msg);
      return { success: false, message: msg };
    }
    return res.json();
  } catch (error: any) {
    if (error?.cause?.code === 'ECONNREFUSED') {
      console.warn('[ai-service] AI service unavailable — skipping Wisdom index for org', orgId);
      return { success: false, message: 'AI service not reachable (port 8000)' };
    }
    throw error;
  }
}

/** Wisdom AI: semantic search over synced schema. Returns best-matching object (and groupBy hint) for natural language. */
export async function searchWisdom(
  orgId: string,
  message: string,
  topK: number = 3,
  orgName?: string | null,
  userId?: string | null
): Promise<{ objectApiName?: string | null; groupByHint?: string | null; results?: { objectApiName?: string; groupByHint?: string; score?: number }[] }> {
  try {
    const vectorConfig = await getVectorConfigForUser(userId);
    const res = await fetch(`${AI_SERVICE_URL}/wisdom/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        org_id: orgId,
        message,
        top_k: topK,
        ...(orgName && { org_name: orgName }),
        ...(vectorConfig && { vector_config: vectorConfig }),
      }),
    });
    if (!res.ok) return {};
    const data = await res.json();
    return {
      objectApiName: data.objectApiName ?? null,
      groupByHint: data.groupByHint ?? null,
      results: data.results ?? [],
    };
  } catch (error: any) {
    if (error?.cause?.code === 'ECONNREFUSED') {
      console.warn('[ai-service] AI service unavailable — skipping Wisdom search');
    }
    return {};
  }
}
