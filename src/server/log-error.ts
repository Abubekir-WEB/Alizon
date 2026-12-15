import 'server-only';
import { log } from './log';

/**
 * Logs that something failed, with the error's type and database error code
 * only. Not the message: database errors repeat the query and its parameters,
 * which can hold a customer's name, phone number or address. One JSON line
 * (./log.ts), with the request id when the caller has it.
 */
export function logError(where: string, error: unknown, requestId?: string): void {
  const parts: string[] = [];
  let current = error;
  for (let depth = 0; current && typeof current === 'object' && depth < 5; depth++) {
    const { name, code } = current as { name?: unknown; code?: unknown };
    parts.push([name, code].filter((part) => typeof part === 'string').join(' ') || 'unknown');
    current = (current as { cause?: unknown }).cause;
  }
  log('error', 'failed', { where, error: parts.join(' <- ') || typeof error }, requestId);
}
