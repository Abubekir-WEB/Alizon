// Loads the sample catalog and delivery areas and times (src/db/seed/data.ts),
// and makes the coming days' delivery slots; on the dev database also three
// sample seasonal banners, as drafts. Run with Node directly:
//   npm run db:seed        -> the dev database (DATABASE_URL)
//   npm run db:test:setup  -> migrates the test database (DATABASE_URL_TEST), clears
//                             its orders, audit log, rate limits and delivery slots,
//                             then seeds it
// Node runs this TypeScript file as is, so imports are relative with a `.ts`
// extension, and nothing here may import `server-only`.
import { existsSync } from 'node:fs';
import { Pool } from '@neondatabase/serverless';
import { like, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/neon-serverless';
import { applyMigrations } from '../apply-migrations.ts';
import * as schema from '../schema/index.ts';
import { getTestDatabaseUrl } from '../test-database-url.mts';
import { seedBanners, seedCatalog, seedDelivery } from './seed.ts';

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
    // Test branch only: every end-to-end run starts without earlier test orders
    // and admins, so stock, rate limits and delivery places start fresh too (the
    // seed resets stock and makes the slots again).
    await db.execute(
      sql`TRUNCATE ${schema.notifications}, ${schema.orderTrackingLinks}, ${schema.orderComments}, ${schema.messageTemplates}, ${schema.shopSettings}, ${schema.paymentVerifications}, ${schema.paymentWebhookEvents}, ${schema.payments}, ${schema.paymentSettings}, ${schema.bankTransferPayments}, ${schema.stockAdjustments}, ${schema.orderItems}, ${schema.orders}, ${schema.auditLog}, ${schema.rateLimits}, ${schema.deliverySlotZones}, ${schema.deliverySlots}, ${schema.bannerTranslations}, ${schema.banners}, ${schema.adminSessions}, ${schema.adminUsers}`,
    );
    // Products the admin end-to-end test made (slugs starting "e2e-"); their
    // orders and stock changes went just above.
    await db.delete(schema.products).where(like(schema.products.slug, 'e2e-%'));
    // The settings table always has its one row (cash off).
    // The test branch only: a test bank account, so the order tests and the end-to-end
    // tests can place bank-transfer orders. Production keeps its empty default row.
    await db
      .insert(schema.paymentSettings)
      .values({ id: 1, bankName: 'Test Bank', bankAccountName: 'Alizon Test Shop', bankAccountNumber: '1000123456789' })
      .onConflictDoNothing();
    // A test shop phone and Telegram, so "Contact the store" shows in the tests.
    await db
      .insert(schema.shopSettings)
      .values({ id: 1, contactPhone: '+251911000111', contactTelegram: 'alizon_test' })
      .onConflictDoNothing();
    console.log('Test database: orders, payments, messages, banners, admins, audit log, rate limits and delivery slots cleared.');
  }
  const name = testMode ? 'Test' : 'Dev';
  const counts = await seedCatalog(db);
  console.log(`${name} database: ${counts.categories} categories and ${counts.products} sample products loaded.`);
  const delivery = await seedDelivery(db, { now: new Date() });
  console.log(
    `${name} database: ${delivery.zones} sample delivery areas and ${delivery.templates} weekly delivery times loaded, ${delivery.slots} new delivery slots made.`,
  );
  // Dev only: the end-to-end tests start without banners.
  if (!testMode) {
    const banners = await seedBanners(db, { now: new Date() });
    console.log(
      banners === null
        ? 'Dev database: no sample banners (no owner account yet: `npm run admin -- create-owner`, then seed again).'
        : `Dev database: ${banners} new sample banners added as drafts (staff set the dates; the owner approves).`,
    );
  }
} finally {
  await pool.end();
}
