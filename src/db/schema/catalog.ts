import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { localeEnum, sizeUnitEnum } from './enums.ts';

// Catalog tables (Milestone 1). Rules: money is integer santim, times are
// timestamptz (UTC), rows are deactivated (`is_active`) instead of deleted,
// and foreign keys RESTRICT deletes except for translations (CASCADE).

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

// Lowercase words joined by single hyphens, e.g. "white-teff-1kg".
const SLUG_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

export const categories = pgTable(
  'categories',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    slug: text('slug').notNull().unique(),
    /** Optional parent for sub-categories (at most two levels, checked by the admin). */
    parentId: integer('parent_id').references((): AnyPgColumn => categories.id, { onDelete: 'restrict' }),
    imageKey: text('image_key'),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    check('categories_slug_format', sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`),
    check('categories_not_own_parent', sql`${t.parentId} <> ${t.id}`),
    index('categories_parent_id_idx').on(t.parentId),
  ],
);

export const categoryTranslations = pgTable(
  'category_translations',
  {
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    locale: localeEnum('locale').notNull(),
    name: text('name').notNull(),
    /** True until a native speaker approves the text. English is the source text. */
    needsReview: boolean('needs_review').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.categoryId, t.locale] }),
    check('category_translations_name_not_blank', sql`length(trim(${t.name})) > 0`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    slug: text('slug').notNull().unique(),
    categoryId: integer('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'restrict' }),
    /** Pack size in the base unit: grams, millilitres or pieces (1 kg = 1000). */
    sizeValue: integer('size_value').notNull(),
    sizeUnit: sizeUnitEnum('size_unit').notNull(),
    priceSantim: integer('price_santim').notNull(),
    /** Earlier price, shown struck through. Must be higher than the price. */
    oldPriceSantim: integer('old_price_santim'),
    /** Packs in stock; NULL means stock is not counted (e.g. fresh produce). */
    stockQuantity: integer('stock_quantity'),
    /** Extra search words in any language or spelling, e.g. "shinkurt, onion". */
    searchAliases: text('search_aliases').notNull().default(''),
    /**
     * All names and aliases, normalized by src/lib/search-normalize.ts.
     * Rebuild it whenever a name or alias changes.
     */
    searchText: text('search_text').notNull().default(''),
    imageKey: text('image_key'),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    check('products_slug_format', sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`),
    check('products_size_value_positive', sql`${t.sizeValue} > 0`),
    check('products_price_positive', sql`${t.priceSantim} > 0`),
    check(
      'products_old_price_above_price',
      sql`${t.oldPriceSantim} IS NULL OR ${t.oldPriceSantim} > ${t.priceSantim}`,
    ),
    check('products_stock_not_negative', sql`${t.stockQuantity} IS NULL OR ${t.stockQuantity} >= 0`),
    index('products_category_listing_idx').on(t.categoryId, t.isActive, t.sortOrder),
    // Trigram index (pg_trgm) so `search_text LIKE '%word%'` stays fast.
    index('products_search_text_trgm_idx').using('gin', t.searchText.op('gin_trgm_ops')),
  ],
);

export const productTranslations = pgTable(
  'product_translations',
  {
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    locale: localeEnum('locale').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    /** True until a native speaker approves the text. English is the source text. */
    needsReview: boolean('needs_review').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.productId, t.locale] }),
    check('product_translations_name_not_blank', sql`length(trim(${t.name})) > 0`),
  ],
);
