import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { generateSlots } from '@/db/delivery-slots';
import { expireOrders, releaseOrders } from '@/db/order-release';
import {
  auditLog,
  deliverySlots,
  deliverySlotTemplates,
  deliveryZones,
  deliverySlotTemplateZones,
  deliverySlotZones,
  orderItems,
  orders,
  products,
  rateLimits,
} from '@/db/schema';
import { addDays, isoWeekday, localDate, localTimeToUtc } from '@/lib/addis-time';
import { type CartLine, parseCart } from '@/lib/cart-cookie';
import { generateOrderNumber } from '@/lib/order-number';
import {
  createDeliveryFixtures,
  createOrderFixtures,
  createSlot,
  FIXTURE_PRODUCTS,
  FIXTURE_ZONES,
  type FixtureName,
  type Fixtures,
  later,
  randomPhone,
  removeDeliveryFixtures,
  removeOrderFixtures,
  type ZoneName,
} from '@/test/order-fixtures';
import type { Tx } from './audit';
import {
  addToCart,
  getCart,
  moveToCart,
  removeFromCart,
  removeSaved,
  restoreCartLine,
  saveForLater,
  setCartQuantity,
  setSubstitution,
} from './cart';
import { cartSnapshot, type PlaceOrderInput, type PlaceOrderResult, placeOrder } from './checkout';
import { chooseDeliveryZone, getDeliveryOptions, lastDeliveryBy, listDeliveryZones, nextDelivery } from './delivery';
import { withOrderGrant } from './order-access';
import { findOrder, getOrder } from './orders';
import { consumeRateLimits } from './rate-limit';

// Runs against the Neon "test" branch only (see catalog.db.test.ts), on
// products of its own (src/test/order-fixtures.ts). Skipped without it.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';
/** The fee of fixture area A, where the order tests deliver unless they say otherwise. */
const FEE = FIXTURE_ZONES.a.feeSantim;

// Set in beforeAll: the fixture products and delivery areas, and a slot with
// room for every order the tests place.
let ids: Fixtures;
let zones: Record<ZoneName, number>;
let openSlot: number;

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

async function seenFor(cart: CartLine[], locale: Locale = 'en', zoneId: number = zones.a) {
  return cartSnapshot(await getCart({}, { cart, locale, zoneId }));
}

