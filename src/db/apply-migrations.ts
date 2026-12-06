// Applies the migrations in drizzle/ to the test database (the seed CLI with
// --test, and the database tests). Dev and production use `npm run db:migrate`
// (drizzle-kit with DATABASE_URL_UNPOOLED). Neon's guidance: run migrations over
// the direct connection, not the pooled one (PgBouncer in transaction mode).
// Node runs the seed CLI's TypeScript as is, so imports here are relative with
// an extension, and nothing here may import `server-only`.
import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { migrate } from 'drizzle-orm/neon-serverless/migrator';
import { directConnectionUrl } from './test-database-url.mts';

export async function applyMigrations(connectionString: string): Promise<void> {
  const pool = new Pool({ connectionString: directConnectionUrl(connectionString) });
  try {
    await migrate(drizzle({ client: pool }), { migrationsFolder: 'drizzle' });
  } finally {
    await pool.end();
  }
}
