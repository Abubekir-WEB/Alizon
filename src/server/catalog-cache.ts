import 'server-only';
import { cacheLife, cacheTag } from 'next/cache';
import type { Locale } from 'next-intl';
import {
  getCategory,
  getProduct,
  listCategories,
  listCategorySlugs,
  listProductSlugs,
  listProductVocabulary,
  searchProducts,
  suggestSearch,
} from './catalog';

// Cached versions of the catalog reads, for pages. Cached results are part of
// the prerendered pages, so the home, category and product pages are static
// HTML (fast on slow networks). The 'hours' profile refreshes them in the
// background at most hourly; admin changes (Milestone 4) will call
// revalidateTag(CATALOG_TAG) to refresh them at once.

/** Cache tag on all catalog data. */
export const CATALOG_TAG = 'catalog';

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
