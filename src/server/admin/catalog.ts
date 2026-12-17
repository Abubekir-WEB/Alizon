import 'server-only';
import { and, asc, count, desc, eq, isNotNull, isNull, like, lte, ne, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { isUniqueViolation } from '@/db/connection-error';
import {
  adminUsers,
  categories,
  categoryTranslations,
  productImages,
  products,
  productTranslations,
  stockAdjustments,
} from '@/db/schema';
import {
  checkCategoryText,
  checkProductText,
  type ProductFieldErrors,
  type ProductFieldProblem,
  type ProductValues,
  parseStock,
  BRAND_MAX,
} from '@/lib/product-fields';
import { buildSearchText, searchTokens } from '@/lib/search-normalize';
import type { SizeUnit } from '@/lib/units';
import { type Tx, writeAudit } from '../audit';
import { type AdminContext, adminActor, authorize } from './auth';

// Products and categories for the admin (Milestone 4). Owners create, edit,
// hide, delete and restore them (catalog.manage); staff see products to
// change their stock (stock.adjust, ./stock.ts). Prices are integer santim,
// pack sizes are grams, millilitres, pieces or packs (src/lib/product-fields.ts
// reads what the admin typed). Deleting keeps the row (orders point at it) and
// its slug stays taken. Every change writes an audit entry in its
// transaction. Callers refresh the shop's cached catalog afterwards
// (updateTag(CATALOG_TAG) in Server Actions).

export type AdminCatalogContext = AdminContext & { locale?: Locale };

/** Stock at or below this is "low" on the dashboard and the product list. */
export const LOW_STOCK = 5;
const PAGE_SIZE = 50;
const LOCALES = ['en', 'am', 'om'] as const;
type CatalogLocale = (typeof LOCALES)[number];

const SHOW_VALUES = ['current', 'active', 'hidden', 'low', 'deleted'] as const;
export type ProductListShow = (typeof SHOW_VALUES)[number];

export type AdminProductRow = {
  id: number;
  slug: string;
  name: string;
  categoryName: string;
  sizeValue: number;
  sizeUnit: SizeUnit;
  priceSantim: number;
  oldPriceSantim: number | null;
  stockQuantity: number | null;
  isActive: boolean;
  deleted: boolean;
  imageKey: string | null;
};

export type AdminProductList = {
  show: ProductListShow;
  q: string;
  categoryId: number | null;
  page: number;
  pageCount: number;
  total: number;
  products: AdminProductRow[];
};

const text = z.string().catch('');
const listSchema = z.object({
  q: text.transform((q) => q.slice(0, 100).trim()),
  category: z.coerce.number().int().positive().nullable().catch(null),
  show: z.enum(SHOW_VALUES).catch('current'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  /** 50 on the list; the price and stock table shows up to 200 at once. */
  perPage: z.coerce.number().int().min(1).max(200).catch(PAGE_SIZE),
});

/** Address values (strings or missing) as the list's filters. */
export function parseProductListFilter(params: Record<string, string | string[] | undefined>) {
  return listSchema.parse({
    q: params.q,
    category: params.category || null,
    show: params.show,
    page: params.page ?? 1,
    perPage: PAGE_SIZE,
  });
}

/** Name in the admin's language, or English (every product and category has English). */
function localName(local: SQL | ReturnType<typeof sql>, fallback: SQL | ReturnType<typeof sql>) {
  return sql<string>`coalesce(${local}, ${fallback})`;
}

function showCondition(show: ProductListShow): SQL | undefined {
  switch (show) {
    case 'current':
      return isNull(products.deletedAt);
    case 'active':
      return and(isNull(products.deletedAt), eq(products.isActive, true));
    case 'hidden':
      return and(isNull(products.deletedAt), eq(products.isActive, false));
    case 'low':
      return and(isNull(products.deletedAt), isNotNull(products.stockQuantity), lte(products.stockQuantity, LOW_STOCK));
    case 'deleted':
      return isNotNull(products.deletedAt);
  }
}

/** Products for the admin's list: search (names in any language, aliases, slug), category, state; 50 a page. */
export async function listAdminProducts(input: unknown, context: AdminCatalogContext): Promise<AdminProductList> {
  await authorize(context, 'stock.adjust');
  const filter = listSchema.parse(input);
  const locale = context.locale ?? 'en';
  const words = searchTokens(filter.q);
  const slugQuery = filter.q.toLowerCase().replace(/[^a-z0-9-]/g, '');
  const search =
    filter.q && (words.length > 0 || slugQuery)
      ? or(
          words.length > 0 ? and(...words.map((word) => like(products.searchText, `%${word}%`))) : undefined,
          slugQuery ? like(products.slug, `%${slugQuery}%`) : undefined,
        )
      : undefined;
  const where = and(
    showCondition(filter.show),
    filter.category ? eq(products.categoryId, filter.category) : undefined,
    search,
  );

  const db = getDb();
  const local = alias(productTranslations, 'local_text');
  const english = alias(productTranslations, 'english_text');
  const categoryLocal = alias(categoryTranslations, 'category_local');
  const categoryEnglish = alias(categoryTranslations, 'category_english');
  const [{ total }] = await db.select({ total: count() }).from(products).where(where);
  const pageCount = Math.max(1, Math.ceil(total / filter.perPage));
  const page = Math.min(filter.page, pageCount);
  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      name: localName(sql`${local.name}`, sql`${english.name}`),
      categoryName: localName(sql`${categoryLocal.name}`, sql`${categoryEnglish.name}`),
      sizeValue: products.sizeValue,
      sizeUnit: products.sizeUnit,
      priceSantim: products.priceSantim,
      oldPriceSantim: products.oldPriceSantim,
      stockQuantity: products.stockQuantity,
      isActive: products.isActive,
      deletedAt: products.deletedAt,
      imageKey: products.imageKey,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(english, and(eq(english.productId, products.id), eq(english.locale, 'en')))
    .leftJoin(local, and(eq(local.productId, products.id), eq(local.locale, locale)))
    .innerJoin(categoryEnglish, and(eq(categoryEnglish.categoryId, categories.id), eq(categoryEnglish.locale, 'en')))
    .leftJoin(categoryLocal, and(eq(categoryLocal.categoryId, categories.id), eq(categoryLocal.locale, locale)))
    .where(where)
    .orderBy(
      ...(filter.show === 'low' ? [asc(products.stockQuantity)] : []),
      asc(categories.sortOrder),
      asc(products.sortOrder),
      asc(products.id),
    )
    .limit(filter.perPage)
    .offset((page - 1) * filter.perPage);
  return {
    ...filter,
    categoryId: filter.category,
    page,
    pageCount,
    total,
    products: rows.map(({ deletedAt, ...row }) => ({ ...row, deleted: deletedAt !== null })),
  };
}

export type CategoryOption = { id: number; name: string; isActive: boolean };

/** Categories that are not deleted, for the product form and the list's filter. */
export async function listCategoryOptions(_input: Record<string, never>, context: AdminCatalogContext): Promise<CategoryOption[]> {
  await authorize(context, 'stock.adjust');
  const locale = context.locale ?? 'en';
  const local = alias(categoryTranslations, 'local_text');
  const english = alias(categoryTranslations, 'english_text');
  return getDb()
    .select({
      id: categories.id,
      name: localName(sql`${local.name}`, sql`${english.name}`),
      isActive: categories.isActive,
    })
    .from(categories)
    .innerJoin(english, and(eq(english.categoryId, categories.id), eq(english.locale, 'en')))
    .leftJoin(local, and(eq(local.categoryId, categories.id), eq(local.locale, locale)))
    .where(isNull(categories.deletedAt))
    .orderBy(asc(categories.sortOrder), asc(categories.id));
}

export type TranslationText = { name: string; description: string | null; needsReview: boolean };

export type StockHistoryEntry = {
  at: string;
  change: number;
  quantityAfter: number;
  reason: string;
  note: string | null;
  adminName: string;
};

export type AdminProduct = {
  id: number;
  slug: string;
  categoryId: number;
  sizeValue: number;
  sizeUnit: SizeUnit;
  priceSantim: number;
  oldPriceSantim: number | null;
  stockQuantity: number | null;
  searchAliases: string;
  imageKey: string | null;
  /** Gallery photos after the main one, oldest first. */
  extraPhotos: { id: number; imageKey: string }[];
  brand: string | null;
  isOrganic: boolean;
  isLocal: boolean;
  sortOrder: number;
  isActive: boolean;
  deleted: boolean;
  translations: Partial<Record<CatalogLocale, TranslationText>>;
  /** Admin stock changes, newest first (orders change stock too; see the audit log). */
  stockHistory: StockHistoryEntry[];
};

const idSchema = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) });

