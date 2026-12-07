// Loads the sample catalog (src/db/seed/data.ts). Run with Node directly:
//   npm run db:seed        -> the dev database (DATABASE_URL)
//   npm run db:test:setup  -> migrates the test database (DATABASE_URL_TEST), clears
//                             its orders, audit log and rate limits, then seeds it
// Node runs this TypeScript file as is, so imports are relative with a `.ts`
// extension, and nothing here may import `server-only`.
import { existsSync } from 'node:fs';
import { Pool } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { applyMigrations } from '../apply-migrations.ts';
import * as schema from '../schema/index.ts';
import { getTestDatabaseUrl } from '../test-database-url.mts';
import { seedCatalog } from './seed.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const testMode = process.argv.includes('--test');

if (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') {
  console.error('Refusing to load sample data into production. It is for the dev and test databases only.');
  process.exit(1);
}
// `neon env pull` writes NEON_BRANCH next to DATABASE_URL (the branch it points at).
if (!testMode && ['production', 'main'].includes(process.env.NEON_BRANCH ?? '')) {
  console.error(
    `Refusing to load sample data: DATABASE_URL points at the Neon "${process.env.NEON_BRANCH}" branch. ` +
      'Sample data is for dev and test branches only (see README, "Setup").',
  );
  process.exit(1);
}

const url = testMode ? getTestDatabaseUrl(process.env) : process.env.DATABASE_URL;
if (!url) {
  console.error(
    `${testMode ? 'DATABASE_URL_TEST' : 'DATABASE_URL'} is not set. Add it to .env.local (see .env.example).`,
  );
  process.exit(1);
}

if (testMode) {
  await applyMigrations(url);
  console.log('Test database: migrations applied.');
}

const pool = new Pool({ connectionString: url });
const db = drizzle({ client: pool, schema });
try {
  if (testMode) {
    // Test branch only: every end-to-end run starts without earlier test orders,
    // so stock and rate limits start fresh too (the seed resets stock).
    await db.execute(sql`TRUNCATE ${schema.orderItems}, ${schema.orders}, ${schema.auditLog}, ${schema.rateLimits}`);
    console.log('Test database: orders, audit log and rate limits cleared.');
  }
  const counts = await seedCatalog(db);
  console.log(
    `${testMode ? 'Test' : 'Dev'} database: ${counts.categories} categories and ${counts.products} sample products loaded.`,
  );
} finally {
  await pool.end();
}
