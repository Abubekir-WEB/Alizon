import { randomUUID } from 'node:crypto';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { auditLog, orderItems, orders, products, rateLimits } from '@/db/schema';
import { type CartLine, parseCart } from '@/lib/cart-cookie';
import { generateOrderNumber } from '@/lib/order-number';
import {
  createOrderFixtures,
  FIXTURE_PRODUCTS,
  type FixtureName,
  type Fixtures,
  randomPhone,
  removeOrderFixtures,
} from '@/test/order-fixtures';
import { addToCart, getCart, removeFromCart, restoreCartLine, setCartQuantity } from './cart';
import { cartSnapshot, type PlaceOrderInput, type PlaceOrderResult, placeOrder } from './checkout';
import { withOrderGrant } from './order-access';
import { findOrder, getOrder } from './orders';
import { consumeRateLimits } from './rate-limit';

// Runs against the Neon "test" branch only (see catalog.db.test.ts), on
// products of its own (src/test/order-fixtures.ts). Skipped without it.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';
const FEE = 5000;

vi.mock('@/lib/order-number', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/order-number')>();
  return { ...actual, generateOrderNumber: vi.fn(actual.generateOrderNumber) };
});

// Counted, so a test can see how often placeOrder() counts the rate limits.
vi.mock('./rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./rate-limit')>();
  return { ...actual, consumeRateLimits: vi.fn(actual.consumeRateLimits) };
});

/** What the Neon driver throws when its WebSocket can't open: an error caused by the socket's error event. */
const socketFailure = () => Object.assign(new Error('Failed query: begin'), { cause: new Event('error') });

const cartOf = (...lines: [number, number][]): CartLine[] =>
  lines.map(([productId, quantity]) => ({ productId, quantity }));
const context = (cart: CartLine[], locale: Locale = 'en') => ({ cart, locale, clientKey: randomUUID() });

async function seenFor(cart: CartLine[], locale: Locale = 'en') {
  return cartSnapshot(await getCart({}, { cart, locale }));
}

function checkoutInput(seen: string, overrides: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    checkoutKey: randomUUID(),
    name: 'Abebe Kebede',
    phone: randomPhone(),
    address: 'Kebele 03, behind the stadium',
    landmark: 'Blue gate next to the pharmacy',
    notes: '',
    seen,
    ...overrides,
  };
}

function created(result: PlaceOrderResult): string {
  if (result.status !== 'created') throw new Error(`Expected an order, got ${JSON.stringify(result)}`);
  return result.orderNumber;
}

async function orderByNumber(number: string) {
  const [order] = await getDb().select().from(orders).where(eq(orders.number, number));
  return order;
}

async function orderExists(checkoutKey: unknown) {
  const rows = await getDb()
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.checkoutKey, String(checkoutKey)));
  return rows.length > 0;
}