/** One product with all its translations and its latest stock changes; null if there is none. */
export async function getAdminProduct(input: unknown, context: AdminCatalogContext): Promise<AdminProduct | null> {
  await authorize(context, 'stock.adjust');
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return null;
  const db = getDb();
  const [product] = await db.select().from(products).where(eq(products.id, parsed.data.id));
  if (!product) return null;
  const [translations, history, extraPhotos] = await Promise.all([
    db
      .select({
        locale: productTranslations.locale,
        name: productTranslations.name,
        description: productTranslations.description,
        needsReview: productTranslations.needsReview,
      })
      .from(productTranslations)
      .where(eq(productTranslations.productId, product.id)),
    db
      .select({
        at: stockAdjustments.createdAt,
        change: stockAdjustments.change,
        quantityAfter: stockAdjustments.quantityAfter,
        reason: stockAdjustments.reason,
        note: stockAdjustments.note,
        adminName: adminUsers.name,
      })
      .from(stockAdjustments)
      .innerJoin(adminUsers, eq(adminUsers.id, stockAdjustments.adminId))
      .where(eq(stockAdjustments.productId, product.id))
      .orderBy(desc(stockAdjustments.createdAt), desc(stockAdjustments.id))
      .limit(20),
    db
      .select({ id: productImages.id, imageKey: productImages.imageKey })
      .from(productImages)
      .where(eq(productImages.productId, product.id))
      .orderBy(asc(productImages.id)),
  ]);
  return {
    id: product.id,
    slug: product.slug,
    categoryId: product.categoryId,
    sizeValue: product.sizeValue,
    sizeUnit: product.sizeUnit,
    priceSantim: product.priceSantim,
    oldPriceSantim: product.oldPriceSantim,
    stockQuantity: product.stockQuantity,
    searchAliases: product.searchAliases,
    imageKey: product.imageKey,
    extraPhotos,
    brand: product.brand,
    isOrganic: product.isOrganic,
    isLocal: product.isLocal,
    sortOrder: product.sortOrder,
    isActive: product.isActive,
    deleted: product.deletedAt !== null,
    translations: Object.fromEntries(
      translations.map(({ locale, ...rest }) => [locale, rest]),
    ) as AdminProduct['translations'],
    stockHistory: history.map((entry) => ({ ...entry, at: entry.at.toISOString() })),
  };
}

