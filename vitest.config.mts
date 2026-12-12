import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { defineConfig } from 'vitest/config';
import { getTestDatabaseUrl } from './src/db/test-database-url.mts';

// Database tests (*.db.test.ts) only ever see the Neon "test" branch: inside
// tests, DATABASE_URL is DATABASE_URL_TEST, or empty so those tests are skipped.
// .env.local is parsed here, not copied into process.env.
const fileEnv = existsSync('.env.local')
  ? (parseEnv(readFileSync('.env.local', 'utf8')) as Record<string, string>)
  : {};
const testDatabaseUrl = getTestDatabaseUrl({ ...fileEnv, ...process.env });

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Next.js handles `server-only` itself; tests run on the server anyway.
      'server-only': fileURLToPath(new URL('./src/test/server-only-stub.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    env: { DATABASE_URL: testDatabaseUrl ?? '' },
    // Test files run one after another: the database tests share the test
    // branch, and one file's sample orders must not show up in another's checks.
    fileParallelism: false,
    // Database hooks (setup and clean-up) open new Neon connections, which can
    // take many seconds each on a slow network.
    hookTimeout: 120_000,
    // next-intl imports `next/navigation` without a file extension, which Node's
    // own loader rejects; Vite resolves it instead (src/i18n/pathname.test.ts
    // compares our getPathname with next-intl's).
    server: { deps: { inline: ['next-intl'] } },
  },
});
