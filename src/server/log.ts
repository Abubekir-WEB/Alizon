import 'server-only';
import { randomUUID } from 'node:crypto';

// Structured logs (Milestone 6): one JSON line per event, with a request id
// when there is one. Nothing personal or secret may reach a log: fields whose
// name suggests a secret are dropped, phone numbers are masked and long
// token-like strings are cut out, whatever the caller passes.

export type LogLevel = 'info' | 'warn' | 'error';
export type LogFields = Record<string, string | number | boolean | null | undefined>;

const SECRET_KEY = /pass|secret|token|key|auth|cookie|session|phone|email|name|address/i;
const PHONE = /(?:\+?251|0)[79]\d{8}/g;
const TOKEN_LIKE = /[A-Za-z0-9_\-.~+/=]{32,}/g;

/** A value safe to log: phones masked to their last 3 digits, long token-like strings removed. */
export function cleanLogValue(value: string): string {
  return value.replace(TOKEN_LIKE, '[redacted]').replace(PHONE, (phone) => `••${phone.slice(-3)}`).slice(0, 300);
}

/** The JSON line for an event (exported for tests). */
export function logLine(level: LogLevel, event: string, fields: LogFields = {}, requestId?: string): string {
  const safe: Record<string, string | number | boolean | null> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    safe[key] = SECRET_KEY.test(key) ? '[redacted]' : typeof value === 'string' ? cleanLogValue(value) : value;
  }
  return JSON.stringify({
    level,
    event: cleanLogValue(event),
    ...(requestId ? { requestId: cleanLogValue(requestId) } : {}),
    time: new Date().toISOString(),
    ...safe,
  });
}

export function log(level: LogLevel, event: string, fields?: LogFields, requestId?: string): void {
  const line = logLine(level, event, fields, requestId);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

/** The request's id: ours from the proxy, else Vercel's, else a new one. */
export function requestIdOf(headers: Headers): string {
  return headers.get('x-request-id') ?? headers.get('x-vercel-id') ?? randomUUID();
}