export type ProductFormField = keyof ProductFieldErrors | 'category' | 'stock' | 'sortOrder' | 'brand';
export type ProductFormProblem = ProductFieldProblem | 'slug_taken' | 'category_missing';

export type SaveResult =
  | { status: 'saved'; id: number }
  | { status: 'invalid'; fieldErrors: Partial<Record<string, ProductFormProblem>> }
  | { status: 'not_found' };

const productInputSchema = z.object({
  id: z.string().optional(),
  categoryId: z.string(),
  slug: z.string(),
  nameEn: z.string(),
  nameAm: z.string(),
  nameOm: z.string(),
  descriptionEn: z.string(),
  descriptionAm: z.string(),
  descriptionOm: z.string(),
  sizeAmount: z.string(),
  unit: z.string(),
  price: z.string(),
  oldPrice: z.string(),
  aliases: z.string(),
  sortOrder: z.string(),
  /** Shop filters (Milestone 8.6); optional so older callers keep working. */
  brand: z.string().default(''),
  isOrganic: z.boolean().default(false),
  isLocal: z.boolean().default(false),
  isActive: z.boolean(),
  stockCounted: z.boolean(),
  /** Packs in stock: on a new product, or when an existing one starts being counted. */
  stock: z.string(),
  /** A native speaker checked this language's text. */
  reviewedAm: z.boolean(),
  reviewedOm: z.boolean(),
});
export type ProductInput = z.input<typeof productInputSchema>;

/** A sort position: blank is 0. */
function parseSortOrder(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return 0;
  return /^\d{1,5}$/.test(trimmed) ? Number(trimmed) : null;
}

