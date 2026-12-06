// Picks the database for automated tests (Vitest integration tests and the
// Playwright end-to-end run). Tests write data, so they must never run against
// the dev database. No imports, and `.mts` (always an ES module): the Vitest
// and Playwright configs and the seed script load this file directly.

type Env = Record<string, string | undefined>;

/**
 * The direct (unpooled) form of a Neon connection string. Neon's pooled host is
 * the direct host with "-pooler" added to the endpoint ID; any other URL comes
 * back unchanged. Migrations need the direct connection (Neon's guidance).
 */
export function directConnectionUrl(url: string): string {
  const parsed = new URL(url);
  parsed.hostname = parsed.hostname.replace('-pooler.', '.');
  return parsed.toString();
}

/** Host without Neon's "-pooler" suffix plus database name: one Neon branch database. */
function databaseIdentity(url: string): string {
  const { hostname, pathname } = new URL(directConnectionUrl(url));
  return `${hostname}${pathname}`;
}

/**
 * Returns DATABASE_URL_TEST, or undefined when it is not set. Throws when it
 * points at the same database as DATABASE_URL or DATABASE_URL_UNPOOLED.
 */
export function getTestDatabaseUrl(env: Env): string | undefined {
  const testUrl = env.DATABASE_URL_TEST?.trim();
  if (!testUrl) return undefined;

  for (const name of ['DATABASE_URL', 'DATABASE_URL_UNPOOLED'] as const) {
    const otherUrl = env[name]?.trim();
    if (otherUrl && databaseIdentity(otherUrl) === databaseIdentity(testUrl)) {
      throw new Error(
        `DATABASE_URL_TEST points at the same database as ${name}. ` +
          'Use the connection string of the Neon "test" branch, so tests never change dev data.',
      );
    }
  }
  return testUrl;
}
