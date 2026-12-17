import { describe, expect, it } from 'vitest';
import {
  browseProducts,
  collectionQuery,
  filtersQuery,
  NO_FILTERS,
  PAGE_SIZE,
  type ProductFacts,
  parseFilters,
  unitKind,
} from './product-filters';

const base: Omit<ProductFacts, 'id'> = {
  categorySlug: 'vegetables',
  brand: null,
  priceSantim: 10_000,
  inStock: true,
  isOrganic: false,
  isLocal: false,
  unit: 'weight',
  createdAt: 0,
  sold: 0,
};
const list: ProductFacts[] = [
  { ...base, id: 1, priceSantim: 9_500, sold: 3, createdAt: 10 },
  { ...base, id: 2, priceSantim: 2_500, inStock: false, isOrganic: true, createdAt: 30 },
  { ...base, id: 3, categorySlug: 'oils', brand: 'Abebe Foods', priceSantim: 40_000, unit: 'volume', sold: 3, isLocal: true },
  { ...base, id: 4, categorySlug: 'oils', brand: 'Sheger', priceSantim: 210_000, unit: 'volume', sold: 9, createdAt: 20 },
  { ...base, id: 5, categorySlug: 'household', priceSantim: 9_500, unit: 'piece' },
];
const facts = new Map(list.map((entry) => [entry.id, entry]));
const items = list.map(({ id }) => ({ id }));
const ids = (filters: Partial<typeof NO_FILTERS>) => browseProducts(items, facts, { ...NO_FILTERS, ...filters }).shown.map(({ id }) => id);

describe('parseFilters', () => {
  it('reads every filter from the address', () => {
    expect(
      parseFilters({
        sort: 'price_desc',
        cat: ['oils', 'vegetables'],
        brand: '  Abebe   Foods ',
        min: '50',
        max: '2000',
        stock: '1',
        organic: '1',
        local: '1',
        unit: ['volume', 'piece'],
        show: '48',
      }),
    ).toEqual({
      sort: 'price_desc',
      cat: ['oils', 'vegetables'],
      brand: ['Abebe Foods'],
      min: 5_000,
      max: 200_000,
      stock: true,
      organic: true,
      local: true,
      unit: ['volume', 'piece'],
      show: 48,
    });
  });

  it('ignores unknown, malformed and oversized values instead of failing', () => {
    expect(
      parseFilters({
        sort: "price'; drop table products;--",
        cat: ['Oils', '../x', '%', 'a'.repeat(101)],
        brand: ['', 'x'.repeat(61)],
        min: '-5',
        max: '1e9',
        stock: 'yes',
        unit: ['litre', 'weight', 'weight'],
        show: '99999999',
        other: 'x',
      }),
    ).toEqual({ ...NO_FILTERS, unit: ['weight'], show: 240 });
    expect(parseFilters({ min: '5.50', max: '12,000', show: '-1' })).toEqual(NO_FILTERS);
    expect(parseFilters({ show: '12' }).show).toBe(PAGE_SIZE);
  });

  it('keeps prices whole birr up to a ceiling, and swaps a range typed backwards', () => {
    expect(parseFilters({ min: '9999999' }).min).toBe(100_000_000);
    expect(parseFilters({ min: '300', max: '100' })).toMatchObject({ min: 10_000, max: 30_000 });
    expect(parseFilters({ min: '100', max: '100' })).toMatchObject({ min: 10_000, max: 10_000 });
  });

  it('reads only its own keys, not inherited ones', () => {
    const params = JSON.parse('{"__proto__": {"sort": "best"}, "constructor": "x"}');
    expect(parseFilters(params)).toEqual(NO_FILTERS);
  });

  it('reads at most 20 values of a key', () => {
    const many = Array.from({ length: 50 }, (_, i) => `c${i}`);
    expect(parseFilters({ cat: many }).cat).toHaveLength(20);
  });
});

describe('filtersQuery', () => {
  it('writes back what it reads, without defaults, after fixed values', () => {
    const query = 'q=oil&sort=best&cat=oils&brand=Abebe+Foods&min=50&max=2000&stock=1&unit=volume&show=48';
    expect(filtersQuery(parseFilters(Object.fromEntries(new URLSearchParams(query))), { q: 'oil' })).toBe(query);
    expect(filtersQuery(NO_FILTERS)).toBe('');
  });
});