/** What the audit log keeps about a product (no personal data). */
function productAuditView(
  product: Pick<
    typeof products.$inferSelect,
    | 'slug'
    | 'categoryId'
    | 'sizeValue'
    | 'sizeUnit'
    | 'priceSantim'
    | 'oldPriceSantim'
    | 'stockQuantity'
    | 'isActive'
    | 'imageKey'
    | 'sortOrder'
    | 'searchAliases'
    | 'brand'
    | 'isOrganic'
    | 'isLocal'
  > & { deletedAt?: Date | null },
  names?: ProductValues['names'],
) {
  return {
    slug: product.slug,
    categoryId: product.categoryId,
    sizeValue: product.sizeValue,
    sizeUnit: product.sizeUnit,
    priceSantim: product.priceSantim,
    oldPriceSantim: product.oldPriceSantim,
    stockQuantity: product.stockQuantity,
    isActive: product.isActive,
    deleted: product.deletedAt ? true : false,
    imageKey: product.imageKey,
    sortOrder: product.sortOrder,
    searchAliases: product.searchAliases,
    brand: product.brand,
    isOrganic: product.isOrganic,
    isLocal: product.isLocal,
    ...(names ? { names } : {}),
  };
}

/** Names of a product before a change, for the audit log. */
async function productNames(tx: Tx, productId: number): Promise<Record<string, string>> {
  const rows = await tx
    .select({ locale: productTranslations.locale, name: productTranslations.name })
    .from(productTranslations)
    .where(eq(productTranslations.productId, productId));
  return Object.fromEntries(rows.map((row) => [row.locale, row.name]));
}

/**
 * Writes a product's or category's translations: English always (the source
 * text, never "needs review"), Amharic and Afaan Oromoo when given (a missing
 * one is removed; the shop then shows English). needsReview stays true until
 * the admin says a native speaker checked the text.
 */
async function writeTranslations(
  tx: Tx,
  kind: 'product' | 'category',
  ownerId: number,
  names: ProductValues['names'],
  descriptions: ProductValues['descriptions'] | null,
  reviewed: { am: boolean; om: boolean },
): Promise<void> {
  for (const locale of LOCALES) {
    const name = names[locale];
    const needsReview = locale === 'en' ? false : !reviewed[locale];
    if (kind === 'product') {
      if (!name) {
        await tx
          .delete(productTranslations)
          .where(and(eq(productTranslations.productId, ownerId), eq(productTranslations.locale, locale)));
        continue;
      }
      const description = descriptions?.[locale] ?? null;
      await tx
        .insert(productTranslations)
        .values({ productId: ownerId, locale, name, description, needsReview })
        .onConflictDoUpdate({
          target: [productTranslations.productId, productTranslations.locale],
          set: { name, description, needsReview, updatedAt: new Date() },
        });
    } else {
      if (!name) {
        await tx
          .delete(categoryTranslations)
          .where(and(eq(categoryTranslations.categoryId, ownerId), eq(categoryTranslations.locale, locale)));
        continue;
      }
      await tx
        .insert(categoryTranslations)
        .values({ categoryId: ownerId, locale, name, needsReview })
        .onConflictDoUpdate({
          target: [categoryTranslations.categoryId, categoryTranslations.locale],
          set: { name, needsReview, updatedAt: new Date() },
        });
    }
  }
}

/**
 * A category that exists and is not deleted. Its row stays share-locked until
 * the transaction ends, so deleting it (setCategoryState) waits for this save.
 */
async function categoryExists(tx: Tx, categoryId: number): Promise<boolean> {
  const [row] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.id, categoryId), isNull(categories.deletedAt)))
    .for('share');
  return row !== undefined;
}

/**
 * Creates a product (no id) or changes one. Stock is set here only on a new
 * product or when an uncounted one starts being counted; otherwise stock
 * changes go through adjustStock() with a reason.
 */
