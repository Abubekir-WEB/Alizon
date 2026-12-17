import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from '@neondatabase/serverless';
import { hashPassword } from '../src/db/admin-accounts';
import { getTestDatabaseUrl } from '../src/db/test-database-url.mts';
import { addDays, localDate, localTimeToUtc } from '../src/lib/addis-time';

// Direct access to the Neon "test" branch, the database the end-to-end server
// uses (e2e/serve-test-build.mts), for test setup only: product and area IDs
// for cookies, a price change in the middle of a checkout, and delivery times
// made for a test. Never the dev database.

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

/** Database IDs of the sample delivery areas, by slug. */
export async function zoneIds(slugs: string[]): Promise<Record<string, number>> {
  const { rows } = await testPool().query<{ id: number; slug: string }>(
    'SELECT id, slug FROM delivery_zones WHERE slug = ANY($1)',
    [slugs],
  );
  const ids = Object.fromEntries(rows.map((row) => [row.slug, row.id]));
  for (const slug of slugs) if (!ids[slug]) throw new Error(`No delivery area "${slug}" in the test database.`);
  return ids;
}

/**
 * Room for every test order: the delivery times made from the weekly
 * templates take up to 1,000 orders instead of 10, so the orders of tests
 * running at the same time never fill the time another test is about to
 * choose. Tests of full times add their own (addDeliveryTime).
 */
export async function makeRoomInDeliveryTimes(): Promise<void> {
  await testPool().query(
    'UPDATE delivery_slots SET capacity = 1000 WHERE template_id IS NOT NULL AND capacity < 1000',
  );
}

/**
 * Adds a delivery time by hand, as an admin would: tomorrow in Addis Ababa,
 * from `startMinute` to `endMinute` after midnight, for the given areas.
 * Returns its ID; endDeliveryTime() takes it off the list again.
 */
export async function addDeliveryTime(time: {
  startMinute: number;
  endMinute: number;
  capacity: number;
  zoneIds: number[];
}): Promise<number> {
  const tomorrow = addDays(localDate(new Date()), 1);
  // One statement: the time and its areas are saved together or not at all.
  const { rows } = await testPool().query<{ id: number }>(
    `WITH slot AS (
       INSERT INTO delivery_slots (starts_at, ends_at, capacity, cutoff_minutes)
       VALUES ($1, $2, $3, 120) RETURNING id
     ), areas AS (
       INSERT INTO delivery_slot_zones (slot_id, zone_id)
       SELECT slot.id, zone_id FROM slot, unnest($4::int[]) AS zone_id
     )
     SELECT id FROM slot`,
    [
      localTimeToUtc(tomorrow, time.startMinute),
      localTimeToUtc(tomorrow, time.endMinute),
      time.capacity,
      time.zoneIds,
    ],
  );
  return rows[0].id;
}

/** Takes a delivery time made by a test off the list (its orders keep it). */
export async function endDeliveryTime(id: number): Promise<void> {
  await testPool().query('UPDATE delivery_slots SET is_active = false WHERE id = $1', [id]);
}

/**
 * Adds a delivery area with no delivery times, as an admin would before
 * making its times: no fee or minimum worth noticing elsewhere (its fee is
 * higher than the sample areas', so the cart's "from" fee stays), last in the
 * list, and not found by "Find" (no search text). The name avoids "Jimma",
 * which other tests running at the same time look for. Returns its slug;
 * removeDeliveryZone() deletes it again.
 */
export async function addDeliveryZoneWithoutTimes(name: string): Promise<string> {
  const slug = `test-no-times-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
  // One statement: the area and its names are saved together or not at all.
  await testPool().query(
    `WITH zone AS (
       INSERT INTO delivery_zones (slug, fee_santim, minimum_order_santim, sort_order)
       VALUES ($1, 9000, 0, 999) RETURNING id
     )
     INSERT INTO delivery_zone_translations (zone_id, locale, name)
     SELECT zone.id, locale, $2 FROM zone, unnest(ARRAY['en', 'am', 'om']::locale[]) AS locale`,
    [slug, name],
  );
  return slug;
}

/** Sets an area's free-delivery amount (null: none), as an admin would. */
export async function setFreeDelivery(slug: string, santim: number | null): Promise<void> {
  await testPool().query('UPDATE delivery_zones SET free_delivery_over_santim = $1 WHERE slug = $2', [santim, slug]);
}

/** Deletes an area made by addDeliveryZoneWithoutTimes() (it has no orders). */
export async function removeDeliveryZone(slug: string): Promise<void> {
  await testPool().query('DELETE FROM delivery_zones WHERE slug = $1', [slug]);
}

/** Sets a product's price, as an admin would (tests restore it afterwards). */
export async function setPrice(slug: string, priceSantim: number): Promise<void> {
  await testPool().query('UPDATE products SET price_santim = $1 WHERE slug = $2', [priceSantim, slug]);
}

export type TestAdmin = { email: string; password: string; name: string };

/**
 * An admin account with a random password, as the owner would add one
 * (`npm run db:test:setup` removes every admin before the next run).
 */
export async function createAdmin(role: 'owner' | 'staff'): Promise<TestAdmin> {
  const admin = {
    email: `e2e-${role}-${randomUUID()}@example.com`,
    password: randomBytes(18).toString('base64url'),
    name: role === 'owner' ? 'Test Owner' : 'Test Staff',
  };
  await testPool().query('INSERT INTO admin_users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)', [
    admin.email,
    admin.name,
    await hashPassword(admin.password),
    role,
  ]);
  return admin;
}

/** A product's stock count, for checking what orders and cancellations did. */
export async function stockOf(slug: string): Promise<number | null> {
  const { rows } = await testPool().query<{ stock: number | null }>(
    'SELECT stock_quantity AS stock FROM products WHERE slug = $1',
    [slug],
  );
  return rows[0]?.stock ?? null;
}

/**
 * Turns cash on delivery on or off (and sets its largest order), as the owner
 * would on the payment settings page. The bank account stays the test one.
 */
export async function setCashOnDelivery(enabled: boolean, maxSantim = 5_000_000): Promise<void> {
  await testPool().query('UPDATE payment_settings SET cod_enabled = $1, cod_max_santim = $2 WHERE id = 1', [
    enabled,
    maxSantim,
  ]);
}

export async function closeTestDatabase(): Promise<void> {
  await pool?.end();
  pool = undefined;
}

/** Sets an order's status straight in the database (a test's shortcut past payment and packing). */
export async function setOrderStatus(number: string, status: 'paid' | 'delivered'): Promise<void> {
  await testPool().query('UPDATE orders SET status = $1 WHERE number = $2', [status, number]);
}
