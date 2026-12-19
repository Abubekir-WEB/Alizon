import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { adminSessions, adminUsers, orderItems, orders, products } from '@/db/schema';
import type { CartLine } from '@/lib/cart-cookie';
import { generateOrderNumber } from '@/lib/order-number';
import type { OrderStatus } from '@/lib/order-status';
import { createOrderFixtures, type Fixtures, randomPhone, removeOrderFixtures } from '@/test/order-fixtures';
import { createSession } from './admin/auth';
import { getAdminOrder } from './admin/orders';
import { describeReorder, getBuyAgain, reorder } from './buy-again';
import { historyCookieValue, historyPhone, withOrderGrant } from './order-access';

// Buy again, Order again and "Usually buys" against the Neon "test" branch only
// (see catalog.db.test.ts), on the fixture products. Skipped without it.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

// The catalog's cached card list, read without Next.js's cache.
vi.mock('./catalog-cache', async () => {
  const catalog = await import('./catalog');
  return { getCachedShopProducts: (locale: Locale) => catalog.listShopProducts({}, { locale }) };
});

type Product = keyof Omit<Fixtures, 'categoryId'>;
let ids: Fixtures;
const adminIds: number[] = [];

/** Puts an order straight into the database: `lines` of [product, packs, price paid]. */
async function insertOrder(
  phone: string,
  status: OrderStatus,
  lines: [Product, number, number][],
  createdAt = new Date(),
): Promise<string> {
  const db = getDb();
  const subtotal = lines.reduce((sum, [, quantity, price]) => sum + quantity * price, 0);
  const number = generateOrderNumber();
  const [order] = await db
    .insert(orders)
    .values({
      number,
      status,
      locale: 'en',
      customerName: 'Test Shopper',
      customerPhone: phone,
      deliveryAddress: 'Kebele 01',
      deliveryLandmark: 'Market',
      subtotalSantim: subtotal,
      deliveryFeeSantim: 0,
      totalSantim: subtotal,
      checkoutKey: randomUUID(),
      createdAt,
    })
    .returning({ id: orders.id });
  await db.insert(orderItems).values(
    lines.map(([product, quantity, price]) => ({
      orderId: order.id,
      productId: ids[product],
      productName: product,
      productNameEn: product,
      sizeValue: 1000,
      sizeUnit: 'g' as const,
      unitPriceSantim: price,
      quantity,
      lineTotalSantim: quantity * price,
    })),
  );
  return number;
}

const grant = (...numbers: string[]) => numbers.reduce<string>((value, number) => withOrderGrant(value, number), '');
const idsOf = (cards: { id: number }[]) => cards.map((card) => card.id);