export async function saveProduct(input: unknown, context: AdminCatalogContext): Promise<SaveResult> {
  const admin = await authorize(context, 'catalog.manage');
  const parsed = productInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { nameEn: 'required' } };
  const data = parsed.data;
  const id = data.id ? Number(data.id) : null;
  if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return { status: 'not_found' };

  const checked = checkProductText(data);
  const fieldErrors: Partial<Record<string, ProductFormProblem>> = checked.ok ? {} : { ...checked.fieldErrors };
  const categoryId = Number(data.categoryId);
  if (!data.categoryId || !Number.isSafeInteger(categoryId) || categoryId <= 0) fieldErrors.category = 'required';
  const sortOrder = parseSortOrder(data.sortOrder);
  if (sortOrder === null) fieldErrors.sortOrder = 'stock_invalid';
  // A stock number is needed when counting starts (new product, or counting switched on).
  const stockText = data.stock.trim();
  const stock = stockText ? parseStock(stockText) : null;
  if (stockText && stock === null) fieldErrors.stock = 'stock_invalid';
  // One space between words, so "Abebe  Foods" and "Abebe Foods" are one brand in the shop's filter.
  const brand = data.brand.trim().replace(/\s+/g, ' ') || null;
  if (brand && brand.length > BRAND_MAX) fieldErrors.brand = 'too_long';
  if (!checked.ok || Object.keys(fieldErrors).length > 0 || sortOrder === null) {
    return { status: 'invalid', fieldErrors };
  }
  const values = checked.values;
  const reviewed = { am: data.reviewedAm, om: data.reviewedOm };
  const searchText = buildSearchText([values.names.en, values.names.am, values.names.om, values.aliases]);
  const db = getDb();

  try {
    return await db.transaction(async (tx): Promise<SaveResult> => {
      if (!(await categoryExists(tx, categoryId))) {
        return { status: 'invalid', fieldErrors: { category: 'category_missing' } };
      }
      const [taken] = await tx
        .select({ id: products.id })
        .from(products)
        .where(and(eq(products.slug, values.slug), id === null ? undefined : ne(products.id, id)));
      if (taken) return { status: 'invalid', fieldErrors: { slug: 'slug_taken' } };

      const row = {
        slug: values.slug,
        categoryId,
        sizeValue: values.sizeValue,
        sizeUnit: values.sizeUnit,
        priceSantim: values.priceSantim,
        oldPriceSantim: values.oldPriceSantim,
        searchAliases: values.aliases,
        searchText,
        brand,
        isOrganic: data.isOrganic,
        isLocal: data.isLocal,
        sortOrder,
        isActive: data.isActive,
      };

      if (id === null) {
        if (data.stockCounted && stock === null) return { status: 'invalid', fieldErrors: { stock: 'required' } };
        const stockQuantity = data.stockCounted ? stock : null;
        const [created] = await tx
          .insert(products)
          .values({ ...row, stockQuantity })
          .returning({ id: products.id });
        await writeTranslations(tx, 'product', created.id, values.names, values.descriptions, reviewed);
        await writeAudit(tx, [
          {
            ...adminActor(admin),
            action: 'product.created',
            entityType: 'product',
            entityId: String(created.id),
            before: null,
            after: productAuditView({ ...row, stockQuantity, imageKey: null }, values.names),
          },
        ]);
        return { status: 'saved', id: created.id };
      }

      const [before] = await tx.select().from(products).where(eq(products.id, id)).for('update');
      if (!before || before.deletedAt) return { status: 'not_found' };
      let stockQuantity = before.stockQuantity;
      if (!data.stockCounted) stockQuantity = null;
      else if (before.stockQuantity === null) {
        if (stock === null) return { status: 'invalid', fieldErrors: { stock: 'required' } };
        stockQuantity = stock;
      }
      const namesBefore = await productNames(tx, id);
      await tx
        .update(products)
        .set({ ...row, stockQuantity })
        .where(eq(products.id, id));
      await writeTranslations(tx, 'product', id, values.names, values.descriptions, reviewed);
      await writeAudit(tx, [
        {
          ...adminActor(admin),
          action: 'product.updated',
          entityType: 'product',
          entityId: String(id),
          before: { ...productAuditView(before), names: namesBefore },
          after: productAuditView({ ...before, ...row, stockQuantity }, values.names),
        },
      ]);
      return { status: 'saved', id };
    });
  } catch (error) {
    // Two admins saving the same new slug at once: the unique index decides.
    if (isUniqueViolation(error, 'products_slug_unique')) {
      return { status: 'invalid', fieldErrors: { slug: 'slug_taken' } };
    }
    throw error;
  }
}

export const STATE_ACTIONS = ['hide', 'show', 'delete', 'restore'] as const;
export type StateAction = (typeof STATE_ACTIONS)[number];

export type StateResult =
  | { status: 'done'; action: StateAction }
  | { status: 'not_found' }
  /** The action doesn't fit the current state (e.g. showing a deleted product). */
  | { status: 'not_allowed' }
  /** A category that still has products can't be deleted. */
  | { status: 'in_use' };

