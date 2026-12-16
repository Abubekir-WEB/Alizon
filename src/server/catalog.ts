import 'server-only';
import { type AnyColumn, and, asc, count, eq, isNull, like, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { categories, categoryTranslations, products, productTranslations } from '@/db/schema';
import { routing } from '@/i18n/routing';
import { searchTokens } from '@/lib/search-normalize';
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
};

export type SearchResults = { query: string; products: ProductCard[] };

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

/** Text in the shopper's language, or English when that translation is missing. */
function translated<T>(local: AnyColumn, fallback: AnyColumn): SQL<T> {
  return sql<T>`coalesce(${local}, ${fallback})`;
}

function toProductCard(row: Omit<ProductCard, 'inStock'> & { stockQuantity: number | null }): ProductCard {
  const { stockQuantity, ...card } = row;
  // NULL stock = not counted (fresh produce): always shown as available.
  return { ...card, inStock: stockQuantity === null || stockQuantity > 0 };
}

async function selectProductCards(locale: Locale, where: SQL | undefined, limit: number) {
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
    .orderBy(asc(categories.sortOrder), asc(products.sortOrder), asc(products.id))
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
  return { ...toProductCard(card), description, category: { slug: categorySlug, name: categoryName } };
}

/**
 * Finds active products whose names (in any language) or search aliases
 * contain every word of the query. Spelling variants are normalized first
 * (src/lib/search-normalize.ts), so "ጤፍ", "teff" and "tef" all work.
 */
export async function searchProducts(input: { query: string }, context: CatalogContext): Promise<SearchResults> {
  const { locale } = contextSchema.parse(context);
  const { query } = searchInputSchema.parse(input);
  const words = searchTokens(query);
  if (words.length === 0) return { query, products: [] };

  // Normalized words contain only letters, digits and spaces: no LIKE wildcards.
  const matchesEveryWord = and(...words.map((word) => like(products.searchText, `%${word}%`)));
  return { query, products: await selectProductCards(locale, matchesEveryWord, MAX_SEARCH_RESULTS) };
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
