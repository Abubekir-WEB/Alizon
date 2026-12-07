import 'server-only';

/**
 * Logs that something failed, with the error's type and database error code
 * only. Not the message: database errors repeat the query and its parameters,
 * which can hold a customer's name, phone number or address.
 */
export function logError(where: string, error: unknown): void {
  const parts: string[] = [];
  let current = error;
  for (let depth = 0; current && typeof current === 'object' && depth < 5; depth++) {
    const { name, code } = current as { name?: unknown; code?: unknown };
    parts.push([name, code].filter((part) => typeof part === 'string').join(' ') || 'unknown');
    current = (current as { cause?: unknown }).cause;
  }
  console.error(`[${where}] failed: ${parts.join(' <- ') || typeof error}`);
}
