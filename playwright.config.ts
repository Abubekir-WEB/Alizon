import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';
import { getTestDatabaseUrl } from './src/db/test-database-url.mts';

// End-to-end tests run against the production build (as the Next.js docs
// recommend), on a 390x844 phone viewport, in the locally installed Google
// Chrome (`channel: 'chrome'`), so no separate browser download is needed.
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

// The app under test uses the Neon "test" branch, never the database in
// DATABASE_URL: e2e/serve-test-build.mts swaps DATABASE_URL_TEST in for the build
// and the server. Checked here as well, so a missing or wrong value fails fast.
const fileEnv = existsSync('.env.local')
  ? (parseEnv(readFileSync('.env.local', 'utf8')) as Record<string, string>)
  : {};
if (!getTestDatabaseUrl({ ...fileEnv, ...process.env })) {
  throw new Error(
    'End-to-end tests need DATABASE_URL_TEST (the Neon "test" branch) in .env.local. See .env.example.',
  );
}

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // Assertions wait up to 10 s, not the default 5: the first tests reach a server
  // that has just started while all the browsers launch at once, and a client
  // navigation there took 5.4 s in a trace. Warm, it takes well under a second.
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    // Most specs test the shop, not the ordering tour: start each as someone who
    // was already offered it, so its card doesn't cover the cart page.
    // e2e/tour.spec.ts starts from a first visit instead.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: baseURL,
          localStorage: [
            { name: 'alizon.tour.v1', value: JSON.stringify({ status: 'off', step: 0, muted: false, cartOffered: true, pages: {} }) },
          ],
        },
      ],
    },
    // Locally there are no retries, so a failure keeps its trace instead.
    trace: process.env.CI ? 'on-first-retry' : 'retain-on-failure',
  },
  projects: [
    {
      name: 'phone-390x844',
      testIgnore: 'banners-shop.spec.ts',
      use: {
        ...devices['Pixel 7'],
        channel: 'chrome',
        viewport: { width: 390, height: 844 },
      },
    },
    {
      // Live seasonal banners show on every shop page: only after the other specs are done.
      name: 'phone-390x844-live-banners',
      testMatch: 'banners-shop.spec.ts',
      dependencies: ['phone-390x844'],
      use: {
        ...devices['Pixel 7'],
        channel: 'chrome',
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    // Migrates and seeds the test database, builds, then serves the production
    // build. Locally, an app already running on this port is reused (make sure
    // it is a fresh build that uses the test database).
    command: `node e2e/serve-test-build.mts ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
