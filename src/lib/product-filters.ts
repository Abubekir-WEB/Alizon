import { BRAND_MAX } from './product-fields';
import type { SizeUnit } from './units';

// Filters, sort and paging for product lists (Milestone 8.6). The address is
// the state (?sort=&cat=&brand=&min=&max=&stock=1&organic=1&local=1&unit=&show=),
// read by an allow-list: unknown or malformed values are ignored, never an
// error. Plain functions, so the same rules serve the search, category and
// all-products pages and the tests.

export const SORTS = ['price_asc', 'price_desc', 'best', 'new'] as const;
export type Sort = (typeof SORTS)[number];

export const UNIT_KINDS = ['weight', 'volume', 'piece'] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

/** Products shown at first; "Show more" adds this many each time. */
export const PAGE_SIZE = 24;
const MAX_SHOW = 240;
/** Highest price typed in a filter, in whole birr. */
const MAX_BIRR = 1_000_000;
/** Values read per key (repeated keys: cat=a&cat=b). */
const MAX_VALUES = 20;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type Filters = {
  /** null: the list's own order (relevance on search, the shop's order elsewhere). */
  sort: Sort | null;
  cat: string[];
  brand: string[];
  /** Santim; typed in whole birr. */
  min: number | null;
  max: number | null;
  stock: boolean;
  organic: boolean;
  local: boolean;
  unit: UnitKind[];
  show: number;
};

export const NO_FILTERS: Filters = {
  sort: null,
  cat: [],
  brand: [],
  min: null,
  max: null,
  stock: false,
  organic: false,
  local: false,
  unit: [],
  show: PAGE_SIZE,
};

/** What a filter needs to know about a product (no names: one list for every language). */
export type ProductFacts = {
  id: number;
  categorySlug: string;
  brand: string | null;
  priceSantim: number;
  inStock: boolean;
  isOrganic: boolean;
  isLocal: boolean;
  unit: UnitKind;
  /** Milliseconds since 1970, for "Newest". */
  createdAt: number;
  /** Packs sold in the last 30 days (paid orders), for "Best selling". */
  sold: number;
};

export function unitKind(unit: SizeUnit): UnitKind {
  if (unit === 'g') return 'weight';
  if (unit === 'ml') return 'volume';
  return 'piece';
}

type Params = Record<string, string | string[] | undefined>;

function values(params: Params, key: string): string[] {
  const value = Object.hasOwn(params, key) ? params[key] : undefined;
  if (value === undefined) return [];
  return (Array.isArray(value) ? value : [value]).filter((v) => typeof v === 'string').slice(0, MAX_VALUES);
}

const unique = <T>(list: T[]) => [...new Set(list)];

function birrToSantim(text: string | undefined): number | null {
  const trimmed = text?.trim() ?? '';
  return /^\d{1,7}$/.test(trimmed) ? Math.min(Number(trimmed), MAX_BIRR) * 100 : null;
}

export function parseFilters(params: Params): Filters {
  const one = (key: string) => values(params, key)[0];
  const sort = one('sort');
  const show = Number(one('show'));
  let min = birrToSantim(one('min'));
  let max = birrToSantim(one('max'));
  if (min !== null && max !== null && min > max) [min, max] = [max, min];
  return {
    sort: (SORTS as readonly string[]).includes(sort ?? '') ? (sort as Sort) : null,
    cat: unique(values(params, 'cat').filter((slug) => slug.length <= 100 && SLUG.test(slug))),
    brand: unique(
      values(params, 'brand')
        .map((brand) => brand.trim().replace(/\s+/g, ' '))
        .filter((brand) => brand.length > 0 && brand.length <= BRAND_MAX),
    ),
    min,
    max,
    stock: one('stock') === '1',
    organic: one('organic') === '1',
    local: one('local') === '1',
    unit: unique(values(params, 'unit').filter((unit): unit is UnitKind => (UNIT_KINDS as readonly string[]).includes(unit))),
    show: Number.isInteger(show) && show > PAGE_SIZE ? Math.min(show, MAX_SHOW) : PAGE_SIZE,
  };
}

/** The address query for these filters (defaults left out), after any fixed values such as the search words. */
export function filtersQuery(filters: Filters, fixed: Record<string, string> = {}): string {
  const query = new URLSearchParams(fixed);
  if (filters.sort) query.set('sort', filters.sort);
  for (const slug of filters.cat) query.append('cat', slug);
  for (const brand of filters.brand) query.append('brand', brand);
  if (filters.min !== null) query.set('min', String(filters.min / 100));
  if (filters.max !== null) query.set('max', String(filters.max / 100));
  if (filters.stock) query.set('stock', '1');
  if (filters.organic) query.set('organic', '1');
  if (filters.local) query.set('local', '1');
  for (const unit of filters.unit) query.append('unit', unit);
  if (filters.show !== PAGE_SIZE) query.set('show', String(filters.show));
  return query.toString();
}

