import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { orderItems, orders, products, rateLimits, savedListItems, savedLists } from '@/db/schema';
import type { CartLine } from '@/lib/cart-cookie';
import { generateOrderNumber } from '@/lib/order-number';
import { createOrderFixtures, FIXTURE_PREFIX, type Fixtures, randomPhone, removeOrderFixtures } from '@/test/order-fixtures';
import { keyedHash } from './keyed-hash';
import {
  addToList,
  createList,
  deleteList,
  getList,
  getLists,
  listToCart,
  MAX_LIST_ITEMS,
  MAX_LISTS,
  normalizeListName,
  renameList,
  setListItem,
} from './lists';
import { historyCookieValue, withOrderGrant } from './order-access';

// Saved lists against the Neon "test" branch only (see catalog.db.test.ts), on
// the fixture products. Skipped without it.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

let ids: Fixtures;
const phones: string[] = [];

/** A shopper with a proved phone (the history cookie) and an empty cart. */
function shopper(orderAccess = '') {
  const phone = randomPhone();
  phones.push(phone);
  return { history: historyCookieValue(phone), locale: 'en' as const, cart: [] as CartLine[], orderAccess };
}

async function newList(context: ReturnType<typeof shopper>, name = 'Weekly basket'): Promise<string> {
  const result = await createList({ name }, context);
  if (result.status !== 'done') throw new Error(result.status);
  return result.id;
}

describe('list names', () => {
  it('trims, joins spaces and keeps 1 to 60 letters', () => {
    expect(normalizeListName('  Weekly   basket ')).toBe('Weekly basket');
    expect(normalizeListName('የሳምንቱ ቅርጫት')).toBe('የሳምንቱ ቅርጫት');
    expect(normalizeListName('ቅ'.repeat(60))).toHaveLength(60);
    expect(normalizeListName('ቅ'.repeat(61))).toBeNull();
    expect(normalizeListName('   ')).toBeNull();
    expect(normalizeListName(42)).toBeNull();
  });
});

