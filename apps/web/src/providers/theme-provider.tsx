'use client';

import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type Theme = 'standard' | 'light' | 'dark' | 'anime' | 'spiderverse' | 'lionking' | 'deadpool' | 'chupachups';

const STORAGE_KEY = 'orbit_theme';
const THEME_VALUES: Theme[] = ['standard', 'light', 'dark', 'anime', 'spiderverse', 'lionking', 'deadpool', 'chupachups'];

function getStoredTheme(): Theme {
  if (typeof window === 'undefined') return 'standard';
  const stored = localStorage.getItem(STORAGE_KEY);
  if (THEME_VALUES.includes(stored as Theme)) return stored as Theme;
  return 'standard';
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  /* Only add .dark for Batman Dark theme; anime has its own [data-theme="anime"] vars (pink) */
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}

type ThemeContextValue = {
  theme: Theme;
  setTheme: (theme: Theme) => void;
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('standard');
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const stored = getStoredTheme();
    setThemeState(stored);
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    applyTheme(theme);
  }, [mounted, theme]);

  const setTheme = useCallback((next: Theme) => {
    setThemeState(next);
    applyTheme(next);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      theme: 'standard' as Theme,
      setTheme: (_: Theme) => {},
    };
  }
  return ctx;
}
