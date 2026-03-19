'use client';

import { useApiToken } from './useApiToken';
import { useCallback, useMemo, useRef } from 'react';

// In the browser: if the API is on localhost, call it directly (avoids the
// Next.js rewrite proxy whose default timeout kills long-running requests like
// C# compilation + D365 plugin registration). CORS allows this because the
// Node API sets origin: http://localhost:3001.
const API_URL =
  typeof window !== 'undefined'
    ? (process.env.NEXT_PUBLIC_API_URL?.includes('localhost') ? process.env.NEXT_PUBLIC_API_URL : process.env.NEXT_PUBLIC_API_URL || '/api-backend')
    : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001');

interface ApiResponse {
  ok: boolean;
  status: number;
  json: () => Promise<any>;
  text: () => Promise<string>;
  [key: string]: any;
}

export function useApi() {
  const { token, userData, connectionError } = useApiToken();
  const tokenRef = useRef(token);
  
  // Update ref synchronously during render so it's always current
  tokenRef.current = token;

  const apiFetch = useCallback(
    async (path: string, options: RequestInit & { returnRawResponse?: boolean } = {}) => {
      const { returnRawResponse, ...fetchOptions } = options;
      const currentToken = tokenRef.current;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(fetchOptions.headers as Record<string, string>),
      };

      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }

      const res = await fetch(`${API_URL}${path}`, {
        ...fetchOptions,
        headers,
      });

      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: 'Request failed' }));
        throw new Error(error.error || 'Request failed');
      }

      if (returnRawResponse) return res;
      return res.json();
    },
    []
  );

  /**
   * Stream SSE events from an API endpoint.
   * Returns an async generator that yields parsed SSE data objects.
   * Pass an AbortController signal via options.signal to allow cancellation.
   */
  const apiStream = useCallback(
    async function* (path: string, options: RequestInit = {}): AsyncGenerator<any> {
      const currentToken = tokenRef.current;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string>),
      };

      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }

      const res = await fetch(`${API_URL}${path}`, {
        ...options,
        headers,
      });

      if (!res.ok) {
        const error = await res.json().catch(() => ({ error: 'Stream failed' }));
        throw new Error(error.error || 'Stream failed');
      }

      if (!res.body) {
        throw new Error('No response body');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split('\n\n');
          buffer = parts.pop() || '';

          for (const part of parts) {
            const line = part.trim();
            if (line.startsWith('data: ')) {
              try {
                yield JSON.parse(line.slice(6));
              } catch {
                // skip malformed JSON
              }
            }
          }
        }

        // Process any remaining buffer
        if (buffer.trim().startsWith('data: ')) {
          try {
            yield JSON.parse(buffer.trim().slice(6));
          } catch {}
        }
      } finally {
        reader.releaseLock();
      }
    },
    []
  );

  const request = useCallback(
    async (method: string, path: string, body?: unknown): Promise<ApiResponse> => {
      const currentToken = tokenRef.current;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };

      if (currentToken) {
        headers['Authorization'] = `Bearer ${currentToken}`;
      }

      try {
        const res = await fetch(`${API_URL}${path}`, {
          method,
          headers,
          body: body ? JSON.stringify(body) : undefined,
        });

        const text = await res.text();
        let data: unknown;
        try {
          data = JSON.parse(text);
        } catch {
          data = { text };
        }

        return {
          ok: res.ok,
          status: res.status,
          json: async () => data,
          text: async () => text,
        };
      } catch (error) {
        return {
          ok: false,
          status: 0,
          json: async () => ({
            error: error instanceof Error ? error.message : 'Request failed',
          }),
          text: async () => error instanceof Error ? error.message : 'Request failed',
        };
      }
    },
    []
  );

  const apiMethods = useMemo(
    () => ({
      get: (path: string) => request('GET', path),
      post: (path: string, body?: unknown) => request('POST', path, body),
      put: (path: string, body?: unknown) => request('PUT', path, body),
      delete: (path: string) => request('DELETE', path),
      patch: (path: string, body?: unknown) => request('PATCH', path, body),
    }),
    [request]
  );

  return {
    apiFetch,
    apiStream,
    isReady: !!token,
    userData,
    connectionError,
    ...apiMethods,
  };
}