const stateSchema = z.object({ id: z.coerce.number().int().positive().max(2_147_483_647), action: z.enum(STATE_ACTIONS) });

/**
 * Hides or shows a product in the shop, deletes it (kept for orders, hidden
 * everywhere, its slug stays taken) or restores a deleted one (hidden until
 * shown again).
 */
export async function setProductState(input: unknown, context: AdminCatalogContext): Promise<StateResult> {
  const admin = await authorize(context, 'catalog.manage');
  const parsed = stateSchema.safeParse(input);
  if (!parsed.success) return { status: 'not_found' };
  const { id, action } = parsed.data;
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx): Promise<StateResult> => {
    const [before] = await tx.select().from(products).where(eq(products.id, id)).for('update');
    if (!before) return { status: 'not_found' };
    const deleted = before.deletedAt !== null;
    let change: Partial<typeof products.$inferInsert>;
    if (action === 'restore') {
      if (!deleted) return { status: 'not_allowed' };
      change = { deletedAt: null, isActive: false };
    } else if (deleted) return { status: 'not_allowed' };
    else if (action === 'delete') change = { deletedAt: now, isActive: false };
    else if (action === 'show') {
      if (!(await categoryExists(tx, before.categoryId))) return { status: 'not_allowed' };
      change = { isActive: true };
    } else change = { isActive: false };
    await tx.update(products).set(change).where(eq(products.id, id));
    const after = { ...before, ...change };
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: `product.${action === 'hide' ? 'hidden' : action === 'show' ? 'shown' : `${action}d`}`,
        entityType: 'product',
        entityId: String(id),
        before: { isActive: before.isActive, deleted },
        after: { isActive: after.isActive, deleted: after.deletedAt !== null },
      },
    ]);
    return { status: 'done', action };
  });
}

// --- Categories ---

export type AdminCategory = {
  id: number;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  deleted: boolean;
  /** Products that are not deleted. */
  productCount: number;
  translations: Partial<Record<CatalogLocale, { name: string; needsReview: boolean }>>;
};

/** All categories, deleted ones last. */
export async function listAdminCategories(_input: Record<string, never>, context: AdminCatalogContext): Promise<AdminCategory[]> {
  await authorize(context, 'catalog.manage');
  const db = getDb();
  const counts = db
    .select({ categoryId: products.categoryId, productCount: count().as('product_count') })
    .from(products)
    .where(isNull(products.deletedAt))
    .groupBy(products.categoryId)
    .as('counts');
  const [rows, translations] = await Promise.all([
    db
      .select({
        id: categories.id,
        slug: categories.slug,
        sortOrder: categories.sortOrder,
        isActive: categories.isActive,
        deletedAt: categories.deletedAt,
        productCount: sql<number>`coalesce(${counts.productCount}, 0)`.mapWith(Number),
      })
      .from(categories)
      .leftJoin(counts, eq(counts.categoryId, categories.id))
      .orderBy(sql`${categories.deletedAt} IS NOT NULL`, asc(categories.sortOrder), asc(categories.id)),
    db
      .select({
        categoryId: categoryTranslations.categoryId,
        locale: categoryTranslations.locale,
        name: categoryTranslations.name,
        needsReview: categoryTranslations.needsReview,
      })
      .from(categoryTranslations),
  ]);
  return rows.map(({ deletedAt, ...row }) => ({
    ...row,
    deleted: deletedAt !== null,
    translations: Object.fromEntries(
      translations
        .filter((t) => t.categoryId === row.id)
        .map((t) => [t.locale, { name: t.name, needsReview: t.needsReview }]),
    ),
  }));
}

const categoryInputSchema = z.object({
  id: z.string().optional(),
  slug: z.string(),
  nameEn: z.string(),
  nameAm: z.string(),
  nameOm: z.string(),
  sortOrder: z.string(),
  isActive: z.boolean(),
  reviewedAm: z.boolean(),
  reviewedOm: z.boolean(),
});
export type CategoryInput = z.input<typeof categoryInputSchema>;

