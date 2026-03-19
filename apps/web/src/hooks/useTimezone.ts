'use client';

import { useState, useEffect } from 'react';
import { getStoredTimezone, getTimezone, setTimezone as saveTimezone, onTimezoneChange, COMMON_TIMEZONES } from '@/lib/timezone';

/** Stored timezone ('' = browser default), setter, and list for dropdown. Updates across the app when changed in Settings. */
export function useTimezone(): [string, (tz: string) => void, { value: string; label: string }[]] {
  const [stored, setStored] = useState<string>(() => (typeof window !== 'undefined' ? getStoredTimezone() : ''));

  useEffect(() => {
    const unsubscribe = onTimezoneChange(() => setStored(getStoredTimezone()));
    return unsubscribe;
  }, []);

  const setTimezone = (value: string) => {
    saveTimezone(value);
    setStored(getStoredTimezone());
  };

  return [stored, setTimezone, COMMON_TIMEZONES];
}
