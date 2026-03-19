/**
 * Phase 4.3 — Structured logging. JSON lines for log aggregation (Datadog/CloudWatch/Loki).
 */
type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  level: LogLevel;
  event: string;
  ts: string;
  msg?: string;
  [key: string]: unknown;
}

function format(level: LogLevel, event: string, data?: Record<string, unknown>): string {
  const entry: LogEntry = {
    level,
    event,
    ts: new Date().toISOString(),
    ...data,
  };
  return JSON.stringify(entry);
}

export const logger = {
  debug(event: string, data?: Record<string, unknown>): void {
    console.debug(format('debug', event, data));
  },
  info(event: string, data?: Record<string, unknown>): void {
    console.info(format('info', event, data));
  },
  warn(event: string, data?: Record<string, unknown>): void {
    console.warn(format('warn', event, data));
  },
  error(event: string, data?: Record<string, unknown>): void {
    console.error(format('error', event, data));
  },
};
