'use client';

import { useCallback, useMemo, useRef } from 'react';
import { useApiToken } from '@/hooks/useApiToken';

const API_URL =
  typeof window !== 'undefined'
    ? (process.env.NEXT_PUBLIC_API_URL?.includes('localhost:4001') ? '/api-backend' : process.env.NEXT_PUBLIC_API_URL || '/api-backend')
    : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4001');

/**
 * Response-like interface that mimics fetch Response
 * for compatibility with existing code.
 */
interface ApiResponse {
  ok: boolean;
  status: number;
  json: () => Promise<any>;
  text: () => Promise<string>;
  [key: string]: any;
}

interface ApiClient {
  get: (path: string) => Promise<ApiResponse>;
  post: (path: string, body?: unknown) => Promise<ApiResponse>;
  put: (path: string, body?: unknown) => Promise<ApiResponse>;
  delete: (path: string) => Promise<ApiResponse>;
  patch: (path: string, body?: unknown) => Promise<ApiResponse>;
  isReady: boolean;
}

export function useApi(): ApiClient {
  const { token } = useApiToken();
  const tokenRef = useRef(token);
  
  // Update ref synchronously during render so it's always current
  tokenRef.current = token;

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

  const isReady = !!token;

  return useMemo(
    () => ({
      get: (path: string) => request('GET', path),
      post: (path: string, body?: unknown) => request('POST', path, body),
      put: (path: string, body?: unknown) => request('PUT', path, body),
      delete: (path: string) => request('DELETE', path),
      patch: (path: string, body?: unknown) => request('PATCH', path, body),
      isReady,
    }),
    [request, isReady]
  );
}
