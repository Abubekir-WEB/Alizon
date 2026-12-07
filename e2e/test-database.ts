import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { Pool } from '@neondatabase/serverless';
import { getTestDatabaseUrl } from '../src/db/test-database-url.mts';

// Direct access to the Neon "test" branch, the database the end-to-end server
// uses (e2e/serve-test-build.mts), for test setup only: product IDs for cart
// cookies, and a price change in the middle of a checkout. Never the dev database.

let pool: Pool | undefined;

function testPool(): Pool {
  if (!pool) {
    const fileEnv = existsSync('.env.local')
      ? (parseEnv(readFileSync('.env.local', 'utf8')) as Record<string, string>)
      : {};
    const url = getTestDatabaseUrl({ ...fileEnv, ...process.env });
    if (!url) throw new Error('DATABASE_URL_TEST (the Neon "test" branch) is not set. See .env.example.');
    pool = new Pool({ connectionString: url });
    // An idle connection that drops (Neon closes it, the computer sleeps) leaves
    // the pool, and the next query opens a new one. Without a listener, Node
    // treats that event as an uncaught error and fails whichever test is running.
    pool.on('error', () => {});
  }
  return pool;
}

/** Database IDs of sample products, by slug. */
export async function productIds(slugs: string[]): Promise<Record<string, number>> {
  const { rows } = await testPool().query<{ id: number; slug: string }>(
    'SELECT id, slug FROM products WHERE slug = ANY($1)',
    [slugs],
  );
  const ids = Object.fromEntries(rows.map((row) => [row.slug, row.id]));
  for (const slug of slugs) if (!ids[slug]) throw new Error(`No product "${slug}" in the test database.`);
  return ids;
}

/** Sets a product's price, as an admin would (tests restore it afterwards). */
export async function setPrice(slug: string, priceSantim: number): Promise<void> {
  await testPool().query('UPDATE products SET price_santim = $1 WHERE slug = $2', [priceSantim, slug]);
}

export async function closeTestDatabase(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