describe.skipIf(!testDatabaseUrl)('saved lists (test database)', { timeout: 180_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
  }, 180_000);

  afterAll(async () => {
    const db = getDb();
    const owners = phones.map((phone) => keyedHash('list-owner', phone));
    if (owners.length > 0) {
      await db.delete(savedLists).where(inArray(savedLists.ownerKey, owners));
      await db.delete(rateLimits).where(eq(rateLimits.bucket, 'list-write-owner'));
    }
    await removeOrderFixtures(db);
    await closeDb();
    vi.unstubAllEnvs();
  });

  it('needs a proved phone', async () => {
    for (const history of [undefined, '0911234567.forged-token-000000', 'junk']) {
      const context = { history, locale: 'en' as const, cart: [] };
      expect(await getLists({}, context)).toEqual({ status: 'no_owner' });
      expect(await createList({ name: 'Basket' }, context)).toEqual({ status: 'no_owner' });
    }
  });

  it("keeps each phone's lists to itself", async () => {
    const owner = shopper();
    const stranger = shopper();
    const id = await newList(owner);
    await addToList({ id, source: 'product', productId: ids.counted }, owner);

    expect(await getLists({}, owner)).toEqual({ status: 'ok', lists: [{ id, name: 'Weekly basket', itemCount: 1 }] });
    expect(await getLists({}, stranger)).toEqual({ status: 'ok', lists: [] });
    // Someone else's list, a made-up id and junk all answer "not found".
    expect(await getList({ id }, stranger)).toBeNull();
    expect(await getList({ id: 'A'.repeat(22) }, owner)).toBeNull();
    expect(await getList({ id: "x' or 1=1" }, owner)).toBeNull();
    expect(await renameList({ id, name: 'Mine now' }, stranger)).toEqual({ status: 'not_found' });
    expect(await addToList({ id, source: 'product', productId: ids.uncounted }, stranger)).toEqual({ status: 'not_found' });
    expect(await setListItem({ id, productId: ids.counted, quantity: 0 }, stranger)).toEqual({ status: 'not_found' });
    expect(await deleteList({ id }, stranger)).toEqual({ status: 'not_found' });
    expect((await getList({ id }, owner))?.items).toHaveLength(1);
    // The table holds no phone number.
    const [row] = await getDb().select().from(savedLists).where(eq(savedLists.id, id));
    expect(JSON.stringify(row)).not.toContain(phones.at(-2)!.slice(1));
  });

  it('adds products from a product, the cart and a granted order, packs added up to 99', async () => {
    const number = generateOrderNumber();
    const [order] = await getDb()
      .insert(orders)
      .values({
        number,
        status: 'delivered',
        locale: 'en',
        customerName: 'Test Shopper',
        customerPhone: randomPhone(),
        deliveryAddress: 'Kebele 01',
        deliveryLandmark: 'Market',
        subtotalSantim: 12000,
        deliveryFeeSantim: 0,
        totalSantim: 12000,
        checkoutKey: randomUUID(),
      })
      .returning({ id: orders.id });
    await getDb().insert(orderItems).values({
      orderId: order.id,
      productId: ids.uncounted,
      productName: 'Test onions',
      productNameEn: 'Test onions',
      sizeValue: 1000,
      sizeUnit: 'g',
      unitPriceSantim: 4500,
      quantity: 2,
      lineTotalSantim: 9000,
    });

    const context = { ...shopper(), cart: [{ productId: ids.counted, quantity: 98 }] };
    const id = await newList(context);
    // Not this browser's order: not found, nothing added.
    expect(await addToList({ id, source: 'order', number }, context)).toEqual({ status: 'not_found' });
    expect(await addToList({ id, source: 'order', number }, { ...context, orderAccess: withOrderGrant('', number) })).toEqual({
      status: 'done',
      id,
    });
    expect(await addToList({ id, source: 'cart' }, context)).toEqual({ status: 'done', id });
    expect(await addToList({ id, source: 'product', productId: ids.counted }, context)).toEqual({ status: 'done', id });
    expect(await addToList({ id, source: 'product', productId: ids.counted }, context)).toEqual({ status: 'done', id });
    // A product no longer sold, or one that doesn't exist, can't go in.
    expect(await addToList({ id, source: 'product', productId: ids.retired }, context)).toEqual({ status: 'unavailable' });
    expect(await addToList({ id, source: 'product', productId: 2_000_000_000 }, context)).toEqual({ status: 'unavailable' });

    const list = await getList({ id }, context);
    const quantities = Object.fromEntries(list!.items.map((item) => [item.productId, item.quantity]));
    expect(quantities).toEqual({ [ids.uncounted]: 2, [ids.counted]: 99 });
  });

  it('creates a list with the products in one step', async () => {
    const context = { ...shopper(), cart: [{ productId: ids.lastOne, quantity: 2 }, { productId: ids.retired, quantity: 1 }] };
    const result = await createList({ name: 'From cart', source: 'cart' }, context);
    expect(result.status).toBe('done');
    const list = await getList({ id: result.status === 'done' ? result.id : '' }, context);
    expect(list?.items.map((item) => [item.productId, item.quantity])).toEqual([[ids.lastOne, 2]]);
    expect(await createList({ name: 'Nothing', source: 'cart' }, { ...context, cart: [] })).toEqual({ status: 'unavailable' });
    expect(await createList({ name: ' ', source: 'cart' }, context)).toEqual({ status: 'invalid' });
  });

  it(`allows ${MAX_LISTS} lists, even when created at once`, async () => {
    const context = shopper();
    const results = await Promise.all(
      Array.from({ length: MAX_LISTS + 2 }, (_, i) => createList({ name: `List ${i + 1}` }, context)),
    );
    expect(results.filter((result) => result.status === 'done')).toHaveLength(MAX_LISTS);
    expect(results.filter((result) => result.status === 'too_many_lists')).toHaveLength(2);
    const lists = await getLists({}, context);
    expect(lists.status === 'ok' && lists.lists).toHaveLength(MAX_LISTS);
  });

  it(`holds up to ${MAX_LIST_ITEMS} products, all or nothing`, async () => {
    const context = shopper();
    const id = await newList(context);
    // 50 products: the fixtures but one, and more of their own (removed with the fixtures).
    const fixtures = [ids.uncounted, ids.lastOne, ids.soldOut, ids.retired];
    const extra = await getDb()
      .insert(products)
      .values(
        Array.from({ length: MAX_LIST_ITEMS - fixtures.length }, (_, i) => ({
          slug: `${FIXTURE_PREFIX}list-${i}`,
          categoryId: ids.categoryId,
          sizeValue: 1,
          sizeUnit: 'piece' as const,
          priceSantim: 100,
        })),
      )
      .returning({ id: products.id });
    await getDb()
      .insert(savedListItems)
      .values([...fixtures, ...extra.map((product) => product.id)].map((productId) => ({ listId: id, productId, quantity: 1 })));
    expect(await addToList({ id, source: 'product', productId: ids.counted }, context)).toEqual({ status: 'list_full' });
    // A product already in the list still gets more packs.
    expect(await addToList({ id, source: 'product', productId: ids.uncounted }, context)).toEqual({ status: 'done', id });
  });

  it('changes packs, removes, renames and deletes', async () => {
    const context = shopper();
    const id = await newList(context);
    await addToList({ id, source: 'product', productId: ids.counted }, context);
    expect(await setListItem({ id, productId: ids.counted, quantity: 7 }, context)).toEqual({ status: 'done', id });
    expect((await getList({ id }, context))?.items[0].quantity).toBe(7);
    expect(await setListItem({ id, productId: ids.counted, quantity: 100 }, context)).toEqual({ status: 'invalid' });
    expect(await setListItem({ id, productId: ids.counted, quantity: -1 }, context)).toEqual({ status: 'invalid' });
    expect(await setListItem({ id, productId: ids.counted, quantity: 0 }, context)).toEqual({ status: 'done', id });
    expect((await getList({ id }, context))?.items).toEqual([]);

    expect(await renameList({ id, name: '  Saturday  market ' }, context)).toEqual({ status: 'done', id });
    expect((await getList({ id }, context))?.name).toBe('Saturday market');
    expect(await renameList({ id, name: '' }, context)).toEqual({ status: 'invalid' });

    expect(await deleteList({ id }, context)).toEqual({ status: 'done', id });
    expect(await getList({ id }, context)).toBeNull();
    expect(await deleteList({ id }, context)).toEqual({ status: 'not_found' });
  });

  it('"Add all to cart" adds what can be bought, at today\'s prices, and says what it left out', async () => {
    const context = shopper();
    const id = await newList(context);
    await getDb()
      .insert(savedListItems)
      .values([
        { listId: id, productId: ids.counted, quantity: 2 },
        { listId: id, productId: ids.lastOne, quantity: 3 },
        { listId: id, productId: ids.soldOut, quantity: 1 },
        { listId: id, productId: ids.retired, quantity: 1 },
      ]);
    const list = await getList({ id }, context);
    expect(Object.fromEntries(list!.items.map((item) => [item.productId, item.issue]))).toEqual({
      [ids.counted]: null,
      [ids.lastOne]: null,
      [ids.soldOut]: 'out_of_stock',
      [ids.retired]: 'unavailable',
    });

    const result = await listToCart({ id }, { ...context, cart: [{ productId: ids.counted, quantity: 1 }] });
    expect(result).toEqual({
      status: 'done',
      cart: [
        { productId: ids.counted, quantity: 3 },
        { productId: ids.lastOne, quantity: 1 },
      ],
      summary: {
        orderNumber: null,
        added: 2,
        limited: [ids.lastOne],
        unavailable: expect.arrayContaining([ids.soldOut, ids.retired]),
        changed: [],
        cartFull: [],
      },
    });
    expect(await listToCart({ id }, shopper())).toEqual({ status: 'not_found' });
  });
});