/** Creates a category (no id) or changes its names, slug, position or visibility. */
export async function saveCategory(input: unknown, context: AdminCatalogContext): Promise<SaveResult> {
  const admin = await authorize(context, 'catalog.manage');
  const parsed = categoryInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: { nameEn: 'required' } };
  const data = parsed.data;
  const id = data.id ? Number(data.id) : null;
  if (id !== null && (!Number.isSafeInteger(id) || id <= 0)) return { status: 'not_found' };
  const checked = checkCategoryText(data);
  const sortOrder = parseSortOrder(data.sortOrder);
  const fieldErrors: Partial<Record<string, ProductFormProblem>> = checked.ok ? {} : { ...checked.fieldErrors };
  if (sortOrder === null) fieldErrors.sortOrder = 'stock_invalid';
  if (!checked.ok || sortOrder === null) return { status: 'invalid', fieldErrors };
  const { slug, names } = checked.values;
  const reviewed = { am: data.reviewedAm, om: data.reviewedOm };

  try {
    return await getDb().transaction(async (tx): Promise<SaveResult> => {
      const [taken] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.slug, slug), id === null ? undefined : ne(categories.id, id)));
      if (taken) return { status: 'invalid', fieldErrors: { slug: 'slug_taken' } };
      const row = { slug, sortOrder, isActive: data.isActive };
      if (id === null) {
        const [created] = await tx.insert(categories).values(row).returning({ id: categories.id });
        await writeTranslations(tx, 'category', created.id, names, null, reviewed);
        await writeAudit(tx, [
          {
            ...adminActor(admin),
            action: 'category.created',
            entityType: 'category',
            entityId: String(created.id),
            before: null,
            after: { ...row, names },
          },
        ]);
        return { status: 'saved', id: created.id };
      }
      const [before] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
      if (!before || before.deletedAt) return { status: 'not_found' };
      const namesBefore = await tx
        .select({ locale: categoryTranslations.locale, name: categoryTranslations.name })
        .from(categoryTranslations)
        .where(eq(categoryTranslations.categoryId, id));
      await tx.update(categories).set(row).where(eq(categories.id, id));
      await writeTranslations(tx, 'category', id, names, null, reviewed);
      await writeAudit(tx, [
        {
          ...adminActor(admin),
          action: 'category.updated',
          entityType: 'category',
          entityId: String(id),
          before: {
            slug: before.slug,
            sortOrder: before.sortOrder,
            isActive: before.isActive,
            names: Object.fromEntries(namesBefore.map((n) => [n.locale, n.name])),
          },
          after: { ...row, names },
        },
      ]);
      return { status: 'saved', id };
    });
  } catch (error) {
    if (isUniqueViolation(error, 'categories_slug_unique')) {
      return { status: 'invalid', fieldErrors: { slug: 'slug_taken' } };
    }
    throw error;
  }
}

/**
 * Hides, shows, deletes or restores a category. A category with products that
 * are not deleted can't be deleted (move or delete them first).
 */
export async function setCategoryState(input: unknown, context: AdminCatalogContext): Promise<StateResult> {
  const admin = await authorize(context, 'catalog.manage');
  const parsed = stateSchema.safeParse(input);
  if (!parsed.success) return { status: 'not_found' };
  const { id, action } = parsed.data;
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx): Promise<StateResult> => {
    const [before] = await tx.select().from(categories).where(eq(categories.id, id)).for('update');
    if (!before) return { status: 'not_found' };
    const deleted = before.deletedAt !== null;
    let change: Partial<typeof categories.$inferInsert>;
    if (action === 'restore') {
      if (!deleted) return { status: 'not_allowed' };
      change = { deletedAt: null, isActive: false };
    } else if (deleted) return { status: 'not_allowed' };
    else if (action === 'delete') {
      // Saving a product into this category share-locks its row (categoryExists),
      // so no product can join it between this count and the delete.
      const [{ inUse }] = await tx
        .select({ inUse: count() })
        .from(products)
        .where(and(eq(products.categoryId, id), isNull(products.deletedAt)));
      if (inUse > 0) return { status: 'in_use' };
      change = { deletedAt: now, isActive: false };
    } else change = { isActive: action === 'show' };
    await tx.update(categories).set(change).where(eq(categories.id, id));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: `category.${action === 'hide' ? 'hidden' : action === 'show' ? 'shown' : `${action}d`}`,
        entityType: 'category',
        entityId: String(id),
        before: { isActive: before.isActive, deleted },
        after: { isActive: change.isActive ?? before.isActive, deleted: 'deletedAt' in change ? change.deletedAt !== null : deleted },
      },
    ]);
    return { status: 'done', action };
  });
}
