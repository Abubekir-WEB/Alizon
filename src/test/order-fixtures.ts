import { randomInt } from 'node:crypto';
import { and, eq, inArray, like } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  auditLog,
  categories,
  categoryTranslations,
  orderItems,
  orders,
  products,
  productTranslations,
} from '@/db/schema';

// Products of their own for the order tests (src/server/*.db.test.ts), in a
// category of their own, so the tests can change stock and prices without
// touching the sample catalog. Slugs start with "m2-test-".

export const FIXTURE_PREFIX = 'm2-test-';

export const FIXTURE_PRODUCTS = {
  counted: { priceSantim: 12000, stockQuantity: 5, en: 'Test lentils', am: 'የሙከራ ምስር' },
  uncounted: { priceSantim: 4500, stockQuantity: null, en: 'Test onions', am: 'የሙከራ ሽንኩርት' },
  lastOne: { priceSantim: 30000, stockQuantity: 1, en: 'Test butter', am: 'የሙከራ ቅቤ' },
  soldOut: { priceSantim: 10000, stockQuantity: 0, en: 'Test coffee', am: 'የሙከራ ቡና' },
  retired: { priceSantim: 5000, stockQuantity: null, en: 'Test soap', am: 'የሙከራ ሳሙና', inactive: true },
} as const;

export type FixtureName = keyof typeof FIXTURE_PRODUCTS;
export type Fixtures = Record<FixtureName, number> & { categoryId: number };

/** Deletes fixture products, their orders and audit entries (also left over from an interrupted run). */
export async function removeOrderFixtures(db: Db): Promise<void> {
  const productRows = await db
    .select({ id: products.id })
    .from(products)
    .where(like(products.slug, `${FIXTURE_PREFIX}%`));
  const productIds = productRows.map((row) => row.id);
  if (productIds.length > 0) {
    const itemRows = await db
      .selectDistinct({ orderId: orderItems.orderId })
      .from(orderItems)
      .where(inArray(orderItems.productId, productIds));
    const orderIds = itemRows.map((row) => row.orderId);
    if (orderIds.length > 0) {
      const orderRows = await db.select({ number: orders.number }).from(orders).where(inArray(orders.id, orderIds));
      const numbers = orderRows.map((row) => row.number);
      await db.delete(auditLog).where(and(eq(auditLog.entityType, 'order'), inArray(auditLog.entityId, numbers)));
      await db.delete(orders).where(inArray(orders.id, orderIds)); // items cascade
    }
    await db
      .delete(auditLog)
      .where(and(eq(auditLog.entityType, 'product'), inArray(auditLog.entityId, productIds.map(String))));
    await db.delete(products).where(inArray(products.id, productIds)); // translations cascade
  }
  await db.delete(categories).where(like(categories.slug, `${FIXTURE_PREFIX}%`));
}

/** Creates the fixture category and products; returns their ids. */
export async function createOrderFixtures(db: Db): Promise<Fixtures> {
  await removeOrderFixtures(db);
  const [category] = await db
    .insert(categories)
    .values({ slug: `${FIXTURE_PREFIX}category`, sortOrder: 9999 })
    .returning({ id: categories.id });
  await db.insert(categoryTranslations).values([
    { categoryId: category.id, locale: 'en', name: 'Test category' },
    { categoryId: category.id, locale: 'am', name: 'የሙከራ ምድብ' },
  ]);

  const ids = { categoryId: category.id } as Fixtures;
  for (const [name, fixture] of Object.entries(FIXTURE_PRODUCTS) as [FixtureName, (typeof FIXTURE_PRODUCTS)[FixtureName]][]) {
    const [product] = await db
      .insert(products)
      .values({
        slug: `${FIXTURE_PREFIX}${name.toLowerCase()}`,
        categoryId: category.id,
        sizeValue: 1000,
        sizeUnit: 'g',
        priceSantim: fixture.priceSantim,
        stockQuantity: fixture.stockQuantity,
        isActive: !('inactive' in fixture),
      })
      .returning({ id: products.id });
    await db.insert(productTranslations).values([
      { productId: product.id, locale: 'en', name: fixture.en },
      { productId: product.id, locale: 'am', name: fixture.am },
    ]);
    ids[name] = product.id;
  }
  return ids;
}

/** A random Ethiopian mobile number, so tests don't share the per-phone rate limit. */
export function randomPhone(): string {
  return `+2519${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
}