describe('browseProducts', () => {
  it('keeps the list order with no filters, and filters each group', () => {
    expect(ids({})).toEqual([1, 2, 3, 4, 5]);
    expect(ids({ cat: ['oils', 'household'] })).toEqual([3, 4, 5]);
    expect(ids({ brand: ['Sheger'] })).toEqual([4]);
    expect(ids({ stock: true })).toEqual([1, 3, 4, 5]);
    expect(ids({ organic: true })).toEqual([2]);
    expect(ids({ local: true })).toEqual([3]);
    expect(ids({ unit: ['piece', 'volume'] })).toEqual([3, 4, 5]);
    expect(ids({ cat: ['oils'], max: 100_000 })).toEqual([3]);
  });

  it('includes both price edges', () => {
    expect(ids({ min: 9_500, max: 9_500 })).toEqual([1, 5]);
    expect(ids({ min: 9_501, max: 39_999 })).toEqual([]);
  });

  it('sorts by price, best selling and newest, ties in the list order', () => {
    expect(ids({ sort: 'price_asc' })).toEqual([2, 1, 5, 3, 4]);
    expect(ids({ sort: 'price_desc' })).toEqual([4, 3, 1, 5, 2]);
    expect(ids({ sort: 'best' })).toEqual([4, 1, 3, 2, 5]);
    expect(ids({ sort: 'new' })).toEqual([2, 4, 1, 3, 5]);
  });

  it('shows the first page and counts all matches', () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ ...base, id: 100 + i }));
    const result = browseProducts(
      many.map(({ id }) => ({ id })),
      new Map(many.map((entry) => [entry.id, entry])),
      { ...NO_FILTERS, show: 48 },
    );
    expect(result.shown).toHaveLength(48);
    expect(result.total).toBe(60);
  });

  it('counts each option as if it were ticked, ignoring its own group', () => {
    const { options } = browseProducts(items, facts, { ...NO_FILTERS, cat: ['oils'], stock: true });
    // Categories ignore the category filter (but not "in stock"): vegetables has one in stock.
    expect(options.cat).toEqual([
      { value: 'vegetables', count: 1 },
      { value: 'oils', count: 2 },
      { value: 'household', count: 1 },
    ]);
    expect(options.brand).toEqual([
      { value: 'Abebe Foods', count: 1 },
      { value: 'Sheger', count: 1 },
    ]);
    expect(options.stock).toBe(2);
    // Organic would give nothing among in-stock oils; still offered, since some products are organic.
    expect(options.organic).toBe(0);
  });

  it('hides choices that would change nothing', () => {
    const onlyVeg = [{ id: 1 }, { id: 2 }];
    const { options } = browseProducts(onlyVeg, facts, NO_FILTERS);
    expect(options.cat).toEqual([]);
    expect(options.brand).toEqual([]);
    expect(options.unit).toEqual([]);
    expect(options.local).toBeNull();
    expect(options.stock).toBe(1);
    // A ticked value stays offered, so it can be unticked.
    expect(browseProducts(onlyVeg, facts, { ...NO_FILTERS, cat: ['vegetables'] }).options.cat).toEqual([
      { value: 'vegetables', count: 2 },
    ]);
  });

  it('leaves out products it has no facts for', () => {
    expect(browseProducts([{ id: 1 }, { id: 999 }], facts, NO_FILTERS).shown).toEqual([{ id: 1 }]);
  });
});

describe('unitKind', () => {
  it('groups pack sizes for the "Sold by" filter', () => {
    expect([unitKind('g'), unitKind('ml'), unitKind('piece'), unitKind('pack')]).toEqual(['weight', 'volume', 'piece', 'piece']);
  });
});

describe('collectionQuery', () => {
  it('keeps what the all-products page understands, in its own order', () => {
    expect(collectionQuery('/products?sort=best&organic=1')).toBe('sort=best&organic=1');
    expect(collectionQuery('?local=1&cat=vegetables&cat=spices')).toBe('cat=vegetables&cat=spices&local=1');
    expect(collectionQuery('organic=1&min=50')).toBe('min=50&organic=1');
  });

  it('drops unknown keys and paging, and reads an empty query as all products', () => {
    expect(collectionQuery('/products?evil=<script>&show=96&stock=1')).toBe('stock=1');
    expect(collectionQuery('/products')).toBe('');
    expect(collectionQuery('')).toBe('');
  });

  it('refuses addresses of other pages and other sites', () => {
    expect(collectionQuery('/cart')).toBeNull();
    expect(collectionQuery('/products/teff-flour')).toBeNull();
    expect(collectionQuery('//evil.example/products')).toBeNull();
    expect(collectionQuery('https://evil.example/products?x=1')).toBeNull();
  });
});
