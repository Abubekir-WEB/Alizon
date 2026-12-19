import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.ts';
import { timestamps } from './columns.ts';
import { localeEnum, sizeUnitEnum } from './enums.ts';

// Catalog tables (Milestone 1). Rules: money is integer santim, times are
// timestamptz (UTC), rows are deactivated (`is_active`) instead of deleted,
// and foreign keys RESTRICT deletes except for translations (CASCADE).

// Lowercase words joined by single hyphens, e.g. "white-teff-1kg".
export const SLUG_PATTERN = '^[a-z0-9]+(-[a-z0-9]+)*$';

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
    /** Deleted by an admin (kept for history); hidden everywhere, restorable by the owner. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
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
    /** Brand as printed on the pack (not translated); NULL for loose produce. A shop filter (Milestone 8.6). */
    brand: text('brand'),
    /** Sold as organic. A shop filter. */
    isOrganic: boolean('is_organic').notNull().default(false),
    /** Grown or made in Ethiopia. A shop filter. */
    isLocal: boolean('is_local').notNull().default(false),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    /** Deleted by an admin (ordered products must keep existing); hidden everywhere, restorable by the owner. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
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

/** Why an admin changed a product's stock (orders change it too, see order_items.taken_from_stock). */
export const stockAdjustmentReasonEnum = pgEnum('stock_adjustment_reason', [
  'delivery_received',
  'damaged',
  'count_correction',
  'returned',
  'other',
]);

/**
 * Stock changes made by admins, with their reason (Milestone 4): the product's
 * stock history. Made under a lock on the product's row, so `quantity_before`
 * and `quantity_after` are exact; an audit log entry is written with each.
 */
export const stockAdjustments = pgTable(
  'stock_adjustments',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    /** Packs added (positive) or taken away (negative). */
    change: integer('change').notNull(),
    quantityBefore: integer('quantity_before').notNull(),
    quantityAfter: integer('quantity_after').notNull(),
    reason: stockAdjustmentReasonEnum('reason').notNull(),
    note: text('note'),
    adminId: integer('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('stock_adjustments_change_not_zero', sql`${t.change} <> 0`),
    check(
      'stock_adjustments_after',
      sql`${t.quantityAfter} = ${t.quantityBefore} + ${t.change} AND ${t.quantityAfter} >= 0`,
    ),
    check('stock_adjustments_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) <= 500`),
    index('stock_adjustments_product_idx').on(t.productId, t.createdAt),
  ],
);

/**
 * A product's extra photos (Milestone 8.6), shown after the main one
 * (`products.image_key`) in the product page's gallery. Removing one deletes
 * the row; the stored files are kept, as for the main photo.
 */
export const productImages = pgTable(
  'product_images',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    imageKey: text('image_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('product_images_product_idx').on(t.productId, t.id)],
);
