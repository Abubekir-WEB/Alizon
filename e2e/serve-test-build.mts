// Web server for the end-to-end tests (playwright.config.ts runs it with Node):
// migrates and seeds the Neon "test" branch, builds the app against it, then
// serves that build. Only the build and the server get DATABASE_URL replaced by
// the test database; the seed step runs with the normal environment, so its own
// check still refuses a DATABASE_URL_TEST that points at the main database.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { getTestDatabaseUrl } from '../src/db/test-database-url.mts';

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

const appEnv = { ...process.env, DATABASE_URL: testDatabaseUrl };
await run('npm run db:test:setup');
await run('npm run build', appEnv);
await run(`npm run start -- --port ${port}`, appEnv);
