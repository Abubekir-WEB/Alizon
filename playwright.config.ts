import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against the production build (as the Next.js docs
// recommend), on a 390x844 phone viewport, in the locally installed Google
// Chrome (`channel: 'chrome'`), so no separate browser download is needed.
const PORT = 3100;
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'phone-390x844',
      use: {
        ...devices['Pixel 7'],
        channel: 'chrome',
        viewport: { width: 390, height: 844 },
      },
    },
  ],
  webServer: {
    // Builds, then serves the production build. Locally, an app already
    // running on this port is reused (make sure it is a fresh build).
    command: `npm run build && npm run start -- --port ${PORT}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
