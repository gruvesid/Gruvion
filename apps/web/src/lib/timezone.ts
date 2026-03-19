/**
 * User timezone preference for Gruveon. Stored in localStorage; used to format all dates across the app.
 */
const STORAGE_KEY = 'orbit_timezone';
const EVENT_NAME = 'orbit-timezone-changed';

function getBrowserTimezone(): string {
  if (typeof Intl === 'undefined' || !Intl.DateTimeFormat) return 'UTC';
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Get the raw stored value ('' = browser default). Use for dropdown selection. */
export function getStoredTimezone(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem(STORAGE_KEY) ?? '';
}

/** Get the user's selected timezone (stored) or browser default. Use for formatting dates. */
export function getTimezone(): string {
  if (typeof window === 'undefined') return 'UTC';
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === '' || stored === null) return getBrowserTimezone();
  return stored;
}

/** Save timezone and notify listeners. Use empty string for "Browser default". */
export function setTimezone(timezone: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, timezone);
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: timezone }));
}

/** Subscribe to timezone changes (e.g. from Settings). */
export function onTimezoneChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => callback();
  window.addEventListener(EVENT_NAME, handler);
  return () => window.removeEventListener(EVENT_NAME, handler);
}

/** Format an ISO date string in the user's timezone. Returns 'Never' or fallback for null/empty. */
export function formatInTimezone(
  iso: string | null | undefined,
  options: Intl.DateTimeFormatOptions = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }
): string {
  if (!iso) return 'Never';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const tz = getTimezone();
    return d.toLocaleString(undefined, { ...options, timeZone: tz });
  } catch {
    return iso;
  }
}

/** Format for "last sync" style: relative (e.g. "5m ago") or absolute date in user's timezone. */
export function formatSyncTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    const tz = getTimezone();
    return d.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
      timeZone: tz,
    });
  } catch {
    return iso;
  }
}

/** Full datetime string in user timezone (for tooltips / titles). */
export function formatDateTimeLong(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  return formatInTimezone(iso, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

/** Common timezones for the Settings dropdown. */
export const COMMON_TIMEZONES: { value: string; label: string }[] = [
  { value: '', label: 'Browser default' },
  { value: 'UTC', label: 'UTC' },
  { value: 'America/New_York', label: 'Eastern (US)' },
  { value: 'America/Chicago', label: 'Central (US)' },
  { value: 'America/Denver', label: 'Mountain (US)' },
  { value: 'America/Los_Angeles', label: 'Pacific (US)' },
  { value: 'America/Phoenix', label: 'Arizona' },
  { value: 'America/Toronto', label: 'Toronto' },
  { value: 'America/Vancouver', label: 'Vancouver' },
  { value: 'Europe/London', label: 'London' },
  { value: 'Europe/Paris', label: 'Paris' },
  { value: 'Europe/Berlin', label: 'Berlin' },
  { value: 'Europe/Amsterdam', label: 'Amsterdam' },
  { value: 'Europe/Moscow', label: 'Moscow' },
  { value: 'Asia/Dubai', label: 'Dubai' },
  { value: 'Asia/Kolkata', label: 'India (IST)' },
  { value: 'Asia/Singapore', label: 'Singapore' },
  { value: 'Asia/Hong_Kong', label: 'Hong Kong' },
  { value: 'Asia/Tokyo', label: 'Tokyo' },
  { value: 'Australia/Sydney', label: 'Sydney' },
  { value: 'Australia/Melbourne', label: 'Melbourne' },
  { value: 'Pacific/Auckland', label: 'Auckland' },
];