function checkoutInput(seen: string, overrides: Partial<PlaceOrderInput> = {}): PlaceOrderInput {
  return {
    checkoutKey: randomUUID(),
    name: 'Abebe Kebede',
    phone: randomPhone(),
    address: 'Kebele 03, behind the stadium',
    landmark: 'Blue gate next to the pharmacy',
    notes: '',
    zoneId: zones.a,
    slotId: openSlot,
    paymentMethod: 'bank_transfer',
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

/**
 * Waits until another connection waits for a lock that the transaction `tx`
 * holds (placeOrder() in its own transaction, behind the slot `tx` locked).
 * Fails at once if placeOrder() ends without waiting. pg_locks, because inside
 * a transaction pg_stat_activity keeps showing what it showed at its first read.
 */
async function waitForSlotLockWait(tx: Tx, pending: Promise<PlaceOrderResult>) {
  let ended: string | undefined;
  pending.then(
    (result) => (ended = JSON.stringify(result)),
    (error: unknown) => (ended = String(error)),
  );
  const started = Date.now();
  while (Date.now() - started < 60_000) {
    if (ended) throw new Error(`placeOrder() ended without waiting for the slot lock: ${ended}`);
    const result = await tx.execute<{ waiting: number }>(sql`
      SELECT count(*)::int AS waiting FROM pg_locks
      WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))`);
    if (Number(result.rows[0]?.waiting) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`placeOrder() never waited for the slot lock (${Date.now() - started} ms).`);
}

async function orderExists(checkoutKey: unknown) {
  const rows = await getDb()
    .select({ id: orders.id })
    .from(orders)
    .where(eq(orders.checkoutKey, String(checkoutKey)));
  return rows.length > 0;
}

describe.skipIf(!testDatabaseUrl)('cart, checkout and orders (test database)', { timeout: 60_000 }, () => {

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
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1');
    vi.stubEnv('ORDER_PAYMENT_WINDOW_MINUTES', '');
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
    zones = await createDeliveryFixtures(getDb());
    openSlot = await createSlot(getDb(), { startsAt: later({ days: 2 }), capacity: 1000, zoneIds: [zones.a, zones.b] });
  }, 120_000);

  // Every test starts with the fixture prices and stock.
  beforeEach(async () => {
    for (const [name, fixture] of Object.entries(FIXTURE_PRODUCTS) as [FixtureName, { priceSantim: number; stockQuantity: number | null }][]) {
      await update(name, { priceSantim: fixture.priceSantim, stockQuantity: fixture.stockQuantity });
    }
  });

  afterAll(async () => {
    await removeOrderFixtures(getDb());
    await removeDeliveryFixtures(getDb());
    await getDb().delete(rateLimits);
    await closeDb();
    vi.unstubAllEnvs();
  });

  describe('pricing the cart', () => {
    it('prices every line from the database, in the shopper’s language', async () => {
      const cart = await getCart({}, { cart: cartOf([ids.counted, 2], [ids.uncounted, 3]), locale: 'am', zoneId: zones.a });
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
        {
          cart: cartOf([ids.retired, 1], [ids.soldOut, 2], [ids.counted, 8], [999_999_999, 1]),
          locale: 'en',
          zoneId: zones.a,
        },
      );
      expect(cart.lines.map((l) => [l.productId, l.requestedQuantity, l.quantity, l.issue])).toEqual([
        [ids.retired, 1, 0, 'unavailable'],
        [ids.soldOut, 2, 0, 'out_of_stock'],
        [ids.counted, 8, 5, 'limited'],
      ]);
      expect(cart).toMatchObject({ itemCount: 5, subtotalSantim: 60000, totalSantim: 60000 + FEE });
    });

    it('charges no delivery fee when nothing can be bought', async () => {
      const cart = await getCart({}, { cart: cartOf([ids.soldOut, 1]), locale: 'en', zoneId: zones.a });
      expect(cart).toMatchObject({ subtotalSantim: 0, deliveryFeeSantim: 0, totalSantim: 0, canCheckout: false });
    });

    it('drops impossible quantities and unknown products from a hand-edited cookie', async () => {
      const lines = parseCart(`v1.${ids.uncounted}x5000.${ids.counted}x-3.${ids.uncounted}x2.abc.${ids.counted}x1`);
      expect(lines).toEqual(cartOf([ids.uncounted, 2], [ids.counted, 1]));
      const cart = await getCart({}, { cart: lines, locale: 'en', zoneId: zones.a });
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

    it('keeps each line\'s "if it runs out" choice, only for lines in the cart', async () => {
      const cart = cartOf([ids.uncounted, 2], [ids.counted, 1]);
      const on = await setSubstitution({ productId: String(ids.counted), replace: '1' }, { cart, locale: 'en' });
      expect(on).toEqual({ status: 'updated', cart: [cart[0], { productId: ids.counted, quantity: 1, replace: true }] });
      // A quantity change keeps it; the cart page shows it.
      const more = await setCartQuantity({ productId: ids.counted, quantity: 2 }, { cart: on.cart, locale: 'en' });
      expect(more.cart[1]).toEqual({ productId: ids.counted, quantity: 2, replace: true });
      const priced = await getCart({}, { cart: more.cart, locale: 'en' });
      expect(priced.lines.map((line) => line.replace)).toEqual([false, true]);
      const off = await setSubstitution({ productId: ids.counted, replace: '0' }, { cart: more.cart, locale: 'en' });
      expect(off.cart[1]).toEqual({ productId: ids.counted, quantity: 2 });
      for (const input of [{ productId: ids.soldOut, replace: '1' }, { productId: ids.counted, replace: 'yes' }]) {
        expect(await setSubstitution(input, { cart, locale: 'en' })).toEqual({ status: 'invalid', cart });
      }
    });

    it('saves a line for later and moves it back, checked like any add', async () => {
      const context = { cart: cartOf([ids.uncounted, 2], [ids.counted, 3]), saved: [], locale: 'en' as const };
      const saved = await saveForLater({ productId: ids.counted }, context);
      expect(saved).toEqual({
        status: 'saved',
        cart: cartOf([ids.uncounted, 2]),
        saved: [{ productId: ids.counted, quantity: 3 }],
      });
      // Shown with today's price; nothing reserved.
      const view = await getCart({}, { ...context, cart: saved.cart, saved: saved.saved });
      expect(view.lines).toHaveLength(1);
      expect(view.saved).toEqual([expect.objectContaining({ productId: ids.counted, quantity: 3, issue: null })]);

      // Back in the cart, added to what is there and lowered to the stock (5).
      const moved = await moveToCart(
        { productId: ids.counted },
        { ...context, cart: cartOf([ids.uncounted, 2], [ids.counted, 4]), saved: saved.saved },
      );
      expect(moved).toEqual({ status: 'moved', cart: cartOf([ids.uncounted, 2], [ids.counted, 5]), saved: [] });

      // Sold out or no longer sold: it stays saved and says why.
      const stuck = { ...context, cart: [], saved: cartOf([ids.soldOut, 1], [ids.retired, 1]) };
      expect(await moveToCart({ productId: ids.soldOut }, stuck)).toMatchObject({ status: 'out_of_stock', saved: stuck.saved });
      expect(await moveToCart({ productId: ids.retired }, stuck)).toMatchObject({ status: 'unavailable', saved: stuck.saved });
      expect((await getCart({}, stuck)).saved.map((line) => line.issue)).toEqual(['out_of_stock', 'unavailable']);
      expect(await removeSaved({ productId: ids.soldOut }, stuck)).toMatchObject({ status: 'removed', saved: cartOf([ids.retired, 1]) });

      // Not in the cart, or 20 saved already: nothing changes.
      expect(await saveForLater({ productId: ids.soldOut }, context)).toMatchObject({ status: 'invalid' });
      const full = Array.from({ length: 20 }, (_, i) => ({ productId: 1_000_000 + i, quantity: 1 }));
      expect(await saveForLater({ productId: ids.counted }, { ...context, saved: full })).toMatchObject({
        status: 'saved_full',
        cart: context.cart,
      });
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
      // No personal data in the audit log (the entries' own ids are numbers too, so only what they say).
      const said = JSON.stringify(audit.map((entry) => [entry.before, entry.after]));
      expect(said).not.toMatch(/Almaz|Kebele|pharmacy|Call me/);
      expect(said).not.toContain(phone.slice(4));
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
          zoneId: zones.a,
          slotId: openSlot,
          paymentMethod: 'bank_transfer',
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

  describe('delivery areas', () => {
    it('lists the areas served, in the shopper’s language, with their fees and minimums', async () => {
      const ours = (zone: { id: number }) => Object.values(zones).includes(zone.id);
      expect((await listDeliveryZones({}, { locale: 'am' })).filter(ours)).toEqual([
        {
          id: zones.a,
          slug: 'm2-test-zone-a',
          name: 'የሙከራ አካባቢ አንድ',
          // Not translated yet: in English.
          neighborhoods: 'Test Kebele One, Shared Kebele',
          feeSantim: 5000,
          minimumOrderSantim: 0,
          freeDeliveryOverSantim: null,
        },
        {
          id: zones.b,
          slug: 'm2-test-zone-b',
          name: 'የሙከራ አካባቢ ሁለት',
          neighborhoods: 'Test Kebele Two, Shared Kebele',
          feeSantim: 8000,
          minimumOrderSantim: 50000,
          freeDeliveryOverSantim: null,
        },
      ]);
      const om = (await listDeliveryZones({}, { locale: 'om' })).find((zone) => zone.id === zones.a);
      expect(om?.name).toBe('Test area A');
    });

    it('finds an area by the name of a neighborhood in it, however it is typed', async () => {
      const find = (neighborhood: unknown) => chooseDeliveryZone({ neighborhood }, { locale: 'en' });
      expect(await find('test kebele one')).toMatchObject({ status: 'chosen', zone: { id: zones.a } });
      expect(await find('  TEST-Kebele  Twoo ')).toMatchObject({ status: 'chosen', zone: { id: zones.b } });
      expect(await find('የሙከራ አካባቢ ሑለት')).toMatchObject({ status: 'chosen', zone: { id: zones.b } });
      const several = await find('Shared Kebele');
      expect(several).toMatchObject({ status: 'several' });
      if (several.status === 'several') expect(several.zones.map((zone) => zone.id)).toEqual([zones.a, zones.b]);
      expect(await find('Test Kebele Three')).toEqual({ status: 'not_found' }); // area C is no longer served
      expect(await find('Nowhere kebele')).toEqual({ status: 'not_found' });
      expect(await find(' ')).toEqual({ status: 'invalid' });
      expect(await find(undefined)).toEqual({ status: 'invalid' });
    });

    it('chooses an area from the list only while it is served', async () => {
      expect(await chooseDeliveryZone({ zoneId: String(zones.b) }, { locale: 'am' })).toMatchObject({
        status: 'chosen',
        zone: { id: zones.b, name: 'የሙከራ አካባቢ ሁለት', feeSantim: 8000 },
      });
      expect(await chooseDeliveryZone({ zoneId: zones.closed }, { locale: 'en' })).toEqual({ status: 'unavailable' });
      expect(await chooseDeliveryZone({ zoneId: 999_999_999 }, { locale: 'en' })).toEqual({ status: 'unavailable' });
    });

    it('prices the cart for the chosen area: its fee, and what is missing for its minimum order', async () => {
      const cart = cartOf([ids.counted, 2]); // ETB 240
      expect(await getCart({}, { cart, locale: 'en', zoneId: zones.b })).toMatchObject({
        subtotalSantim: 24000,
        deliveryFeeSantim: 8000,
        totalSantim: 32000,
        shortfallSantim: 26000,
        zone: { id: zones.b, minimumOrderSantim: 50000 },
      });
      // No area chosen yet, or one no longer served: no fee yet, and the lowest fee of any area.
      const fees = (await listDeliveryZones({}, { locale: 'en' })).map((zone) => zone.feeSantim);
      for (const zoneId of [undefined, zones.closed, 'abc']) {
        expect(await getCart({}, { cart, locale: 'en', zoneId })).toMatchObject({
          deliveryFeeSantim: 0,
          totalSantim: 24000,
          shortfallSantim: 0,
          zone: null,
          lowestFeeSantim: Math.min(...fees),
        });
      }
    });
  });

  describe('delivery times', () => {
    it('offers the open slots of the area with a free place, in the days shown, earliest first', async () => {
      const db = getDb();
      const soon = await createSlot(db, { startsAt: later({ days: 1 }), capacity: 3, zoneIds: [zones.a] });
      // Starts in an hour, so its 2-hour cutoff has passed.
      const closed = await createSlot(db, { startsAt: later({ minutes: 60 }), zoneIds: [zones.a] });
      const stopped = await createSlot(db, { startsAt: later({ days: 1, minutes: 30 }), isActive: false, zoneIds: [zones.a] });
      const onlyB = await createSlot(db, { startsAt: later({ days: 1, minutes: 60 }), zoneIds: [zones.b] });
      const nextWeek = await createSlot(db, { startsAt: later({ days: 8 }), zoneIds: [zones.a] });

      const options = await getDeliveryOptions({ zoneId: zones.a }, { locale: 'am' });
      expect(options?.zone).toMatchObject({ id: zones.a, name: 'የሙከራ አካባቢ አንድ', feeSantim: 5000 });
      const offered = options?.slots.map((slot) => slot.id) ?? [];
      expect(offered).toEqual(expect.arrayContaining([soon, openSlot]));
      expect(offered.indexOf(soon)).toBeLessThan(offered.indexOf(openSlot));
      for (const id of [closed, stopped, onlyB, nextWeek]) expect(offered).not.toContain(id);
      const first = options?.slots.find((slot) => slot.id === soon);
      expect(first).toMatchObject({ placesLeft: 3, date: localDate(new Date(first?.startsAt ?? 0)) });
      // Orders close at its 2-hour cutoff.
      expect(Date.parse(first!.closesAt)).toBe(Date.parse(first!.startsAt) - 2 * 60 * 60 * 1000);

      // The delivery promise is the earliest of these, with the date it was worked out.
      const now = new Date();
      const promise = await nextDelivery({ zoneId: zones.a }, { locale: 'am', now });
      const sameMoment = await getDeliveryOptions({ zoneId: zones.a }, { locale: 'am', now });
      expect(promise).toEqual({ zoneName: 'የሙከራ አካባቢ አንድ', slot: sameMoment!.slots[0], today: localDate(now) });
      expect(await nextDelivery({ zoneId: zones.closed }, { locale: 'en' })).toBeNull();

      // A holiday banner's line: the last time on or before the day, none before the first.
      const slots = sameMoment!.slots;
      const last = slots.at(-1)!;
      expect(await lastDeliveryBy({ zoneId: zones.a, date: last.date }, { locale: 'am', now })).toMatchObject({ slot: { id: last.id }, today: localDate(now) });
      const earliest = slots[0];
      const before = slots.filter((slot) => slot.date <= earliest.date).at(-1)!;
      expect((await lastDeliveryBy({ zoneId: zones.a, date: earliest.date }, { locale: 'am', now }))?.slot?.id).toBe(before.id);
      expect((await lastDeliveryBy({ zoneId: zones.a, date: '2020-01-01' }, { locale: 'am', now }))?.slot).toBeNull();
      expect(await lastDeliveryBy({ zoneId: zones.closed, date: last.date }, { locale: 'en' })).toBeNull();

      const forB = (await getDeliveryOptions({ zoneId: zones.b }, { locale: 'en' }))?.slots.map((slot) => slot.id);
      expect(forB).toEqual(expect.arrayContaining([onlyB, openSlot]));
      expect(forB).not.toContain(soon);
      expect(await getDeliveryOptions({ zoneId: zones.closed }, { locale: 'en' })).toBeNull();
      expect(await getDeliveryOptions({ zoneId: 'abc' }, { locale: 'en' })).toBeNull();
    });
  });

  describe('placing an order for delivery', () => {
    it('saves the area, its fee and the slot’s times with the order', async () => {
      const db = getDb();
      const cart = cartOf([ids.uncounted, 2]);
      const slot = await createSlot(db, { startsAt: later({ days: 2, minutes: 180 }), zoneIds: [zones.a] });
      const number = created(await placeOrder(checkoutInput(await seenFor(cart, 'am'), { slotId: slot }), context(cart, 'am')));
      const [slotRow] = await db.select().from(deliverySlots).where(eq(deliverySlots.id, slot));
      expect(await orderByNumber(number)).toMatchObject({
        deliveryZoneId: zones.a,
        deliverySlotId: slot,
        deliveryZoneName: 'የሙከራ አካባቢ አንድ',
        deliveryZoneNameEn: 'Test area A',
        deliveryStartsAt: slotRow.startsAt,
        deliveryEndsAt: slotRow.endsAt,
        deliveryFeeSantim: FEE,
        totalSantim: 9000 + FEE,
        // A bank transfer holds its place for the bank window of the payment settings.
        expiresAt: expect.any(Date),
      });
      const [audit] = await db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.entityId, number), eq(auditLog.action, 'order.created')));
      expect(audit.after).toMatchObject({ deliveryZoneId: zones.a, deliverySlotId: slot, deliveryFeeSantim: FEE });
      const view = await getOrder({ number }, { orderAccess: withOrderGrant(undefined, number) });
      expect(view?.delivery).toMatchObject({ zoneName: 'የሙከራ አካባቢ አንድ', startsAt: slotRow.startsAt.toISOString() });
    });

    it('charges the chosen area’s fee from the database, whatever fee the page sent', async () => {
      const cart = cartOf([ids.counted, 5]); // ETB 600: above area B's minimum
      // A page priced for area A (lower fee), sent for area B.
      const result = await placeOrder(checkoutInput(await seenFor(cart, 'en', zones.a), { zoneId: zones.b }), context(cart));
      expect(result).toMatchObject({ status: 'changed', changes: [{ type: 'fee', beforeSantim: 5000, afterSantim: 8000 }] });
      const number = created(
        await placeOrder(checkoutInput(await seenFor(cart, 'en', zones.b), { zoneId: zones.b }), context(cart)),
      );
      expect(await orderByNumber(number)).toMatchObject({
        deliveryZoneId: zones.b,
        subtotalSantim: 60000,
        deliveryFeeSantim: 8000,
        totalSantim: 68000,
      });
    });

    it('delivers free from the area’s free-delivery amount, and saves each line’s replace choice', async () => {
      const db = getDb();
      await db.update(deliveryZones).set({ freeDeliveryOverSantim: 60000 }).where(eq(deliveryZones.id, zones.b));
      try {
        // ETB 480: ETB 120 short of free delivery, so the fee is charged.
        const short = await getCart({}, { cart: cartOf([ids.counted, 4]), locale: 'en', zoneId: zones.b });
        expect(short).toMatchObject({ deliveryFeeSantim: 8000, totalSantim: 56000, freeDeliveryShortfallSantim: 12000 });

        // ETB 600: exactly the amount.
        const cart: CartLine[] = [{ productId: ids.counted, quantity: 5, replace: true }];
        const seen = await seenFor(cart, 'en', zones.b);
        const number = created(await placeOrder(checkoutInput(seen, { zoneId: zones.b }), context(cart)));
        const order = await orderByNumber(number);
        expect(order).toMatchObject({ subtotalSantim: 60000, deliveryFeeSantim: 0, totalSantim: 60000 });
        const items = await db
          .select({ replaceIfOut: orderItems.replaceIfOut })
          .from(orderItems)
          .where(eq(orderItems.orderId, order.id));
        expect(items).toEqual([{ replaceIfOut: true }]);

        // A page priced before the area got free delivery shows the change first.
        await db.update(deliveryZones).set({ freeDeliveryOverSantim: null }).where(eq(deliveryZones.id, zones.b));
        await update('counted', { stockQuantity: 5 });
        expect(await placeOrder(checkoutInput(seen, { zoneId: zones.b }), context(cart))).toMatchObject({
          status: 'changed',
          changes: [{ type: 'fee', beforeSantim: 0, afterSantim: 8000 }],
        });
      } finally {
        await db.update(deliveryZones).set({ freeDeliveryOverSantim: null }).where(eq(deliveryZones.id, zones.b));
      }
    });

    it('keeps the area’s minimum order, without counting the fee toward it', async () => {
      const cart = cartOf([ids.counted, 4]); // ETB 480, plus an ETB 80 fee: still ETB 20 short of ETB 500
      const input = checkoutInput(await seenFor(cart, 'en', zones.b), { zoneId: zones.b });
      expect(await placeOrder(input, context(cart))).toEqual({
        status: 'below_minimum',
        minimumOrderSantim: 50000,
        shortfallSantim: 2000,
      });
      expect(await orderExists(input.checkoutKey)).toBe(false);
      expect(await stockOf('counted')).toBe(5);
    });

    it('refuses a slot that is closed, stopped, gone or not for the area, and an area no longer served', async () => {
      const db = getDb();
      const cart = cartOf([ids.uncounted, 1]);
      const seen = await seenFor(cart);
      const closed = await createSlot(db, { startsAt: later({ minutes: 90 }), zoneIds: [zones.a] });
      const stopped = await createSlot(db, { startsAt: later({ days: 2 }), isActive: false, zoneIds: [zones.a] });
      const onlyB = await createSlot(db, { startsAt: later({ days: 2 }), zoneIds: [zones.b] });
      for (const slotId of [closed, stopped, onlyB, 999_999_999]) {
        const input = checkoutInput(seen, { slotId });
        expect(await placeOrder(input, context(cart))).toEqual({ status: 'slot_unavailable', reason: 'closed' });
        expect(await orderExists(input.checkoutKey)).toBe(false);
      }
      for (const zoneId of [zones.closed, 999_999_999]) {
        expect(await placeOrder(checkoutInput(seen, { zoneId }), context(cart))).toEqual({ status: 'zone_unavailable' });
      }
    });

    it('asks for the area and the time when the form has neither', async () => {
      const cart = cartOf([ids.uncounted, 1]);
      const input = checkoutInput(await seenFor(cart), { zoneId: '', slotId: undefined });
      expect(await placeOrder(input, context(cart))).toEqual({
        status: 'invalid',
        fieldErrors: {},
        deliveryErrors: { zone: 'required', slot: 'required' },
      });
    });

    it('gives the last place in a slot to one of two shoppers ordering at the same moment', async () => {
      const slot = await createSlot(getDb(), { startsAt: later({ days: 3 }), capacity: 1, zoneIds: [zones.a] });
      const cart = cartOf([ids.uncounted, 1]);
      const seen = await seenFor(cart);
      const results = await Promise.all([
        placeOrder(checkoutInput(seen, { slotId: slot }), context(cart)),
        placeOrder(checkoutInput(seen, { slotId: slot }), context(cart)),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(['created', 'slot_unavailable']);
      expect(results).toContainEqual({ status: 'slot_unavailable', reason: 'full' });
      expect(await getDb().$count(orders, eq(orders.deliverySlotId, slot))).toBe(1);
      // A full slot is no longer offered.
      const offered = (await getDeliveryOptions({ zoneId: zones.a }, { locale: 'en' }))?.slots.map((option) => option.id);
      expect(offered).not.toContain(slot);
    });

    it('counts the places only once it holds the slot, so an order saved meanwhile is never missed', async () => {
      // One transaction holds the slot, like an order being saved; placeOrder()
      // has to wait for it. The holder saves an order for the last place and
      // ends; placeOrder() must then find the slot full.
      const db = getDb();
      const startsAt = later({ days: 3, minutes: 30 });
      const slot = await createSlot(db, { startsAt, capacity: 1, zoneIds: [zones.a] });
      const cart = cartOf([ids.uncounted, 1]);
      const input = checkoutInput(await seenFor(cart), { slotId: slot });
      let pending: Promise<PlaceOrderResult> = Promise.resolve({ status: 'empty' });
      try {
        await db.transaction(async (tx) => {
          await tx.select({ id: deliverySlots.id }).from(deliverySlots).where(eq(deliverySlots.id, slot)).for('update');
          pending = placeOrder(input, context(cart));
          await waitForSlotLockWait(tx, pending);
          await tx.insert(orders).values({
            number: generateOrderNumber(),
            locale: 'en',
            customerName: 'Other Shopper',
            customerPhone: randomPhone(),
            deliveryAddress: 'Kebele 01, near the market',
            deliveryLandmark: 'Green door',
            subtotalSantim: 4500,
            deliveryFeeSantim: FEE,
            totalSantim: 4500 + FEE,
            checkoutKey: randomUUID(),
            deliveryZoneId: zones.a,
            deliverySlotId: slot,
            deliveryZoneName: 'Test area A',
            deliveryZoneNameEn: 'Test area A',
            deliveryStartsAt: startsAt,
            deliveryEndsAt: later({ minutes: 120 }, startsAt),
          });
        });
      } finally {
        // placeOrder() ends before the next test (or the cleanup) starts, even when this one fails.
        await pending.catch(() => undefined);
      }
      expect(await pending).toEqual({ status: 'slot_unavailable', reason: 'full' });
      expect(await orderExists(input.checkoutKey)).toBe(false);
    }, 120_000); // new connections to Neon can take many seconds from here

    it('answers the same checkout page sent twice at once with its order, even when that order took the last place', async () => {
      // A double tap without JavaScript: the first request holds the slot (this
      // transaction) and saves the order for its last place; the second one,
      // waiting behind it, must answer with that order, not "full".
      const db = getDb();
      const startsAt = later({ days: 3, minutes: 45 });
      const slot = await createSlot(db, { startsAt, capacity: 1, zoneIds: [zones.a] });
      const cart = cartOf([ids.uncounted, 1]);
      const checkoutKey = randomUUID();
      const phone = randomPhone();
      const input = checkoutInput(await seenFor(cart), { slotId: slot, checkoutKey, phone });
      const number = generateOrderNumber();
      let pending: Promise<PlaceOrderResult> = Promise.resolve({ status: 'empty' });
      try {
        await db.transaction(async (tx) => {
          await tx.select({ id: deliverySlots.id }).from(deliverySlots).where(eq(deliverySlots.id, slot)).for('update');
          pending = placeOrder(input, context(cart));
          await waitForSlotLockWait(tx, pending);
          await tx.insert(orders).values({
            number,
            locale: 'en',
            customerName: 'Abebe Kebede',
            customerPhone: phone,
            deliveryAddress: 'Kebele 03, behind the stadium',
            deliveryLandmark: 'Blue gate next to the pharmacy',
            subtotalSantim: 4500,
            deliveryFeeSantim: FEE,
            totalSantim: 4500 + FEE,
            checkoutKey,
            deliveryZoneId: zones.a,
            deliverySlotId: slot,
            deliveryZoneName: 'Test area A',
            deliveryZoneNameEn: 'Test area A',
            deliveryStartsAt: startsAt,
            deliveryEndsAt: later({ minutes: 120 }, startsAt),
          });
        });
      } finally {
        await pending.catch(() => undefined);
      }
      expect(await pending).toEqual({ status: 'created', orderNumber: number, paymentMethod: 'bank_transfer' });
      expect(await db.$count(orders, eq(orders.checkoutKey, checkoutKey))).toBe(1);
    }, 120_000);
  });

  describe('unpaid orders that expire', () => {
    beforeEach(() => {
      vi.stubEnv('ORDER_PAYMENT_WINDOW_MINUTES', '60');
    });
    afterEach(() => {
      vi.stubEnv('ORDER_PAYMENT_WINDOW_MINUTES', '');
    });

    const restoredFor = (number: string) =>
      getDb()
        .select()
        .from(auditLog)
        .where(
          and(eq(auditLog.action, 'stock.restored'), sql`${auditLog.after} @> ${JSON.stringify({ orders: [number] })}::jsonb`),
        );

    it('must be paid by the start of their delivery time, even when the payment window is longer', async () => {
      const db = getDb();
      const placedAt = new Date();
      const slot = await createSlot(db, { startsAt: later({ minutes: 30 }, placedAt), cutoffMinutes: 0, zoneIds: [zones.a] });
      const cart = cartOf([ids.counted, 2], [ids.uncounted, 1]);
      const number = created(await placeOrder(checkoutInput(await seenFor(cart), { slotId: slot }), { ...context(cart), now: placedAt }));
      expect((await orderByNumber(number)).expiresAt).toEqual(later({ minutes: 30 }, placedAt));
      // Expire it now, so its packs don't come back during the next test's expiry run.
      expect(await expireOrders(db, { now: later({ minutes: 30 }, placedAt) })).toContain(number);
    });

    it('hold their slot place until they expire, then give back the place and the counted stock', async () => {
      const db = getDb();
      const placedAt = new Date();
      const slot = await createSlot(db, { startsAt: later({ days: 4 }), capacity: 1, zoneIds: [zones.a] });
      const cart = cartOf([ids.counted, 2], [ids.uncounted, 1]);
      const input = checkoutInput(await seenFor(cart), { slotId: slot });
      const number = created(await placeOrder(input, { ...context(cart), now: placedAt }));
      expect((await orderByNumber(number)).expiresAt).toEqual(later({ minutes: 60 }, placedAt));
      expect(await stockOf('counted')).toBe(3);

      const offered = async (now: Date) =>
        (await getDeliveryOptions({ zoneId: zones.a }, { locale: 'en', now }))?.slots.map((option) => option.id);
      expect(await offered(later({ minutes: 59 }, placedAt))).not.toContain(slot);
      // From expires_at on, the place is free again, even before the job runs.
      expect(await offered(later({ minutes: 60 }, placedAt))).toContain(slot);

      // The job: the order expires and its counted packs go back.
      expect(await expireOrders(db, { now: later({ minutes: 61 }, placedAt) })).toContain(number);
      expect(await orderByNumber(number)).toMatchObject({ status: 'expired' });
      expect(await stockOf('counted')).toBe(5);
      expect(await stockOf('uncounted')).toBeNull();
      const [expiredEntry] = await db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'order.expired'), eq(auditLog.entityId, number)));
      expect(expiredEntry).toMatchObject({
        actorType: 'system',
        actorId: null,
        before: { status: 'pending_payment' },
        after: { status: 'expired' },
      });
      expect(await restoredFor(number)).toEqual([
        expect.objectContaining({
          actorType: 'system',
          entityId: String(ids.counted),
          before: { stockQuantity: 3 },
          after: { stockQuantity: 5, orders: [number] },
        }),
      ]);

      // Running the job again changes nothing.
      expect(await expireOrders(db, { now: later({ minutes: 70 }, placedAt) })).not.toContain(number);
      expect(await stockOf('counted')).toBe(5);
      expect(await getOrder({ number }, { orderAccess: withOrderGrant(undefined, number) })).toMatchObject({
        status: 'expired',
      });
    });

    it('can be cancelled, which gives back the stock once', async () => {
      const db = getDb();
      const cart = cartOf([ids.lastOne, 1]);
      const number = created(await placeOrder(checkoutInput(await seenFor(cart)), context(cart)));
      expect(await stockOf('lastOne')).toBe(0);
      await db.transaction(async (tx) => {
        const locked = await tx
          .select({ id: orders.id, number: orders.number })
          .from(orders)
          .where(eq(orders.number, number))
          .for('update');
        await releaseOrders(tx, locked, { to: 'cancelled', actor: { actorType: 'admin', actorId: 'test-admin' } });
      });
      expect(await orderByNumber(number)).toMatchObject({ status: 'cancelled' });
      expect(await stockOf('lastOne')).toBe(1);
      // A cancelled order never expires, so its stock can't come back twice.
      // (Other tests' bank-transfer orders may expire a day later and give their own
      // stock back, so this order's one stock entry is what is checked.)
      expect(await expireOrders(db, { now: later({ days: 1 }) })).not.toContain(number);
      expect(await restoredFor(number)).toEqual([expect.objectContaining({ actorType: 'admin', actorId: 'test-admin' })]);
    });

    it('leave stock alone that is no longer counted', async () => {
      const placedAt = new Date();
      const cart = cartOf([ids.counted, 1]);
      const number = created(await placeOrder(checkoutInput(await seenFor(cart)), { ...context(cart), now: placedAt }));
      await update('counted', { stockQuantity: null });
      expect(await expireOrders(getDb(), { now: later({ minutes: 61 }, placedAt) })).toContain(number);
      expect(await stockOf('counted')).toBeNull();
      expect(await restoredFor(number)).toEqual([]);
    });
  });

  describe('making slots from the weekly templates', () => {
    it('adds each template’s times once, for its areas, and keeps slots changed by hand', async () => {
      const db = getDb();
      const now = new Date();
      // Tomorrow's weekday in Addis Ababa, 23:10-23:50 (no sample template uses it).
      const tomorrow = addDays(localDate(now), 1);
      const times = { weekday: isoWeekday(tomorrow), startMinute: 1390, endMinute: 1430 };
      await db
        .delete(deliverySlotTemplates)
        .where(
          and(
            eq(deliverySlotTemplates.weekday, times.weekday),
            eq(deliverySlotTemplates.startMinute, times.startMinute),
            eq(deliverySlotTemplates.endMinute, times.endMinute),
          ),
        );
      const [template] = await db
        .insert(deliverySlotTemplates)
        .values({ ...times, capacity: 4, cutoffMinutes: 90 })
        .returning({ id: deliverySlotTemplates.id });
      await db.insert(deliverySlotTemplateZones).values([
        { templateId: template.id, zoneId: zones.a },
        { templateId: template.id, zoneId: zones.b },
      ]);

      await generateSlots(db, { now, days: 14 });
      const made = await db
        .select()
        .from(deliverySlots)
        .where(eq(deliverySlots.templateId, template.id))
        .orderBy(asc(deliverySlots.startsAt));
      expect(made.map((slot) => slot.startsAt)).toEqual([
        localTimeToUtc(tomorrow, 1390),
        localTimeToUtc(addDays(tomorrow, 7), 1390),
      ]);
      expect(made[0]).toMatchObject({ endsAt: localTimeToUtc(tomorrow, 1430), capacity: 4, cutoffMinutes: 90, isActive: true });
      const served = await db.select().from(deliverySlotZones).where(eq(deliverySlotZones.slotId, made[0].id));
      expect(served.map((row) => row.zoneId).sort((x, y) => x - y)).toEqual([zones.a, zones.b].sort((x, y) => x - y));

      // Changed by hand, then made again: kept as it is, and nothing added twice.
      await db.update(deliverySlots).set({ capacity: 9 }).where(eq(deliverySlots.id, made[0].id));
      await generateSlots(db, { now, days: 14 });
      const again = await db.select().from(deliverySlots).where(eq(deliverySlots.templateId, template.id));
      expect(again).toHaveLength(2);
      expect(again.find((slot) => slot.id === made[0].id)?.capacity).toBe(9);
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
        // In the stored form, for "Show my past orders".
        phone,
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
        delivery: { zoneName: 'Test area A' },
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

