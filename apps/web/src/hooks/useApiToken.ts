'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useState, useRef } from 'react';

const API_URL =
  typeof window !== 'undefined'
    ? (process.env.NEXT_PUBLIC_API_URL?.includes('localhost:4001') ? '/api-backend' : process.env.NEXT_PUBLIC_API_URL || '/api-backend')
    : (process.env.NEXT_PUBLIC_API_URL || process.env.API_URL || 'http://localhost:4001');

const TOKEN_CACHE_KEY = 'gruveon_api_token';
const TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour

function getCachedToken(email: string): string | null {
  try {
    const raw = sessionStorage.getItem(TOKEN_CACHE_KEY);
    if (!raw) return null;
    const { token, cachedEmail, expiresAt } = JSON.parse(raw);
    if (cachedEmail !== email) return null;
    if (Date.now() > expiresAt) { sessionStorage.removeItem(TOKEN_CACHE_KEY); return null; }
    return token;
  } catch { return null; }
}

function setCachedToken(email: string, token: string) {
  try {
    sessionStorage.setItem(TOKEN_CACHE_KEY, JSON.stringify({ token, cachedEmail: email, expiresAt: Date.now() + TOKEN_TTL_MS }));
  } catch {}
}

function clearCachedToken() {
  try { sessionStorage.removeItem(TOKEN_CACHE_KEY); } catch {}
}

export interface CurrentUserData {
  id: string;
  plan: string;
  role: string;
  features: Record<string, boolean>;
  trialEndsAt: string | null;
  preferences: Record<string, unknown>;
}

export function useApiToken() {
  const { data: session, status } = useSession();
  const [token, setToken] = useState<string | null>(null);
  const [userData, setUserData] = useState<CurrentUserData | null>(null);
  const [connectionError, setConnectionError] = useState<boolean>(false);
  const loggedRef = useRef(false);

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'unauthenticated' || !session?.user?.email) {
      setToken(null);
      setUserData(null);
      setConnectionError(false);
      clearCachedToken();
      return;
    }

    const email = session.user.email!;

    // Return cached token immediately to avoid hitting rate limits on every page mount
    const cached = getCachedToken(email);
    if (cached) {
      setToken(cached);
      setConnectionError(false);
      return;
    }

    loggedRef.current = false;

    async function getToken() {
      try {
        const res = await fetch(`${API_URL}/api/auth/token`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: session!.user!.email,
            name: session!.user!.name,
            id: session!.user!.id,
          }),
        });

        if (res.status === 429) {
          // Rate limited — retry once after 2 seconds
          await new Promise(r => setTimeout(r, 2000));
          return getToken();
        }

        if (res.ok) {
          setConnectionError(false);
          const data = await res.json();
          const newToken = data.token;
          setCachedToken(email, newToken);
          setToken(newToken);

          try {
            const meRes = await fetch(`${API_URL}/api/auth/me`, {
              headers: { Authorization: `Bearer ${newToken}` },
            });
            if (meRes.ok) {
              const me = await meRes.json();
              let features: Record<string, boolean> = {};
              try {
                if (me.features) {
                  features = typeof me.features === 'string' ? JSON.parse(me.features) : me.features;
                }
              } catch {}
              let preferences: Record<string, unknown> = {};
              try {
                if (me.preferences) {
                  preferences = typeof me.preferences === 'string' ? JSON.parse(me.preferences) : me.preferences;
                }
              } catch {}
              const ud: CurrentUserData = {
                id: me.id,
                plan: me.plan || 'free',
                role: me.role || 'user',
                features,
                trialEndsAt: me.trial_ends_at ?? null,
                preferences,
              };
              setUserData(ud);
            }
          } catch (meErr) {
            console.error('Failed to fetch current user data:', meErr);
          }
        }
      } catch (error) {
        setConnectionError(true);
        if (!loggedRef.current) {
          loggedRef.current = true;
          console.error('Failed to get API token. Is the API server running?', error);
        }
      }
    }

    getToken();
  }, [status, session?.user?.email, session?.user?.id, session?.user?.name]); // Run when session resolves; avoid clearing during loading

  return { token, userData, connectionError };
}
