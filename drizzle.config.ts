import { existsSync } from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit does not read .env.local by itself; use Node's built-in loader (Node 22+).
if (existsSync('.env.local')) process.loadEnvFile('.env.local');

// Migrations use the direct (unpooled) Neon connection.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) {
  console.warn(
    'DATABASE_URL_UNPOOLED / DATABASE_URL not set: `db:generate` works, `db:migrate` will fail. See .env.example.',
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: url ?? '' },
  strict: true,
  verbose: true,
});
