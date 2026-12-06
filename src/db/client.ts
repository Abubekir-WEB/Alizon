import 'server-only';
import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import * as schema from './schema';

// The app's database client. Only code in src/server/ (and src/db/) uses it.
// `neon-serverless` (WebSocket Pool) supports interactive transactions, which
// payments, stock and delivery-slot reservations need. Node 22+ has a global
// WebSocket, so no extra package is needed.

function createDb() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env.local and fill it in.');
  }
  const pool = new Pool({ connectionString });
  // Neon closes idle connections (e.g. when the free plan scales to zero).
  // Without a listener, that error would crash the server process.
  pool.on('error', (error: Error) => console.error('Idle database connection closed:', error.message));
  return drizzle({ client: pool, schema });
}

export type Db = ReturnType<typeof createDb>;

let db: Db | undefined;

/** Returns the shared database client, created on first use. */
export function getDb(): Db {
  db ??= createDb();
  return db;
}

/** Closes the pool (tests and scripts). The next getDb() opens a new one. */
export async function closeDb(): Promise<void> {
  const current = db;
  db = undefined;
  await current?.$client.end();
}
