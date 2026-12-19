import { randomUUID } from 'node:crypto';
import { eq, inArray, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { categories, orderItems, orders, products, productTranslations } from '@/db/schema';
import { SEED_CATEGORIES, SEED_PRODUCTS } from '@/db/seed/data';
import { seedCatalog } from '@/db/seed/seed';
import { generateOrderNumber } from '@/lib/order-number';
import type { OrderStatus } from '@/lib/order-status';
import {
  getCategory,
  getProduct,
  listCategories,
  listProductFacts,
  listProductSlugs,
  listShopProducts,
  searchProducts,
} from './catalog';

// Runs against the Neon "test" branch only (DATABASE_URL_TEST in .env.local;
// vitest.config.mts maps it to DATABASE_URL). Skipped when it is not set.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';
const hasTestDatabase = testDatabaseUrl !== '';

const countIn = (category: string) => SEED_PRODUCTS.filter((p) => p.category === category).length;
const slugsOf = (result: { products: { slug: string }[] }) => result.products.map((p) => p.slug);

describe.skipIf(!hasTestDatabase)('catalog (test database)', { timeout: 30_000 }, () => {
  beforeAll(async () => {
    await applyMigrations(testDatabaseUrl);
    await seedCatalog(getDb());
    // Products the admin end-to-end test made ("e2e-…") stay until its next run; hidden
    // here so the counts below are the sample catalog's. (They may have orders: not deleted.)
    await getDb().update(products).set({ isActive: false }).where(like(products.slug, 'e2e-%'));
  }, 120_000);

  afterAll(async () => {
    await closeDb();
  });

  it('lists categories in order, translated, with their product counts', async () => {
    const list = await listCategories({}, { locale: 'am' });
    expect(list.map((c) => c.slug)).toEqual(SEED_CATEGORIES.map((c) => c.slug));
    expect(list[0]).toEqual({ slug: 'vegetables', name: 'አትክልት', productCount: countIn('vegetables') });
  });

  it('returns a category with its products in the shopper’s language', async () => {
    const category = await getCategory({ slug: 'vegetables' }, { locale: 'om' });
    expect(category?.name).toBe('Kuduraa');
    expect(slugsOf(category!)).toEqual(SEED_PRODUCTS.filter((p) => p.category === 'vegetables').map((p) => p.slug));
    expect(category?.products[0]).toEqual({
      id: expect.any(Number),
      slug: 'red-onions-1kg',
      name: 'Qullubbii diimaa',
      sizeValue: 1000,
      sizeUnit: 'g',
      priceSantim: 9500,
      oldPriceSantim: null,
      inStock: true,
      imageKey: null,
    });
  });

  it('returns product details with the category, old price and stock state', async () => {
    const teff = await getProduct({ slug: 'white-teff-5kg' }, { locale: 'en' });
    expect(teff).toMatchObject({
      name: 'White teff',
      sizeValue: 5000,
      priceSantim: 92000,
      oldPriceSantim: 95000,
      description: 'Clean white teff for soft injera.',
      category: { slug: 'grains-flour', name: 'Grains & flour' },
    });
    expect((await getProduct({ slug: 'jimma-coffee-green-1kg' }, { locale: 'en' }))?.inStock).toBe(false); // 0 left
    expect((await getProduct({ slug: 'sunflower-oil-1l' }, { locale: 'en' }))?.inStock).toBe(true); // 24 left
    expect((await getProduct({ slug: 'red-onions-1kg' }, { locale: 'en' }))?.inStock).toBe(true); // not counted
  });

  it('returns null for unknown or malformed slugs', async () => {
    for (const slug of ['no-such-product', 'White-Teff', '../admin', '', 'x'.repeat(101)]) {
      expect(await getProduct({ slug }, { locale: 'en' })).toBeNull();
      expect(await getCategory({ slug }, { locale: 'en' })).toBeNull();
    }
  });

  it('hides inactive products everywhere', async () => {
    const db = getDb();
    await db.update(products).set({ isActive: false }).where(eq(products.slug, 'salt-1kg'));
    try {
      expect(await getProduct({ slug: 'salt-1kg' }, { locale: 'en' })).toBeNull();
      expect(slugsOf((await getCategory({ slug: 'oil-sugar-salt' }, { locale: 'en' }))!)).not.toContain('salt-1kg');
      expect(slugsOf(await searchProducts({ query: 'salt' }, { locale: 'en' }))).toEqual([]);
      expect(await listProductSlugs()).not.toContain('salt-1kg');
    } finally {
      await db.update(products).set({ isActive: true }).where(eq(products.slug, 'salt-1kg'));
    }
  });

  it('falls back to English when a translation is missing', async () => {
    const db = getDb();
    const [category] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'drinks'));
    const [product] = await db
      .insert(products)
      .values({ slug: 'test-only-english', categoryId: category.id, sizeValue: 1, sizeUnit: 'piece', priceSantim: 100 })
      .returning({ id: products.id });
    try {
      await db.insert(productTranslations).values({ productId: product.id, locale: 'en', name: 'Test drink' });
      expect((await getProduct({ slug: 'test-only-english' }, { locale: 'am' }))?.name).toBe('Test drink');
    } finally {
      await db.delete(products).where(eq(products.id, product.id)); // translations cascade
    }
  });

  describe('search', () => {
    const search = async (query: string, locale: 'am' | 'om' | 'en' = 'en') =>
      slugsOf(await searchProducts({ query }, { locale }));

    it('finds products by their name in any language and by aliases', async () => {
      expect(await search('ሽንኩርት')).toEqual(['red-onions-1kg', 'garlic-250g']);
      expect(await search('qullubbii', 'om')).toEqual(['red-onions-1kg', 'garlic-250g']);
      expect(await search('shinkurt', 'am')).toEqual(['red-onions-1kg', 'garlic-250g']);
      expect(await search('TEFF')).toEqual(['white-teff-1kg', 'white-teff-5kg', 'red-teff-1kg']);
    });

    it('needs every word to match', async () => {
      expect(await search('red teff')).toEqual(['red-teff-1kg']);
    });

    it('tolerates Amharic and Afaan Oromoo spelling variants', async () => {
      expect(await search('መፀዳጃ', 'am')).toEqual(['toilet-paper-4']); // stored as መጸዳጃ
      expect(await search('mi’eeffame', 'om')).toEqual(['spiced-butter-500g']); // curly apostrophe
      expect(await search('hanqaqu', 'om')).toEqual(['eggs-12', 'eggs-30']); // long vowels typed single
    });

    it('returns names in the shopper’s language', async () => {
      const results = await searchProducts({ query: 'teff' }, { locale: 'am' });
      expect(results.products[0].name).toBe('ነጭ ጤፍ');
    });

    it('finds Amharic names typed in Latin letters, without an alias', async () => {
      expect(await search('irgo')).toEqual(['yogurt-500ml']); // እርጎ; the alias is "ergo"
      expect(await search('kariya')).toEqual(['green-chilies-250g']); // ቃሪያ, ቀ typed as k
      expect(await search('sinde', 'am')).toEqual(['wheat-flour-1kg']);
    });

    it('ranks a word found at the start of a word first', async () => {
      expect(await search('oil')).toEqual(['sunflower-oil-1l', 'sunflower-oil-5l', 'toilet-paper-4']);
    });

    it('offers close spellings when no product has every word, and says so', async () => {
      const typo = await searchProducts({ query: 'tomatos' }, { locale: 'en' });
      expect(slugsOf(typo)).toEqual(['tomatoes-1kg']);
      expect(typo.closeMatches).toBe(true);
      expect(await search('banans')).toEqual(['bananas-1kg']);
      expect(await search('birtokan', 'am')).toEqual(['oranges-1kg']);
      expect((await searchProducts({ query: 'tomatoes' }, { locale: 'en' })).closeMatches).toBe(false);
      expect(await search('xyzzyq')).toEqual([]);
      expect(await search('ric')).toEqual(['rice-1kg', 'turmeric-250g']); // short words: exact only
    });

    it('treats SQL and other odd input as plain words', async () => {
      for (const query of ["'; drop table products; --", "rice' or '1'='1", '\\x00 \\', '<script>alert(1)</script>', 'a'.repeat(500)]) {
        await expect(searchProducts({ query }, { locale: 'en' }), query).resolves.toMatchObject({ query: expect.any(String) });
      }
      expect(await search('salt')).toEqual(['salt-1kg']);
    });

    it('returns nothing for empty, one-letter or wildcard-only queries', async () => {
      for (const query of ['', '   ', '%', '_', '%%', "'", 'zzzz', 'x']) {
        expect(await search(query), JSON.stringify(query)).toEqual([]);
      }
    });
  });

  describe('filter facts and best sellers', () => {
    it('lists every product on sale with its facts, in the same order as the cards', async () => {
      const [facts, cards] = await Promise.all([listProductFacts(), listShopProducts({}, { locale: 'en' })]);
      expect(facts.map((f) => f.id)).toEqual(cards.map((c) => c.id));
      const onions = facts.find((f) => f.id === cards.find((c) => c.slug === 'red-onions-1kg')?.id);
      expect(onions).toMatchObject({ categorySlug: 'vegetables', unit: 'weight', inStock: true, isOrganic: false, brand: null });
    });

    it('counts packs only from paid or delivered orders of the last 30 days', async () => {
      const db = getDb();
      const [oils] = await db.select({ id: categories.id }).from(categories).where(eq(categories.slug, 'oil-sugar-salt'));
      const slug = `best-seller-${randomUUID().slice(0, 8)}`;
      const [product] = await db
        .insert(products)
        .values({ slug, categoryId: oils.id, sizeValue: 1000, sizeUnit: 'ml', priceSantim: 100, brand: 'Test Brand', isLocal: true })
        .returning({ id: products.id });
      await db.insert(productTranslations).values({ productId: product.id, locale: 'en', name: 'Best seller test' });
      const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const placed: [OrderStatus, number, Date][] = [
        ['paid', 2, daysAgo(0)],
        ['delivered', 3, daysAgo(29)],
        ['packing', 1, daysAgo(1)],
        ['awaiting_delivery_payment', 5, daysAgo(0)],
        ['pending_payment', 7, daysAgo(0)],
        ['cancelled', 11, daysAgo(0)],
        ['expired', 13, daysAgo(0)],
        ['paid', 17, daysAgo(31)],
      ];
      const orderIds: number[] = [];
      try {
        for (const [status, quantity, createdAt] of placed) {
          const [order] = await db
            .insert(orders)
            .values({
              number: generateOrderNumber(),
              status,
              locale: 'en',
              customerName: 'Test Shopper',
              customerPhone: '+251911000000',
              deliveryAddress: 'Kebele 01',
              deliveryLandmark: 'Market',
              subtotalSantim: 100 * quantity,
              deliveryFeeSantim: 0,
              totalSantim: 100 * quantity,
              checkoutKey: randomUUID(),
              createdAt,
            })
            .returning({ id: orders.id });
          orderIds.push(order.id);
          await db.insert(orderItems).values({
            orderId: order.id,
            productId: product.id,
            productName: 'Best seller test',
            productNameEn: 'Best seller test',
            sizeValue: 1000,
            sizeUnit: 'ml',
            unitPriceSantim: 100,
            quantity,
            lineTotalSantim: 100 * quantity,
          });
        }
        const facts = (await listProductFacts()).find((f) => f.id === product.id);
        expect(facts).toMatchObject({ sold: 6, brand: 'Test Brand', isLocal: true, unit: 'volume', categorySlug: 'oil-sugar-salt' });
      } finally {
        if (orderIds.length > 0) await db.delete(orders).where(inArray(orders.id, orderIds));
        await db.delete(products).where(eq(products.id, product.id));
      }
    }, 120_000);
  });
});
