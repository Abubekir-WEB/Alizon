// Web server for the end-to-end tests (playwright.config.ts runs it with Node):
// migrates and seeds the Neon "test" branch, builds the app against it, then
// serves that build. Only the build and the server get DATABASE_URL replaced by
// the test database; the seed step runs with the normal environment, so its own
// check still refuses a DATABASE_URL_TEST that points at the main database.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { getTestDatabaseUrl } from '../src/db/test-database-url.mts';
import { startMockChapa } from './mock-chapa.mts';
import { startMockGemini } from './mock-gemini.mts';
import {
  E2E_CHAPA_PORT,
  E2E_CHAPA_SECRET_KEY,
  E2E_CHAPA_URL,
  E2E_CHAPA_WEBHOOK_SECRET,
  E2E_GEMINI_KEY,
  E2E_GEMINI_PORT,
  E2E_GEMINI_URL,
  E2E_PAYMENT_WINDOW_MINUTES,
  E2E_RATE_LIMIT_MULTIPLIER,
  E2E_SITE_URL,
} from './test-settings.mts';

const port = process.argv[2] ?? '3100';
const fileEnv = existsSync('.env.local') ? parseEnv(readFileSync('.env.local', 'utf8')) : {};
const testDatabaseUrl = getTestDatabaseUrl({ ...fileEnv, ...process.env });
if (!testDatabaseUrl) {
  throw new Error('End-to-end tests need DATABASE_URL_TEST (the Neon "test" branch) in .env.local.');
}

function run(command: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, stdio: 'inherit', env });
    child.on('error', reject);
    child.on('exit', (code, signal) =>
      code === 0 ? resolve() : reject(new Error(`"${command}" stopped (${signal ?? `exit code ${code}`}).`)),
    );
  });
}

// RATE_LIMIT_MULTIPLIER: every test order comes from this one machine, so the
// per-address limits (10 orders / 10 min) are raised for the test server only.
// ORDER_PAYMENT_WINDOW_MINUTES: fixed, so unpaid test orders hold their places
// as they will once online payment is live.
// IMAGE_STORAGE: product photos go to a git-ignored folder of their own, not R2.
// CHAPA_*: test mode with fake keys, and Chapa's API address pointed at the
// stand-in below (honoured in test mode only), so no test ever calls Chapa.
// NOTIFY_*: no message ever leaves the test server.
// GEMINI_* and VOICE_*: the shopping helper talks to the stand-in below (honoured in test mode only),
// with a fake key and a budget no test run reaches.
const appEnv = {
  ...process.env,
  DATABASE_URL: testDatabaseUrl,
  IMAGE_STORAGE: 'local',
  IMAGE_LOCAL_DIR: '.data/e2e-images',
  RATE_LIMIT_MULTIPLIER: String(E2E_RATE_LIMIT_MULTIPLIER),
  ORDER_PAYMENT_WINDOW_MINUTES: String(E2E_PAYMENT_WINDOW_MINUTES),
  CHAPA_MODE: 'test',
  CHAPA_SECRET_KEY: E2E_CHAPA_SECRET_KEY,
  CHAPA_WEBHOOK_SECRET: E2E_CHAPA_WEBHOOK_SECRET,
  CHAPA_API_BASE: E2E_CHAPA_URL,
  NEXT_PUBLIC_SITE_URL: E2E_SITE_URL,
  // Customer messages wait for staff to send them by hand; staff alerts only go to the log.
  NOTIFY_CUSTOMER_CHANNEL: 'telegram-link',
  NOTIFY_STAFF_CHANNEL: 'log',
  VOICE_MODE: 'test',
  VOICE_ENABLED: 'true',
  GEMINI_API_KEY: E2E_GEMINI_KEY,
  GEMINI_API_BASE: E2E_GEMINI_URL,
  VOICE_DAILY_REQUEST_BUDGET: '100000',
};
await startMockChapa({
  port: E2E_CHAPA_PORT,
  secretKey: E2E_CHAPA_SECRET_KEY,
  webhookSecret: E2E_CHAPA_WEBHOOK_SECRET,
  appUrl: E2E_SITE_URL,
});
await startMockGemini({ port: E2E_GEMINI_PORT, apiKey: E2E_GEMINI_KEY });
await run('npm run db:test:setup');
await run('npm run build', appEnv);
await run(`npm run start -- --port ${port}`, appEnv);
