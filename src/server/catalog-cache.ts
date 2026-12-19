import 'server-only';
import { cacheLife, cacheTag, revalidateTag, updateTag } from 'next/cache';
import { after } from 'next/server';
import type { Locale } from 'next-intl';
import {
  getCategory,
  getProduct,
  listCategories,
  listCategorySlugs,
  listProductFacts,
  listProductSlugs,
  listProductVocabulary,
  listShopProducts,
  searchProducts,
  suggestSearch,
} from './catalog';

// Cached versions of the catalog reads, for pages. Cached results are part of
// the prerendered pages, so the home, category and product pages are static
// HTML (fast on slow networks). The 'hours' profile refreshes them in the
// background at most hourly; admin changes refresh them at once with
// refreshCatalog().

/** Cache tag on all catalog data. */
export const CATALOG_TAG = 'catalog';

/**
 * How long a page render may take. Next.js dates a cached page from when it is
 * saved, not from when its render started: a render that read the catalog just
 * before a change but saves its page just after it would count as fresh, and
 * show the old catalog for up to an hour (e.g. a shopper's link prefetch while
 * the owner uploads a photo).
 */
const SLOW_RENDER_MS = 15_000;

/**
 * After an admin change to the catalog: refresh the shop's cached catalog now
 * (updateTag in a Server Action, revalidateTag in a route handler), and once
 * more when any render that started before the change has finished.
 */
export function refreshCatalog(from: 'action' | 'route'): void {
  if (from === 'action') updateTag(CATALOG_TAG);
  else revalidateTag(CATALOG_TAG, { expire: 0 });
  after(async () => {
    await new Promise((resolve) => setTimeout(resolve, SLOW_RENDER_MS));
    revalidateTag(CATALOG_TAG, { expire: 0 });
  });
}

export async function getCachedCategories(locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return listCategories({}, { locale });
}

export async function getCachedCategory(slug: string, locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return getCategory({ slug }, { locale });
}

export async function getCachedProduct(slug: string, locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return getProduct({ slug }, { locale });
}

/** `query` should already be trimmed; equal queries share one cache entry. */
export async function getCachedSearchResults(query: string, locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return searchProducts({ query }, { locale });
}

export async function getCachedCategorySlugs() {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return listCategorySlugs();
}

export async function getCachedProductSlugs() {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return listProductSlugs();
}

export async function getCachedProductVocabulary(locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return listProductVocabulary({}, { locale });
}

/** `query` should already be normalized (search words joined by spaces), so variants share one entry. */
export async function getCachedSuggestions(query: string, locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return suggestSearch({ query }, { locale });
}

/** Every product on sale, as cards (the all-products and category pages filter these). */
export async function getCachedShopProducts(locale: Locale) {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return listShopProducts({}, { locale });
}

/** Filter facts and 30-day sales of every product on sale; sales refresh at most hourly. */
export async function getCachedProductFacts() {
  'use cache';
  cacheLife('hours');
  cacheTag(CATALOG_TAG);
  return listProductFacts();
}