describe.skipIf(!testDatabaseUrl)('cart, checkout and orders (test database)', { timeout: 60_000 }, () => {
  let ids: Fixtures;

  const stockOf = async (name: FixtureName) => {
    const [row] = await getDb()
      .select({ stockQuantity: products.stockQuantity })
      .from(products)
      .where(eq(products.id, ids[name]));
    return row.stockQuantity;
  };
  const update = (name: FixtureName, values: { priceSantim?: number; stockQuantity?: number | null }) =>
    getDb().update(products).set(values).where(eq(products.id, ids[name]));

  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    vi.stubEnv('DELIVERY_FLAT_FEE_SANTIM', String(FEE));
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1');
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
  }, 120_000);

  // Every test starts with the fixture prices and stock.
  beforeEach(async () => {
    for (const [name, fixture] of Object.entries(FIXTURE_PRODUCTS) as [FixtureName, { priceSantim: number; stockQuantity: number | null }][]) {
      await update(name, { priceSantim: fixture.priceSantim, stockQuantity: fixture.stockQuantity });
    }
  });

  afterAll(async () => {
    await removeOrderFixtures(getDb());
    await getDb().delete(rateLimits);
    await closeDb();
    vi.unstubAllEnvs();
  });

  describe('pricing the cart', () => {
    it('prices every line from the database, in the shopper’s language', async () => {
      const cart = await getCart({}, { cart: cartOf([ids.counted, 2], [ids.uncounted, 3]), locale: 'am' });
      expect(cart.lines.map((l) => [l.name, l.quantity, l.unitPriceSantim, l.lineTotalSantim, l.issue])).toEqual([
        ['የሙከራ ምስር', 2, 12000, 24000, null],
        ['የሙከራ ሽንኩርት', 3, 4500, 13500, null],
      ]);
      expect(cart).toMatchObject({
        itemCount: 5,
        subtotalSantim: 37500,
        deliveryFeeSantim: FEE,
        totalSantim: 42500,
        canCheckout: true,
      });
    });

    it('uses the English name when a translation is missing', async () => {
      const cart = await getCart({}, { cart: cartOf([ids.counted, 1]), locale: 'om' });
      expect(cart.lines[0].name).toBe('Test lentils');
    });

    it('keeps lines that can’t be bought as asked, without charging for them', async () => {
      const cart = await getCart(
        {},
        { cart: cartOf([ids.retired, 1], [ids.soldOut, 2], [ids.counted, 8], [999_999_999, 1]), locale: 'en' },
      );
      expect(cart.lines.map((l) => [l.productId, l.requestedQuantity, l.quantity, l.issue])).toEqual([
        [ids.retired, 1, 0, 'unavailable'],
        [ids.soldOut, 2, 0, 'out_of_stock'],
        [ids.counted, 8, 5, 'limited'],
      ]);
      expect(cart).toMatchObject({ itemCount: 5, subtotalSantim: 60000, totalSantim: 60000 + FEE });
    });

    it('charges no delivery fee when nothing can be bought', async () => {
      const cart = await getCart({}, { cart: cartOf([ids.soldOut, 1]), locale: 'en' });
      expect(cart).toMatchObject({ subtotalSantim: 0, deliveryFeeSantim: 0, totalSantim: 0, canCheckout: false });
    });

    it('drops impossible quantities and unknown products from a hand-edited cookie', async () => {
      const lines = parseCart(`v1.${ids.uncounted}x5000.${ids.counted}x-3.${ids.uncounted}x2.abc.${ids.counted}x1`);
      expect(lines).toEqual(cartOf([ids.uncounted, 2], [ids.counted, 1]));
      const cart = await getCart({}, { cart: lines, locale: 'en' });
      expect(cart.totalSantim).toBe(2 * 4500 + 12000 + FEE);
    });
  });

  describe('changing the cart', () => {
    it('adds one pack by default and merges with what is already in the cart', async () => {
      const first = await addToCart({ productId: String(ids.uncounted) }, { cart: [], locale: 'en' });
      expect(first).toMatchObject({ status: 'added', quantity: 1, itemCount: 1 });
      const second = await addToCart({ productId: ids.uncounted, quantity: '3' }, { cart: first.cart, locale: 'en' });
      expect(second).toMatchObject({ status: 'added', quantity: 4, cart: cartOf([ids.uncounted, 4]) });
    });

    it('never puts more in the cart than is in stock', async () => {
      const result = await addToCart({ productId: ids.counted, quantity: 4 }, { cart: cartOf([ids.counted, 3]), locale: 'en' });
      expect(result).toMatchObject({
        status: 'limited',
        quantity: 5,
        limit: { quantity: 5, reason: 'stock' },
        cart: cartOf([ids.counted, 5]),
      });
    });

    it('never puts more than 99 of one product in the cart', async () => {
      const result = await addToCart({ productId: ids.uncounted, quantity: 5 }, { cart: cartOf([ids.uncounted, 97]), locale: 'en' });
      expect(result).toMatchObject({ status: 'limited', quantity: 99, limit: { quantity: 99, reason: 'max_per_product' } });
    });

    it('refuses products that are out of stock or no longer sold', async () => {
      const empty = { cart: [], locale: 'en' as const };
      expect(await addToCart({ productId: ids.soldOut }, empty)).toMatchObject({ status: 'out_of_stock', cart: [] });
      expect(await addToCart({ productId: ids.retired }, empty)).toMatchObject({ status: 'unavailable', cart: [] });
      expect(await addToCart({ productId: 999_999_999 }, empty)).toMatchObject({ status: 'unavailable', cart: [] });
    });

    it('refuses a 51st product', async () => {
      const full = Array.from({ length: 50 }, (_, i) => ({ productId: 1_000_000 + i, quantity: 1 }));
      expect(await addToCart({ productId: ids.uncounted }, { cart: full, locale: 'en' })).toMatchObject({
        status: 'cart_full',
        itemCount: 50,
      });
    });

    it('rejects anything that is not a product and a quantity of 1 to 99', async () => {
      for (const input of [
        { productId: 'abc' },
        { productId: -1 },
        { productId: ids.uncounted, quantity: 0 },
        { productId: ids.uncounted, quantity: 100 },
        { productId: ids.uncounted, quantity: 1.5 },
      ]) {
        expect(await addToCart(input, { cart: [], locale: 'en' })).toMatchObject({ status: 'invalid', cart: [] });
      }
    });

    it('sets, lowers to the stock, and removes quantities', async () => {
      const cart = cartOf([ids.uncounted, 2], [ids.counted, 1]);
      const ctx = { cart, locale: 'en' as const };
      expect(await setCartQuantity({ productId: ids.counted, quantity: '4' }, ctx)).toMatchObject({
        status: 'updated',
        cart: cartOf([ids.uncounted, 2], [ids.counted, 4]),
      });
      expect(await setCartQuantity({ productId: ids.counted, quantity: 9 }, ctx)).toMatchObject({ status: 'limited', quantity: 5 });
      expect(await setCartQuantity({ productId: ids.uncounted, quantity: 0 }, ctx)).toMatchObject({
        status: 'removed',
        cart: cartOf([ids.counted, 1]),
      });
      expect(await removeFromCart({ productId: ids.retired }, { cart: cartOf([ids.retired, 1]), locale: 'en' })).toMatchObject({
        status: 'removed',
        cart: [],
      });
    });

    it('puts a removed line back where it was ("Undo")', async () => {
      const ctx = { cart: cartOf([ids.uncounted, 2], [ids.lastOne, 1]), locale: 'en' as const };
      expect(await restoreCartLine({ productId: ids.counted, quantity: 3, index: 1 }, ctx)).toMatchObject({
        status: 'added',
        quantity: 3,
        itemCount: 6,
        cart: cartOf([ids.uncounted, 2], [ids.counted, 3], [ids.lastOne, 1]),
      });
      // At the start, and past the end (lines were removed since): at the end.
      expect((await restoreCartLine({ productId: ids.counted, quantity: 1, index: 0 }, ctx)).cart).toEqual(
        cartOf([ids.counted, 1], [ids.uncounted, 2], [ids.lastOne, 1]),
      );
      expect((await restoreCartLine({ productId: ids.counted, quantity: 1, index: 49 }, ctx)).cart).toEqual(
        cartOf([ids.uncounted, 2], [ids.lastOne, 1], [ids.counted, 1]),
      );
      // Already back in the cart (another tab): one line, with the quantity asked for.
      expect(
        await restoreCartLine({ productId: ids.uncounted, quantity: 4, index: 1 }, ctx),
      ).toMatchObject({ status: 'added', cart: cartOf([ids.lastOne, 1], [ids.uncounted, 4]) });
    });

    it('checks a line put back like any other change', async () => {
      const ctx = { cart: cartOf([ids.uncounted, 2]), locale: 'en' as const };
      // Stock went down since the line was removed.
      expect(await restoreCartLine({ productId: ids.counted, quantity: 8, index: 0 }, ctx)).toMatchObject({
        status: 'limited',
        quantity: 5,
        cart: cartOf([ids.counted, 5], [ids.uncounted, 2]),
      });
      for (const productId of [ids.soldOut, ids.retired, 999_999_999]) {
        expect(await restoreCartLine({ productId, quantity: 1, index: 0 }, ctx)).toMatchObject({ cart: ctx.cart });
      }
      for (const input of [
        { productId: ids.counted, quantity: 0, index: 0 },
        { productId: ids.counted, quantity: 100, index: 0 },
        { productId: ids.counted, quantity: 1, index: -1 },
        { productId: ids.counted, quantity: 1, index: 50 },
        { productId: 'abc', quantity: 1, index: 0 },
      ]) {
        expect(await restoreCartLine(input, ctx)).toMatchObject({ status: 'invalid', cart: ctx.cart });
      }
    });

    it('names the removed product for "Undo" only when it can be put back', async () => {
      const cart = cartOf([ids.uncounted, 2]);
      const removedName = async (removedProductId: unknown, locale: Locale = 'en') =>
        (await getCart({ removedProductId }, { cart, locale })).removed;
      expect(await removedName(ids.counted, 'am')).toEqual({ productId: ids.counted, name: 'የሙከራ ምስር' });
      // The removed product isn't priced as a line.
      expect((await getCart({ removedProductId: ids.counted }, { cart, locale: 'en' })).lines).toHaveLength(1);
      expect(await removedName(ids.uncounted)).toBeNull(); // in the cart again
      expect(await removedName(ids.soldOut)).toBeNull();
      expect(await removedName(ids.retired)).toBeNull();
      expect(await removedName(999_999_999)).toBeNull();
      expect(await removedName('not a product')).toBeNull();
      expect(await removedName(undefined)).toBeNull();
    });
  });

  describe('placing an order', () => {
    it('saves a pending_payment order priced from the database, takes the stock and writes the audit log', async () => {
      const cart = cartOf([ids.counted, 2], [ids.uncounted, 3]);
      const phone = randomPhone();
      const input = checkoutInput(await seenFor(cart, 'am'), {
        name: '  Almaz\u0007   Tesfaye\u202E ',
        phone: `0${phone.slice(4, 7)} ${phone.slice(7, 10)} ${phone.slice(10)}`,
        address: 'Kebele 03\r\n\r\n\r\nbehind the stadium',
        notes: '  Call me first  ',
      });
      const number = created(await placeOrder(input, context(cart, 'am')));
      expect(number).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);

      const order = await orderByNumber(number);
      expect(order).toMatchObject({
        status: 'pending_payment',
        locale: 'am',
        customerName: 'Almaz Tesfaye',
        customerPhone: phone,
        deliveryAddress: 'Kebele 03\n\nbehind the stadium',
        deliveryLandmark: 'Blue gate next to the pharmacy',
        notes: 'Call me first',
        subtotalSantim: 37500,
        deliveryFeeSantim: FEE,
        totalSantim: 42500,
        checkoutKey: input.checkoutKey,
      });
      const items = await getDb()
        .select()
        .from(orderItems)
        .where(eq(orderItems.orderId, order.id))
        .orderBy(asc(orderItems.productId));
      expect(items.map((i) => [i.productId, i.productName, i.productNameEn, i.unitPriceSantim, i.quantity, i.lineTotalSantim])).toEqual([
        [ids.counted, 'የሙከራ ምስር', 'Test lentils', 12000, 2, 24000],
        [ids.uncounted, 'የሙከራ ሽንኩርት', 'Test onions', 4500, 3, 13500],
      ]);

      expect(await stockOf('counted')).toBe(3);
      expect(await stockOf('uncounted')).toBeNull();

      const audit = await getDb()
        .select()
        .from(auditLog)
        .where(inArray(auditLog.entityId, [number, String(ids.counted)]))
        .orderBy(asc(auditLog.id));
      expect(audit.map((a) => [a.action, a.entityType, a.entityId, a.actorType, a.actorId])).toEqual([
        ['order.created', 'order', number, 'customer', null],
        ['stock.decremented', 'product', String(ids.counted), 'customer', null],
      ]);
      expect(audit[0].after).toMatchObject({ status: 'pending_payment', totalSantim: 42500 });
      expect(audit[1]).toMatchObject({ before: { stockQuantity: 5 }, after: { stockQuantity: 3 } });
      // No personal data in the audit log.
      expect(JSON.stringify(audit)).not.toMatch(/Almaz|Kebele|pharmacy|251/);
    });

    it('ignores prices and totals sent along with the order', async () => {
      const cart = cartOf([ids.uncounted, 2]);
      const input = { ...checkoutInput(await seenFor(cart)), priceSantim: 1, totalSantim: 1, unitPriceSantim: 1 };
      const order = await orderByNumber(created(await placeOrder(input, context(cart))));
      expect(order).toMatchObject({ subtotalSantim: 9000, totalSantim: 9000 + FEE });
    });

    it('never places an order at a price from a tampered page', async () => {
      const cart = cartOf([ids.uncounted, 2]);
      const input = checkoutInput(JSON.stringify({ lines: [[ids.uncounted, 2, 1]], fee: 0, total: 2 }));
      expect(await placeOrder(input, context(cart))).toMatchObject({
        status: 'changed',
        changes: [
          { type: 'price', name: 'Test onions', beforeSantim: 1, afterSantim: 4500 },
          { type: 'fee', beforeSantim: 0, afterSantim: FEE },
        ],
        cart: { totalSantim: 9000 + FEE },
      });
      expect(await orderExists(input.checkoutKey)).toBe(false);
    });

    it('treats a missing or broken "seen" snapshot as a change to confirm', async () => {
      const cart = cartOf([ids.uncounted, 1]);
      for (const seen of ['', '{"lines":"x"}', 'not json']) {
        expect(await placeOrder(checkoutInput(seen), context(cart))).toMatchObject({
          status: 'changed',
          changes: [{ type: 'unknown' }],
        });
      }
    });

    it('tells the shopper when a price changed after they saw it, then places the order at the new price', async () => {
      const cart = cartOf([ids.counted, 2]);
      const input = checkoutInput(await seenFor(cart));
      await update('counted', { priceSantim: 13000 });

      const result = await placeOrder(input, context(cart));
      expect(result).toMatchObject({
        status: 'changed',
        changes: [{ type: 'price', name: 'Test lentils', beforeSantim: 12000, afterSantim: 13000 }],
      });
      expect(await stockOf('counted')).toBe(5);
      expect(await orderExists(input.checkoutKey)).toBe(false);

      if (result.status !== 'changed') throw new Error('expected changes');
      const number = created(await placeOrder({ ...input, seen: cartSnapshot(result.cart) }, context(cart)));
      expect(await orderByNumber(number)).toMatchObject({ subtotalSantim: 26000, totalSantim: 26000 + FEE });
    });

    it('tells the shopper when stock ran low or out after they saw it', async () => {
      const cart = cartOf([ids.counted, 4], [ids.lastOne, 1]);
      const seen = await seenFor(cart);
      await update('counted', { stockQuantity: 2 });
      await update('lastOne', { stockQuantity: 0 });
      expect(await placeOrder(checkoutInput(seen), context(cart))).toMatchObject({
        status: 'changed',
        changes: [
          { type: 'quantity', name: 'Test lentils', before: 4, after: 2 },
          { type: 'unavailable', name: 'Test butter' },
        ],
      });
    });

    it('sells the last pack only once when two shoppers order it at the same moment', async () => {
      const cart = cartOf([ids.lastOne, 1]);
      const seen = await seenFor(cart);
      const results = await Promise.all([
        placeOrder(checkoutInput(seen), context(cart)),
        placeOrder(checkoutInput(seen), context(cart)),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(['changed', 'created']);
      expect(await stockOf('lastOne')).toBe(0);
    });

    it('rolls everything back when saving the order fails', async () => {
      const cart = cartOf([ids.counted, 2]);
      const input = checkoutInput(await seenFor(cart));
      const auditBefore = await getDb().$count(auditLog, eq(auditLog.entityId, String(ids.counted)));
      vi.mocked(generateOrderNumber).mockReturnValueOnce('not-a-number'); // breaks a CHECK constraint
      await expect(placeOrder(input, context(cart))).rejects.toThrow();
      expect(await stockOf('counted')).toBe(5);
      expect(await orderExists(input.checkoutKey)).toBe(false);
      expect(await getDb().$count(auditLog, eq(auditLog.entityId, String(ids.counted)))).toBe(auditBefore);
    });

    it('picks another number when a new one is already taken', async () => {
      const cart = cartOf([ids.uncounted, 1]);
      const first = created(await placeOrder(checkoutInput(await seenFor(cart)), context(cart)));
      vi.mocked(generateOrderNumber).mockReturnValueOnce(first);
      const second = created(await placeOrder(checkoutInput(await seenFor(cart)), context(cart)));
      expect(second).not.toBe(first);
    });

    it('returns the same order when the same checkout page is sent twice', async () => {
      const cart = cartOf([ids.counted, 1]);
      const input = checkoutInput(await seenFor(cart));
      const first = await placeOrder(input, context(cart));
      // The second time the cart cookie is already empty.
      expect(await placeOrder(input, context([]))).toEqual(first);

      const both = checkoutInput(await seenFor(cart));
      const [a, b] = await Promise.all([placeOrder(both, context(cart)), placeOrder(both, context(cart))]);
      expect(b).toEqual(a);
      expect(a.status).toBe('created');
      expect(await stockOf('counted')).toBe(3); // two orders, one pack each
    });

    describe('when the connection to the database fails', () => {
      // placeOrder() logs the first failure; keep the test output clean.
      beforeEach(() => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
      });
      afterEach(() => {
        vi.restoreAllMocks();
      });

      it('tries once more and places the order once, counting the rate limits once', async () => {
        const db = getDb();
        const cart = cartOf([ids.counted, 1]);
        const input = checkoutInput(await seenFor(cart));
        const countedBefore = vi.mocked(consumeRateLimits).mock.calls.length;
        const transaction = vi.spyOn(db, 'transaction').mockRejectedValueOnce(socketFailure());

        const number = created(await placeOrder(input, context(cart)));
        expect(transaction).toHaveBeenCalledTimes(2);
        expect(vi.mocked(consumeRateLimits).mock.calls.length - countedBefore).toBe(1);
        expect(await getDb().$count(orders, eq(orders.checkoutKey, String(input.checkoutKey)))).toBe(1);
        expect((await orderByNumber(number)).checkoutKey).toBe(input.checkoutKey);
        expect(await stockOf('counted')).toBe(4);
      });

      it('answers with the saved order when the answer was lost after saving it', async () => {
        const db = getDb();
        const realTransaction = db.transaction.bind(db);
        const cart = cartOf([ids.counted, 1]);
        const input = checkoutInput(await seenFor(cart));
        const transaction = vi.spyOn(db, 'transaction').mockImplementationOnce((async (
          work: Parameters<typeof db.transaction>[0],
          config?: Parameters<typeof db.transaction>[1],
        ) => {
          await realTransaction(work, config);
          throw socketFailure();
        }) as typeof db.transaction);

        const number = created(await placeOrder(input, context(cart)));
        // The second run found the order by its checkout key: no second transaction.
        expect(transaction).toHaveBeenCalledTimes(1);
        expect(await getDb().$count(orders, eq(orders.checkoutKey, String(input.checkoutKey)))).toBe(1);
        expect((await orderByNumber(number)).checkoutKey).toBe(input.checkoutKey);
        expect(await stockOf('counted')).toBe(4); // taken once
      });

      it('gives up after a second failure, without saving anything', async () => {
        const db = getDb();
        const cart = cartOf([ids.counted, 1]);
        const input = checkoutInput(await seenFor(cart));
        const transaction = vi.spyOn(db, 'transaction').mockRejectedValue(socketFailure());

        await expect(placeOrder(input, context(cart))).rejects.toThrow('Failed query');
        expect(transaction).toHaveBeenCalledTimes(2);
        expect(await orderExists(input.checkoutKey)).toBe(false);
        expect(await stockOf('counted')).toBe(5);
      });

      it('does not run again after an error that is not about the connection', async () => {
        const db = getDb();
        const cart = cartOf([ids.counted, 1]);
        const input = checkoutInput(await seenFor(cart));
        const transaction = vi.spyOn(db, 'transaction').mockRejectedValueOnce(new Error('a bug'));

        await expect(placeOrder(input, context(cart))).rejects.toThrow('a bug');
        expect(transaction).toHaveBeenCalledTimes(1);
      });
    });

    it('answers a broken form field by field', async () => {
      const result = await placeOrder(
        {
          checkoutKey: randomUUID(),
          name: ' ',
          phone: '0471111234',
          address: 'ab',
          landmark: 'x'.repeat(121),
          notes: 'n'.repeat(301),
          seen: '',
        },
        context(cartOf([ids.uncounted, 1])),
      );
      expect(result).toEqual({
        status: 'invalid',
        fieldErrors: { name: 'required', phone: 'phone_invalid', address: 'too_short', landmark: 'too_long', notes: 'too_long' },
      });
    });

    it('rejects a form without its hidden checkout key', async () => {
      const input = checkoutInput('', { checkoutKey: undefined });
      expect(await placeOrder(input, context(cartOf([ids.uncounted, 1])))).toEqual({ status: 'invalid', fieldErrors: {} });
    });

    it('places nothing for an empty cart', async () => {
      expect(await placeOrder(checkoutInput(''), context([]))).toEqual({ status: 'empty' });
    });

    it('allows 5 orders per phone number an hour', async () => {
      const phone = randomPhone();
      const cart = cartOf([ids.uncounted, 1]);
      for (let i = 0; i < 5; i++) created(await placeOrder(checkoutInput(await seenFor(cart), { phone }), context(cart)));
      const sixth = await placeOrder(checkoutInput(await seenFor(cart), { phone }), context(cart));
      expect(sixth).toMatchObject({ status: 'rate_limited' });
      if (sixth.status === 'rate_limited') expect(sixth.retryAfterSeconds).toBeLessThanOrEqual(3600);
    });
  });

  describe('rate limits', () => {
    it('count attempts per window, per identifier, and say when to try again', async () => {
      const rule = { bucket: `test-${randomUUID()}`, limit: 2, windowSeconds: 60 };
      const now = new Date('2026-12-06T10:00:30Z');
      const attempt = (identifier: string, at = now) => consumeRateLimits([{ rule, identifier }], at);
      expect(await attempt('a')).toEqual({ allowed: true });
      expect(await attempt('a')).toEqual({ allowed: true });
      expect(await attempt('a')).toEqual({ allowed: false, retryAfterSeconds: 30 });
      expect(await attempt('b')).toEqual({ allowed: true });
      expect(await attempt('a', new Date('2026-12-06T10:01:00Z'))).toEqual({ allowed: true });

      // Only keyed hashes are stored, never the identifier itself.
      const rows = await getDb().select().from(rateLimits).where(eq(rateLimits.bucket, rule.bucket));
      expect(rows).toHaveLength(3);
      for (const row of rows) expect(row.keyHash).toMatch(/^[\w-]{43}$/);
    });
  });

  describe('finding an order', () => {
    async function placeFor(phone: string) {
      const cart = cartOf([ids.uncounted, 2]);
      return created(await placeOrder(checkoutInput(await seenFor(cart), { phone }), context(cart)));
    }

    it('finds an order by its number and phone, however they are typed', async () => {
      const phone = randomPhone();
      const number = await placeFor(phone);
      const lookup = (input: { number: string; phone: string }) => findOrder(input, { clientKey: randomUUID() });
      expect(await lookup({ number: `${number.slice(0, 4).toLowerCase()}-${number.slice(4)}`, phone: `0${phone.slice(4)}` })).toEqual({
        status: 'found',
        orderNumber: number,
      });
      expect(await lookup({ number, phone: randomPhone() })).toEqual({ status: 'not_found' });
      expect(await lookup({ number: 'ZZZZZZZZ', phone })).toEqual({ status: 'not_found' });
      expect(await lookup({ number: '', phone: 'abc' })).toEqual({
        status: 'invalid',
        fieldErrors: { number: 'required', phone: 'phone_invalid' },
      });
      expect(await lookup({ number: 'ABC', phone: '' })).toEqual({
        status: 'invalid',
        fieldErrors: { number: 'number_invalid', phone: 'required' },
      });
    });

    it('allows 5 lookups an hour per order number, so phone numbers can’t be tried one by one', async () => {
      const phone = randomPhone();
      const number = await placeFor(phone);
      for (let i = 0; i < 5; i++) {
        expect(await findOrder({ number, phone: randomPhone() }, { clientKey: randomUUID() })).toEqual({ status: 'not_found' });
      }
      expect(await findOrder({ number, phone }, { clientKey: randomUUID() })).toMatchObject({ status: 'rate_limited' });
    });

    it('shows an order only to a browser that placed or found it', async () => {
      const number = await placeFor(randomPhone());
      const view = await getOrder({ number: `${number.slice(0, 4)}-${number.slice(4)}` }, { orderAccess: withOrderGrant(undefined, number) });
      expect(view).toMatchObject({
        number,
        status: 'pending_payment',
        customerName: 'Abebe Kebede',
        phoneMasked: expect.stringMatching(/^09•• ••• \d{3}$/),
        items: [{ name: 'Test onions', quantity: 2, unitPriceSantim: 4500, lineTotalSantim: 9000 }],
        subtotalSantim: 9000,
        deliveryFeeSantim: FEE,
        totalSantim: 9000 + FEE,
      });

      expect(await getOrder({ number }, { orderAccess: undefined })).toBeNull();
      expect(await getOrder({ number }, { orderAccess: `${number}.forged-token-forged-tok` })).toBeNull();
      expect(await getOrder({ number }, { orderAccess: withOrderGrant(undefined, 'ZZZZZZZZ') })).toBeNull();
      // Access to several orders, most recent first.
      const both = withOrderGrant(withOrderGrant(undefined, 'ZZZZZZZZ'), number);
      expect(await getOrder({ number }, { orderAccess: both })).not.toBeNull();
    });
  });
});

// The same check the database makes (orders_customer_phone_format) also
// holds for every phone the fixtures make up.
describe('fixture phone numbers', () => {
  it('are valid Ethiopian mobile numbers', () => {
    for (let i = 0; i < 100; i++) expect(randomPhone()).toMatch(/^\+2519\d{8}$/);
  });
});