describe.skipIf(!testDatabaseUrl)('returning customers (test database)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
  }, 180_000);

  afterAll(async () => {
    const db = getDb();
    await removeOrderFixtures(db);
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, adminIds));
    await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
    await closeDb();
    vi.unstubAllEnvs();
  });

  describe('the history cookie', () => {
    it('proves only the phone it was made for', () => {
      const phone = randomPhone();
      const value = historyCookieValue(phone);
      expect(historyPhone(value)).toBe(phone);
      const other = randomPhone();
      // Another phone with this token, an edited token, junk: no phone.
      expect(historyPhone(`${other}.${value.split('.')[1]}`)).toBeNull();
      expect(historyPhone(`${value}x`)).toBeNull();
      expect(historyPhone(`${value}.extra`)).toBeNull();
      expect(historyPhone('0911234567.abc')).toBeNull();
      expect(historyPhone(undefined)).toBeNull();
    });
  });

  describe('Buy again', () => {
    it('shows products of paid and later orders this browser may see, most recent first', async () => {
      const phone = randomPhone();
      const older = await insertOrder(phone, 'delivered', [['counted', 1, 12000]], new Date(Date.now() - 60_000));
      const newer = await insertOrder(phone, 'paid', [['uncounted', 2, 4500]]);
      const unpaid = await insertOrder(phone, 'pending_payment', [['lastOne', 1, 30000]]);
      const cancelled = await insertOrder(phone, 'cancelled', [['lastOne', 1, 30000]]);

      const cards = await getBuyAgain({}, { orderAccess: grant(older, newer, unpaid, cancelled), locale: 'en' });
      expect(idsOf(cards)).toEqual([ids.uncounted, ids.counted]);
      expect(cards[0]).toMatchObject({ name: 'Test onions', priceSantim: 4500 });
      // Only the granted orders: one of them alone gives one product.
      expect(idsOf(await getBuyAgain({}, { orderAccess: grant(older), locale: 'en' }))).toEqual([ids.counted]);
    });

    it('leaves out products no longer sold, and products to exclude', async () => {
      const phone = randomPhone();
      const number = await insertOrder(phone, 'delivered', [
        ['retired', 1, 5000],
        ['counted', 1, 12000],
        ['soldOut', 1, 10000],
      ]);
      const cards = await getBuyAgain({ exclude: [ids.counted] }, { orderAccess: grant(number), locale: 'en' });
      // Sold out stays (the card says so); the inactive product and the excluded one don't.
      expect(idsOf(cards)).toEqual([ids.soldOut]);
    });

    it('uses every order of a phone proved by the history cookie, and nothing for a forged one', async () => {
      const phone = randomPhone();
      await insertOrder(phone, 'out_for_delivery', [['counted', 1, 12000]]);
      expect(idsOf(await getBuyAgain({}, { history: historyCookieValue(phone), locale: 'en' }))).toEqual([ids.counted]);
      const forged = `${phone}.${historyCookieValue(randomPhone()).split('.')[1]}`;
      expect(await getBuyAgain({}, { history: forged, locale: 'en' })).toEqual([]);
      // An order-access cookie that was edited proves nothing either.
      expect(await getBuyAgain({}, { orderAccess: 'ABCD2345.notatoken', locale: 'en' })).toEqual([]);
      expect(await getBuyAgain({}, { locale: 'en' })).toEqual([]);
    });
  });

  describe('Order again', () => {
    it('adds what can be bought at today’s price and says what changed', async () => {
      const phone = randomPhone();
      const number = await insertOrder(phone, 'delivered', [
        ['counted', 4, 10000], // price now 12000, stock 5 (3 already in the cart)
        ['uncounted', 2, 4500],
        ['soldOut', 1, 10000],
        ['retired', 1, 5000],
      ]);
      const cart: CartLine[] = [{ productId: ids.counted, quantity: 3, replace: true }];
      const result = await reorder({ number }, { orderAccess: grant(number), cart, locale: 'en' });
      if (result.status !== 'done') throw new Error(result.status);

      expect(result.cart).toEqual([
        { productId: ids.counted, quantity: 5, replace: true },
        { productId: ids.uncounted, quantity: 2 },
      ]);
      expect(result.summary).toEqual({
        orderNumber: number,
        added: 2,
        limited: [ids.counted],
        unavailable: [ids.soldOut, ids.retired].sort((a, b) => a - b),
        changed: [{ productId: ids.counted, oldPriceSantim: 10000 }],
        cartFull: [],
      });

      const notice = await describeReorder(result.summary, 'en');
      expect(notice).toMatchObject({
        added: 2,
        limited: ['Test lentils'],
        changed: [{ name: 'Test lentils', oldPriceSantim: 10000, priceSantim: 12000 }],
      });
      expect(notice.unavailable.sort()).toEqual(['Test coffee', 'Test soap']);
    });

    it('leaves the cart alone for an order this browser may not see', async () => {
      const number = await insertOrder(randomPhone(), 'delivered', [['uncounted', 1, 4500]]);
      const cart: CartLine[] = [];
      expect(await reorder({ number }, { orderAccess: grant(), cart, locale: 'en' })).toEqual({ status: 'not_found' });
      // A phone proved for "Show my past orders" is not enough: order pages need their own grant.
      expect(await reorder({ number: 'not a number' }, { orderAccess: grant(number), cart, locale: 'en' })).toEqual({
        status: 'not_found',
      });
    });

    it('stops at the most lines a cart holds', async () => {
      const number = await insertOrder(randomPhone(), 'delivered', [['uncounted', 1, 4500]]);
      const full: CartLine[] = Array.from({ length: 50 }, (_, i) => ({ productId: 1_000_000 + i, quantity: 1 }));
      const result = await reorder({ number }, { orderAccess: grant(number), cart: full, locale: 'en' });
      expect(result).toMatchObject({ status: 'done', cart: full, summary: { added: 0, cartFull: [ids.uncounted] } });
    });
  });

  describe('Usually buys (admin)', () => {
    it('lists the phone’s most bought products of the last 6 months, paid and later only', async () => {
      const [admin] = await getDb()
        .insert(adminUsers)
        .values({
          email: `buy-again-${randomUUID()}@example.com`,
          name: 'Buy again staff',
          passwordHash: await hashPassword('not used in these tests'),
          role: 'staff',
        })
        .returning({ id: adminUsers.id });
      adminIds.push(admin.id);
      const session = await createSession(admin.id, new Date());

      const phone = randomPhone();
      await insertOrder(phone, 'delivered', [['uncounted', 2, 4500], ['counted', 1, 12000]]);
      await insertOrder(phone, 'paid', [['uncounted', 3, 4500]]);
      await insertOrder(phone, 'cancelled', [['counted', 9, 12000]]);
      await insertOrder(phone, 'delivered', [['lastOne', 9, 30000]], new Date(Date.now() - 200 * 24 * 60 * 60 * 1000));
      const current = await insertOrder(phone, 'pending_payment', [['counted', 1, 12000]]);

      const view = await getAdminOrder({ number: current }, { session });
      expect(view?.usuallyBuys).toEqual([
        { productId: ids.uncounted, name: 'uncounted', quantity: 5 },
        { productId: ids.counted, name: 'counted', quantity: 1 },
      ]);
    });
  });

  it('never changes the products', async () => {
    const [row] = await getDb().select().from(products).where(eq(products.id, ids.counted));
    expect(row.stockQuantity).toBe(5);
  });
});
