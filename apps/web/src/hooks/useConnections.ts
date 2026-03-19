'use client';

import { useState, useEffect } from 'react';
import { useApi } from './useApi';

export interface ConnectionsState {
  hasLLM: boolean;
  hasVector: boolean;
  loading: boolean;
}

const CACHE_TTL_MS = 60 * 1000; // 1 minute
let connectionsCache: { hasLLM: boolean; hasVector: boolean; ts: number } | null = null;

/**
 * Checks whether the user has at least one LLM config and one vector config saved.
 * Used to gate AI features (Agent Chat, Code Converter, Sense, Index to Qdrant).
 * Results are cached for 1 minute to avoid refetching on every page navigation.
 */
export function useConnections(): ConnectionsState {
  const { apiFetch, isReady } = useApi();
  const [hasLLM, setHasLLM] = useState(connectionsCache?.hasLLM ?? false);
  const [hasVector, setHasVector] = useState(connectionsCache?.hasVector ?? false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isReady) return;

    // Use cached result if fresh
    if (connectionsCache && Date.now() - connectionsCache.ts < CACHE_TTL_MS) {
      setHasLLM(connectionsCache.hasLLM);
      setHasVector(connectionsCache.hasVector);
      setLoading(false);
      return;
    }

    let cancelled = false;

    async function check() {
      try {
        // Check both new connectors table and legacy configs table in parallel.
        // A user may have their LLM in one table and their vector config in the other,
        // so we must always check both sources regardless of what the v1 endpoint returns.
        const [llmFromV1, vecFromV1, llmLegacy, vecLegacy] = await Promise.all([
          apiFetch('/v1/connectors?category=llm').then((d: any) => (d.connectors?.length ?? 0) > 0).catch(() => false),
          apiFetch('/v1/connectors?category=vector').then((d: any) => (d.connectors?.length ?? 0) > 0).catch(() => false),
          apiFetch('/api/llm/configs').then((d: any) => (d.configs?.length ?? 0) > 0).catch(() => false),
          apiFetch('/api/vector/configs').then((d: any) => (d.configs?.length ?? 0) > 0).catch(() => false),
        ]);
        if (cancelled) return;
        const hasLLMResult = llmFromV1 || llmLegacy;
        const hasVectorResult = vecFromV1 || vecLegacy;
        connectionsCache = { hasLLM: hasLLMResult, hasVector: hasVectorResult, ts: Date.now() };
        setHasLLM(hasLLMResult);
        setHasVector(hasVectorResult);
      } catch {
        if (cancelled) return;
        setHasLLM(false);
        setHasVector(false);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    check();

    return () => {
      cancelled = true;
    };
  }, [isReady, apiFetch]);

  return { hasLLM, hasVector, loading };
}