/**
 * A banner's collection link (seasonal banners): "/products?organic=1&sort=best",
 * "?organic=1" or "organic=1" → the query the all-products page understands, as
 * filtersQuery() writes it ('' = all products). Paging is dropped. Null: not
 * an address of that page.
 */
export function collectionQuery(text: string): string | null {
  let query = text.trim();
  if (query.length > 500 || query.includes('://')) return null;
  if (query.startsWith('/')) {
    const match = /^\/products\/?(?:\?(.*))?$/.exec(query);
    if (!match) return null;
    query = match[1] ?? '';
  } else if (query.startsWith('?')) query = query.slice(1);
  const params: Params = {};
  for (const [key, value] of new URLSearchParams(query)) {
    const seen = params[key];
    params[key] = seen === undefined ? value : [...(Array.isArray(seen) ? seen : [seen]), value];
  }
  return filtersQuery({ ...parseFilters(params), show: PAGE_SIZE });
}

type Group = 'cat' | 'brand' | 'unit' | 'stock' | 'organic' | 'local';

function matches(facts: ProductFacts, filters: Filters, skip?: Group): boolean {
  return (
    (skip === 'cat' || filters.cat.length === 0 || filters.cat.includes(facts.categorySlug)) &&
    (skip === 'brand' || filters.brand.length === 0 || (facts.brand !== null && filters.brand.includes(facts.brand))) &&
    (skip === 'unit' || filters.unit.length === 0 || filters.unit.includes(facts.unit)) &&
    (skip === 'stock' || !filters.stock || facts.inStock) &&
    (skip === 'organic' || !filters.organic || facts.isOrganic) &&
    (skip === 'local' || !filters.local || facts.isLocal) &&
    (filters.min === null || facts.priceSantim >= filters.min) &&
    (filters.max === null || facts.priceSantim <= filters.max)
  );
}

const SORTERS: Record<Sort, (a: ProductFacts, b: ProductFacts) => number> = {
  price_asc: (a, b) => a.priceSantim - b.priceSantim,
  price_desc: (a, b) => b.priceSantim - a.priceSantim,
  best: (a, b) => b.sold - a.sold,
  new: (a, b) => b.createdAt - a.createdAt,
};

/** An option and how many products ticking it would show (with the other groups' filters applied). */
export type Option<T extends string = string> = { value: T; count: number };

export type Browse<T> = {
  /** The products to show now: the first `filters.show` matches, sorted. */
  shown: T[];
  /** All matches. */
  total: number;
  /** Options found in the whole list, with counts. Groups with nothing to choose are empty. */
  options: {
    cat: Option[];
    brand: Option[];
    unit: Option<UnitKind>[];
    /** How many a tick would show; null when the tick would change nothing (hidden). */
    stock: number | null;
    organic: number | null;
    local: number | null;
  };
};

/**
 * Applies filters and sort to a list in its own order (ties keep that order).
 * Counts follow the usual rule: an option's count ignores its own group, so it
 * says what ticking it would give. Products without facts are left out.
 */
export function browseProducts<T extends { id: number }>(
  items: T[],
  factsById: ReadonlyMap<number, ProductFacts>,
  filters: Filters,
): Browse<T> {
  const known = items.flatMap((item) => {
    const facts = factsById.get(item.id);
    return facts ? [{ item, facts }] : [];
  });
  const matched = known.filter(({ facts }) => matches(facts, filters));
  if (filters.sort) {
    const sorter = SORTERS[filters.sort];
    matched.sort((a, b) => sorter(a.facts, b.facts)); // Array.sort is stable: ties keep the list's order.
  }

  const countBy = (group: Group, key: (facts: ProductFacts) => string | null): Option[] => {
    const counts = new Map<string, number>();
    for (const { facts } of known) {
      const value = key(facts);
      if (value !== null && !counts.has(value)) counts.set(value, 0);
    }
    for (const { facts } of known) {
      const value = key(facts);
      if (value !== null && matches(facts, filters, group)) counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    // One option alone filters nothing, unless it is ticked (so it can be unticked).
    const options = [...counts].map(([value, count]) => ({ value, count }));
    return options.length > 1 || options.some((o) => (filters[group] as string[]).includes(o.value)) ? options : [];
  };
  const countFlag = (group: 'stock' | 'organic' | 'local', test: (facts: ProductFacts) => boolean) => {
    const useful = filters[group] || (known.some(({ facts }) => test(facts)) && !known.every(({ facts }) => test(facts)));
    return useful ? known.filter(({ facts }) => test(facts) && matches(facts, filters, group)).length : null;
  };

  return {
    shown: matched.slice(0, filters.show).map(({ item }) => item),
    total: matched.length,
    options: {
      cat: countBy('cat', (facts) => facts.categorySlug),
      brand: countBy('brand', (facts) => facts.brand),
      unit: countBy('unit', (facts) => facts.unit) as Option<UnitKind>[],
      stock: countFlag('stock', (facts) => facts.inStock),
      organic: countFlag('organic', (facts) => facts.isOrganic),
      local: countFlag('local', (facts) => facts.isLocal),
    },
  };
}
