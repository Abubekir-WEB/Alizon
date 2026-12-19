import { sql } from 'drizzle-orm';
import { boolean, check, date, index, integer, pgEnum, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core';
import {
  BANNER_OCCASIONS,
  BANNER_OVERRIDES,
  BANNER_PLACEMENTS,
  BANNER_STATUSES,
  BANNER_THEMES,
} from '../../lib/banners.ts';
import { adminUsers } from './admin.ts';
import { categories, products } from './catalog.ts';
import { timestamps } from './columns.ts';
import { localeEnum } from './enums.ts';

// Seasonal banners (docs/seasonal-banners-plan.md). Staff draft, the owner
// approves; an approved banner shows in its place between starts_at and
// ends_at unless forced on or off. The occasion is only a label: no holiday
// date is written anywhere in the code. "Live" and "ended" are worked out
// from the clock (src/lib/banners.ts), never stored, so nothing has to flip
// them on time.

export const bannerOccasionEnum = pgEnum('banner_occasion', BANNER_OCCASIONS);
/** draft: not approved (also after an edit); scheduled: approved by the owner; archived: put away. */
export const bannerStatusEnum = pgEnum('banner_status', BANNER_STATUSES);
export const bannerOverrideEnum = pgEnum('banner_override', BANNER_OVERRIDES);
export const bannerPlacementEnum = pgEnum('banner_placement', BANNER_PLACEMENTS);
/** The heritage palette (globals.css): never the flag colors. */
export const bannerThemeEnum = pgEnum('banner_theme', BANNER_THEMES);

export const banners = pgTable(
  'banners',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    occasion: bannerOccasionEnum('occasion').notNull(),
    status: bannerStatusEnum('status').notNull().default('draft'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    override: bannerOverrideEnum('override').notNull().default('none'),
    placement: bannerPlacementEnum('placement').notNull(),
    /** 0–100; the highest showing banner of a place wins. */
    priority: integer('priority').notNull().default(0),
    theme: bannerThemeEnum('theme').notNull(),
    // The link: at most one of these (none: a banner without a button). A
    // removed category or product leaves the banner without its link.
    linkCategoryId: integer('link_category_id').references(() => categories.id, { onDelete: 'set null' }),
    linkProductId: integer('link_product_id').references(() => products.id, { onDelete: 'set null' }),
    /** A collection: the /products filter query, as filtersQuery() writes it ('' = all products). */
    linkQuery: text('link_query'),
    /** Key of the picture's WebP files (src/server/images), or none. */
    imageKey: text('image_key'),
    /** "Order before … for delivery by" this day (Addis Ababa), read from real delivery times. */
    deliverBy: date('deliver_by', { mode: 'string' }),
    /** The owner's note when sending a draft back. */
    reviewNote: text('review_note'),
    createdBy: integer('created_by')
      .notNull()
      .references(() => adminUsers.id),
    updatedBy: integer('updated_by')
      .notNull()
      .references(() => adminUsers.id),
    approvedBy: integer('approved_by').references(() => adminUsers.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('banners_placement_status_idx').on(t.placement, t.status),
    check('banners_ends_after_start', sql`${t.endsAt} > ${t.startsAt}`),
    check('banners_priority_range', sql`${t.priority} BETWEEN 0 AND 100`),
    check('banners_one_link', sql`num_nonnulls(${t.linkCategoryId}, ${t.linkProductId}, ${t.linkQuery}) <= 1`),
    check('banners_scheduled_is_approved', sql`${t.status} <> 'scheduled' OR (${t.approvedBy} IS NOT NULL AND ${t.approvedAt} IS NOT NULL)`),
    check('banners_review_note_length', sql`char_length(${t.reviewNote}) <= 300`),
  ],
);

export const bannerTranslations = pgTable(
  'banner_translations',
  {
    bannerId: integer('banner_id')
      .notNull()
      .references(() => banners.id, { onDelete: 'cascade' }),
    locale: localeEnum('locale').notNull(),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    buttonText: text('button_text'),
    /** Empty: the picture is decoration (alt=""). */
    imageAlt: text('image_alt'),
    /** True until a native speaker approves the text. English is the source text. */
    needsReview: boolean('needs_review').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.bannerId, t.locale] }),
    check('banner_translations_title_length', sql`char_length(trim(${t.title})) BETWEEN 1 AND 60`),
    check('banner_translations_subtitle_length', sql`char_length(${t.subtitle}) <= 120`),
    check('banner_translations_button_length', sql`char_length(${t.buttonText}) <= 24`),
    check('banner_translations_alt_length', sql`char_length(${t.imageAlt}) <= 120`),
  ],
);
