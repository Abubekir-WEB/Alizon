// Runs a scheduled job by hand, against the database in DATABASE_URL (.env.local):
//   npm run jobs -- generate-slots   makes the coming 14 days' delivery slots
//   npm run jobs -- expire-orders    expires unpaid orders past their payment time
//   npm run jobs -- rebuild-search-text  remakes products' and areas' search text (after a search change)
// The same work as the job routes (src/app/api/jobs/), without HTTP. Node runs
// this TypeScript file as is, so imports are relative with a `.ts` extension,
// and nothing here may import `server-only`.
import { existsSync } from 'node:fs';
import { Pool } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { SLOT_DAYS_AHEAD } from '../lib/delivery-rules.ts';
import { generateSlots } from './delivery-slots.ts';
import { expireOrders } from './order-release.ts';
import { rebuildSearchText } from './search-text.ts';
import * as schema from './schema/index.ts';

if (existsSync('.env.local')) process.loadEnvFile('.env.local');

const JOBS = ['generate-slots', 'expire-orders', 'rebuild-search-text'];
const job = process.argv[2] ?? '';
if (!JOBS.includes(job)) {
  console.error(`Usage: npm run jobs -- <${JOBS.join(' | ')}>`);
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is not set. Add it to .env.local (see .env.example).');
  process.exit(1);
}

const BATCH_SIZE = 100;
const pool = new Pool({ connectionString: url });
const db = drizzle({ client: pool, schema });
try {
  const now = new Date();
  if (job === 'generate-slots') {
    const { created } = await generateSlots(db, { now, days: SLOT_DAYS_AHEAD });
    console.log(`${created} new delivery slots made.`);
  } else if (job === 'rebuild-search-text') {
    const changed = await rebuildSearchText(db);
    console.log(`Search text remade for ${changed.products} products and ${changed.zones} delivery areas.`);
  } else {
    let expired = 0;
    for (;;) {
      const numbers = await expireOrders(db, { now, limit: BATCH_SIZE });
      expired += numbers.length;
      if (numbers.length < BATCH_SIZE) break;
    }
    console.log(`${expired} unpaid orders expired.`);
  }
} finally {
  await pool.end();
}
