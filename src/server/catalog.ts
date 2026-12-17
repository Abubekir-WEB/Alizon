import 'server-only';
import { type AnyColumn, and, asc, count, desc, eq, gt, inArray, isNull, like, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import {
  categories,
  categoryTranslations,
  orderItems,
  orders,
  productImages,
  products,
  productTranslations,
} from '@/db/schema';
import { routing } from '@/i18n/routing';
import { type ProductFacts, unitKind } from '@/lib/product-filters';
import { buildSearchText, searchTokens } from '@/lib/search-normalize';
import type { SizeUnit } from '@/lib/units';

// Catalog reads: categories, products and search. Like every function in
// src/server/, each takes one validated input object plus an explicit context
// and returns plain, serializable data, so pages and (later) the voice
// assistant's tools can call the same code. Pages use the cached wrappers in
// ./catalog-cache.ts.

export type CatalogContext = { locale: Locale };

/** What a product card shows (DESIGN.md §4). */
export type ProductCard = {
  /** For "Add to cart". */
  id: number;
  slug: string;
  name: string;
  sizeValue: number;
  sizeUnit: SizeUnit;
  priceSantim: number;
  oldPriceSantim: number | null;
  inStock: boolean;
  /** Photo key (src/lib/image-url.ts), or null for the placeholder picture. */
  imageKey: string | null;
};

export type CategoryTile = { slug: string; name: string; productCount: number };

export type CategoryWithProducts = { slug: string; name: string; products: ProductCard[] };

export type ProductDetails = ProductCard & {
  description: string | null;
  category: { slug: string; name: string };
  /** Gallery photo keys after the main one (`imageKey`), oldest first; empty without a main photo. */
  extraImageKeys: string[];
};

/** `closeMatches`: nothing had every word, so these are products with a similar spelling (a typo). */
export type SearchResults = { query: string; products: ProductCard[]; closeMatches: boolean };

const contextSchema = z.object({ locale: z.enum(routing.locales) });
const slugSchema = z
  .string()
  .max(100)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const slugInputSchema = z.object({ slug: z.string() });
const searchInputSchema = z.object({
  // Never rejected for length: long input is cut, then normalized into words.
  query: z.string().transform((query) => query.slice(0, 100).trim()),
});

const FALLBACK_LOCALE = routing.defaultLocale; // English: every row has it
const MAX_LIST = 200;
const MAX_SEARCH_RESULTS = 50;
// A typed word this long may match a similar one (pg_trgm word_similarity, 0 to 1): "tomatoe", "bannana".
// Shorter words have too few letter triples to compare.
const SIMILAR_WORD_LENGTH = 4;
const SIMILARITY = 0.5;

/** Text in the shopper's language, or English when that translation is missing. */
function translated<T>(local: AnyColumn, fallback: AnyColumn): SQL<T> {
  return sql<T>`coalesce(${local}, ${fallback})`;
}

function toProductCard(row: Omit<ProductCard, 'inStock'> & { stockQuantity: number | null }): ProductCard {
  const { stockQuantity, ...card } = row;
  // NULL stock = not counted (fresh produce): always shown as available.
  return { ...card, inStock: stockQuantity === null || stockQuantity > 0 };
}

async function selectProductCards(locale: Locale, where: SQL | undefined, limit: number, rankFirst?: SQL) {
  const local = alias(productTranslations, 'local_text');
  const fallback = alias(productTranslations, 'fallback_text');
  const rows = await getDb()
    .select({
      id: products.id,
      slug: products.slug,
      name: translated<string>(local.name, fallback.name),
      sizeValue: products.sizeValue,
      sizeUnit: products.sizeUnit,
      priceSantim: products.priceSantim,
      oldPriceSantim: products.oldPriceSantim,
      stockQuantity: products.stockQuantity,
      imageKey: products.imageKey,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(fallback, and(eq(fallback.productId, products.id), eq(fallback.locale, FALLBACK_LOCALE)))
    .leftJoin(local, and(eq(local.productId, products.id), eq(local.locale, locale)))
    .where(and(eq(products.isActive, true), eq(categories.isActive, true), where))
    .orderBy(...(rankFirst ? [rankFirst] : []), asc(categories.sortOrder), asc(products.sortOrder), asc(products.id))
    .limit(limit);
  return rows.map(toProductCard);
}

/** Top-level categories that have at least one product, in display order. */
export async function listCategories(input: Record<string, never>, context: CatalogContext): Promise<CategoryTile[]> {
  z.object({}).parse(input);
  const { locale } = contextSchema.parse(context);
  const db = getDb();
  const local = alias(categoryTranslations, 'local_text');
  const fallback = alias(categoryTranslations, 'fallback_text');
  const counts = db
    .select({ categoryId: products.categoryId, productCount: count().as('product_count') })
    .from(products)
    .where(eq(products.isActive, true))
    .groupBy(products.categoryId)
    .as('counts');

  return db
    .select({
      slug: categories.slug,
      name: translated<string>(local.name, fallback.name),
      productCount: sql<number>`${counts.productCount}`.mapWith(Number),
    })
    .from(categories)
    .innerJoin(counts, eq(counts.categoryId, categories.id))
    .innerJoin(fallback, and(eq(fallback.categoryId, categories.id), eq(fallback.locale, FALLBACK_LOCALE)))
    .leftJoin(local, and(eq(local.categoryId, categories.id), eq(local.locale, locale)))
    .where(and(eq(categories.isActive, true), isNull(categories.parentId)))
    .orderBy(asc(categories.sortOrder), asc(categories.id));
}

/** An active category and its active products, or null if there is none. */
export async function getCategory(
  input: { slug: string },
  context: CatalogContext,
): Promise<CategoryWithProducts | null> {
  const { locale } = contextSchema.parse(context);
  const slug = slugSchema.safeParse(slugInputSchema.parse(input).slug);
  if (!slug.success) return null;

  const local = alias(categoryTranslations, 'local_text');
  const fallback = alias(categoryTranslations, 'fallback_text');
  const [category] = await getDb()
    .select({ id: categories.id, slug: categories.slug, name: translated<string>(local.name, fallback.name) })
    .from(categories)
    .innerJoin(fallback, and(eq(fallback.categoryId, categories.id), eq(fallback.locale, FALLBACK_LOCALE)))
    .leftJoin(local, and(eq(local.categoryId, categories.id), eq(local.locale, locale)))
    .where(and(eq(categories.slug, slug.data), eq(categories.isActive, true)))
    .limit(1);
  if (!category) return null;

  const items = await selectProductCards(locale, eq(products.categoryId, category.id), MAX_LIST);
  return { slug: category.slug, name: category.name, products: items };
}

/** An active product in an active category, or null if there is none. */
export async function getProduct(input: { slug: string }, context: CatalogContext): Promise<ProductDetails | null> {
  const { locale } = contextSchema.parse(context);
  const slug = slugSchema.safeParse(slugInputSchema.parse(input).slug);
  if (!slug.success) return null;

  const local = alias(productTranslations, 'local_text');
  const fallback = alias(productTranslations, 'fallback_text');
  const categoryLocal = alias(categoryTranslations, 'category_local_text');
  const categoryFallback = alias(categoryTranslations, 'category_fallback_text');
  const [row] = await getDb()
    .select({
      id: products.id,
      slug: products.slug,
      name: translated<string>(local.name, fallback.name),
      description: translated<string | null>(local.description, fallback.description),
      sizeValue: products.sizeValue,
      sizeUnit: products.sizeUnit,
      priceSantim: products.priceSantim,
      oldPriceSantim: products.oldPriceSantim,
      stockQuantity: products.stockQuantity,
      imageKey: products.imageKey,
      categorySlug: categories.slug,
      categoryName: translated<string>(categoryLocal.name, categoryFallback.name),
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(fallback, and(eq(fallback.productId, products.id), eq(fallback.locale, FALLBACK_LOCALE)))
    .leftJoin(local, and(eq(local.productId, products.id), eq(local.locale, locale)))
    .innerJoin(
      categoryFallback,
      and(eq(categoryFallback.categoryId, categories.id), eq(categoryFallback.locale, FALLBACK_LOCALE)),
    )
    .leftJoin(categoryLocal, and(eq(categoryLocal.categoryId, categories.id), eq(categoryLocal.locale, locale)))
    .where(and(eq(products.slug, slug.data), eq(products.isActive, true), eq(categories.isActive, true)))
    .limit(1);
  if (!row) return null;

  const { categorySlug, categoryName, description, ...card } = row;
  const extras = card.imageKey
    ? await getDb()
        .select({ imageKey: productImages.imageKey })
        .from(productImages)
        .where(eq(productImages.productId, card.id))
        .orderBy(asc(productImages.id))
    : [];
  return {
    ...toProductCard(card),
    description,
    category: { slug: categorySlug, name: categoryName },
    extraImageKeys: extras.map((extra) => extra.imageKey),
  };
}

/**
 * Finds active products whose names (in any language, Amharic also in Latin
 * letters) or search aliases contain every word of the query. Spelling
 * variants are normalized first (src/lib/search-normalize.ts), so "ጤፍ", "teff"
 * and "tef" all work. A word found at the start of a word ranks first. When no
 * product has every word, words of 4+ letters may match a similar spelling
 * instead ("tomatoe"), and the result says so.
 */
export async function searchProducts(input: { query: string }, context: CatalogContext): Promise<SearchResults> {
  const { locale } = contextSchema.parse(context);
  const { query } = searchInputSchema.parse(input);
  const words = searchTokens(query);
  if (words.length === 0) return { query, products: [], closeMatches: false };

  // Normalized words contain only letters, digits and spaces: no LIKE wildcards. Values go in as parameters.
  const contains = (word: string) => like(products.searchText, `%${word}%`);
  const sum = (parts: SQL[]) => sql.join(parts, sql` + `);
  const startsWord = sum(words.map((word) => sql`(position(${` ${word}`} in ' ' || ${products.searchText}) > 0)::int`));
  const exact = await selectProductCards(locale, and(...words.map(contains)), MAX_SEARCH_RESULTS, desc(startsWord));
  const long = words.filter((word) => Array.from(word).length >= SIMILAR_WORD_LENGTH);
  if (exact.length > 0 || long.length === 0) return { query, products: exact, closeMatches: false };

  // shortcut: word_similarity() reads every product (no index); fine for a few thousand, use the <% operator past that.
  const similarity = (word: string) => sql`word_similarity(${word}, ${products.searchText})`;
  const close = words.map((word) => (long.includes(word) ? or(contains(word), sql`${similarity(word)} >= ${SIMILARITY}`) : contains(word)));
  const found = await selectProductCards(locale, and(...close), MAX_SEARCH_RESULTS, desc(sum(long.map(similarity))));
  return { query, products: found, closeMatches: found.length > 0 };
}

export type CategoryMatch = { slug: string; name: string };
export type Suggestions = { products: ProductCard[]; categories: CategoryMatch[]; closeMatches: boolean };

const MAX_SUGGESTED_PRODUCTS = 6;
const MAX_SUGGESTED_CATEGORIES = 3;

/**
 * Active categories whose name, in any language (Amharic also in Latin
 * letters), contains every word of the query; named in the shopper's language.
 */
export async function searchCategories(input: { query: string }, context: CatalogContext): Promise<CategoryMatch[]> {
  const { locale } = contextSchema.parse(context);
  const words = searchTokens(searchInputSchema.parse(input).query);
  if (words.length === 0) return [];
  // shortcut: matches in the app over every category (a few dozen); a search_text column if there are hundreds.
  const rows = await getDb()
    .select({ slug: categories.slug, locale: categoryTranslations.locale, name: categoryTranslations.name })
    .from(categories)
    .innerJoin(categoryTranslations, eq(categoryTranslations.categoryId, categories.id))
    .where(eq(categories.isActive, true))
    .orderBy(asc(categories.sortOrder), asc(categories.id));
  const bySlug = Map.groupBy(rows, (row) => row.slug);
  const found: CategoryMatch[] = [];
  for (const [slug, names] of bySlug) {
    const text = buildSearchText(names.map((row) => row.name));
    if (!words.every((word) => text.includes(word))) continue;
    const name = (names.find((row) => row.locale === locale) ?? names.find((row) => row.locale === FALLBACK_LOCALE) ?? names[0]).name;
    found.push({ slug, name });
  }
  return found;
}

/** Search-as-you-type: the first products and the matching categories. */
export async function suggestSearch(input: { query: string }, context: CatalogContext): Promise<Suggestions> {
  const [found, categoryMatches] = await Promise.all([searchProducts(input, context), searchCategories(input, context)]);
  return {
    products: found.products.slice(0, MAX_SUGGESTED_PRODUCTS),
    categories: categoryMatches.slice(0, MAX_SUGGESTED_CATEGORIES),
    closeMatches: found.closeMatches,
  };
}

// shortcut: the shop's whole list is filtered in the app (src/lib/product-filters.ts); fine for a
// couple of thousand products, move filters and paging into SQL past that.
const MAX_SHOP_PRODUCTS = 2000;
/** Orders that count as sold for "Best selling": paid, or cash collected on delivery. */
const SOLD_STATUSES = ['paid', 'packing', 'out_for_delivery', 'delivered'] as const;
const BEST_SELLER_DAYS = 30;

/** Every product on sale, as cards in the shop's order (category, then position). */
export async function listShopProducts(_input: Record<string, never>, context: CatalogContext): Promise<ProductCard[]> {
  const { locale } = contextSchema.parse(context);
  return selectProductCards(locale, undefined, MAX_SHOP_PRODUCTS);
}

/**
 * What the shop's filters and sorts need about every product on sale, in the
 * same order, with the packs sold in the last 30 days. No names: one list
 * serves every language.
 */
export async function listProductFacts(): Promise<ProductFacts[]> {
  const db = getDb();
  const sold = db
    .select({ productId: orderItems.productId, sold: sql<number>`sum(${orderItems.quantity})`.as('sold') })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        inArray(orders.status, [...SOLD_STATUSES]),
        gt(orders.createdAt, sql`now() - make_interval(days => ${BEST_SELLER_DAYS})`),
      ),
    )
    .groupBy(orderItems.productId)
    .as('sold');
  const rows = await db
    .select({
      id: products.id,
      categorySlug: categories.slug,
      brand: products.brand,
      priceSantim: products.priceSantim,
      stockQuantity: products.stockQuantity,
      isOrganic: products.isOrganic,
      isLocal: products.isLocal,
      sizeUnit: products.sizeUnit,
      createdAt: products.createdAt,
      sold: sql<number>`coalesce(${sold.sold}, 0)`.mapWith(Number),
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(sold, eq(sold.productId, products.id))
    .where(and(eq(products.isActive, true), eq(categories.isActive, true)))
    .orderBy(asc(categories.sortOrder), asc(products.sortOrder), asc(products.id))
    .limit(MAX_SHOP_PRODUCTS);
  return rows.map(({ stockQuantity, sizeUnit, createdAt, ...facts }) => ({
    ...facts,
    inStock: stockQuantity === null || stockQuantity > 0,
    unit: unitKind(sizeUnit),
    createdAt: createdAt.getTime(),
  }));
}

/** Slugs of active categories (for prerendering category pages). */
export async function listCategorySlugs(): Promise<string[]> {
  const rows = await getDb()
    .select({ slug: categories.slug })
    .from(categories)
    .where(eq(categories.isActive, true))
    .orderBy(asc(categories.sortOrder), asc(categories.id));
  return rows.map((row) => row.slug);
}

/** Slugs of active products in active categories (for prerendering product pages). */
export async function listProductSlugs(): Promise<string[]> {
  const rows = await getDb()
    .select({ slug: products.slug })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(and(eq(products.isActive, true), eq(categories.isActive, true)))
    .orderBy(asc(categories.sortOrder), asc(products.sortOrder), asc(products.id));
  return rows.map((row) => row.slug);
}

const MAX_VOCABULARY = 1000;

/**
 * Words for speech recognition (the voice assistant's product dictionary):
 * the names of products on sale in this language and in English, and their
 * other spellings ("Other names" in the admin product form). At most 1,000,
 * Gemini Transcribe's limit.
 */
export async function listProductVocabulary(_input: Record<string, never>, context: CatalogContext): Promise<string[]> {
  const { locale } = contextSchema.parse(context);
  const rows = await getDb()
    .select({ name: productTranslations.name, aliases: products.searchAliases })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(productTranslations, eq(productTranslations.productId, products.id))
    .where(
      and(
        eq(products.isActive, true),
        eq(categories.isActive, true),
        sql`${productTranslations.locale} in (${locale}, ${FALLBACK_LOCALE})`,
      ),
    )
    .orderBy(asc(products.sortOrder), asc(products.id));
  const words = rows.flatMap((row) => [row.name, ...row.aliases.split(',')]).map((word) => word.trim());
  return [...new Set(words.filter((word) => word.length > 1))].slice(0, MAX_VOCABULARY);
}
