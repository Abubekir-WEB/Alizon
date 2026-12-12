// Telling a failed connection to the database apart from a failed statement,
// and trying work once more after the first. Opening a connection can fail
// when the network is slow or Neon is waking a paused database; trying again
// then usually works. No imports: unit tests load this file directly.
//
// The same rules as isConnectionError() in src/db/pool.ts on the Neon pool
// branch (claude/great-perlman-1cdd4c); when that lands, keep one of the two.

/** Postgres error codes (besides class 08, connection_exception) for a connection the server ended. */
const CONNECTION_SQLSTATES = new Set([
  '57P01', // admin_shutdown: Neon suspended (scaled to zero) or restarted the compute
  '57P02', // crash_shutdown
  '57P03', // cannot_connect_now
  '57P05', // idle_session_timeout
]);

/** Node.js error codes for a network failure. */
const NETWORK_ERROR_CODES = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EPIPE',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ENETDOWN',
  'ENOTFOUND',
  'EAI_AGAIN',
]);

/** How node-postgres and the Neon driver report a connection that ended or never opened. */
const CONNECTION_MESSAGES = [
  'Connection terminated', // "... unexpectedly", "... due to connection timeout"
  'Client has encountered a connection error and is not queryable',
  'All attempts to open a WebSocket',
];

/**
 * True if `error`, or one of its causes, says the connection to the database
 * failed (rather than the statement). The Neon driver reports a WebSocket that
 * failed to open with the socket's error event, which is not an `Error`.
 */
export function isConnectionError(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < 5 && current !== null && typeof current === 'object'; depth++) {
    const { code, message, type, cause } = current as { code?: unknown; message?: unknown; type?: unknown; cause?: unknown };
    if (!(current instanceof Error) && type === 'error') return true;
    if (
      typeof code === 'string' &&
      (code.startsWith('08') || CONNECTION_SQLSTATES.has(code) || NETWORK_ERROR_CODES.has(code))
    ) {
      return true;
    }
    if (typeof message === 'string' && CONNECTION_MESSAGES.some((text) => message.startsWith(text))) return true;
    current = cause;
  }
  return false;
}

/**
 * Runs `work`, and runs it once more if it failed because the connection to
 * the database failed (isConnectionError). Only for work that is safe to run
 * twice. `onRetry` hears about the first failure (to log it).
 */
export async function retryOnConnectionError<T>(
  work: () => Promise<T>,
  onRetry: (error: unknown) => void = () => {},
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!isConnectionError(error)) throw error;
    onRetry(error);
    return work();
  }
}

/** True if a unique constraint (Postgres error 23505) stopped the query. */
export function isUniqueViolation(error: unknown, constraint: string): boolean {
  for (let current = error; current && typeof current === 'object'; current = (current as { cause?: unknown }).cause) {
    const { code, constraint: name } = current as { code?: unknown; constraint?: unknown };
    if (code === '23505' && name === constraint) return true;
  }
  return false;
}
