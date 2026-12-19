import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';
import { SLUG_PATTERN } from './catalog.ts';
import { timestamps } from './columns.ts';
import { localeEnum } from './enums.ts';

// Delivery areas and time slots (Milestone 3). Each area has its own fee and
// minimum order (integer santim). Slots are made from a weekly template
// (src/server/delivery.ts, generateDeliverySlots) or added one by one; a slot
// serves one or more areas, and its capacity is shared by all of them. A slot
// has no "places taken" counter: the orders that hold a place are counted
// when an order is placed (src/server/checkout.ts), under a lock on the slot.

export const deliveryZones = pgTable(
  'delivery_zones',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    slug: text('slug').notNull().unique(),
    feeSantim: integer('fee_santim').notNull(),
    /** The items subtotal (delivery fee not included) must be at least this. */
    minimumOrderSantim: integer('minimum_order_santim').notNull(),
    /** Delivery is free when the items subtotal is at least this; null: never free. */
    freeDeliveryOverSantim: integer('free_delivery_over_santim'),
    /** Other spellings of the area's and its neighborhoods' names, e.g. "Mercato, Markaato". */
    searchAliases: text('search_aliases').notNull().default(''),
    /**
     * Names, neighborhoods and aliases in every language, normalized by
     * src/lib/search-normalize.ts. Rebuild it whenever one of them changes.
     */
    searchText: text('search_text').notNull().default(''),
    /** For staff only; never shown to shoppers. */
    notes: text('notes'),
    sortOrder: integer('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    check('delivery_zones_slug_format', sql`${t.slug} ~ ${sql.raw(`'${SLUG_PATTERN}'`)}`),
    check('delivery_zones_fee_not_negative', sql`${t.feeSantim} >= 0`),
    check('delivery_zones_minimum_not_negative', sql`${t.minimumOrderSantim} >= 0`),
    check('delivery_zones_free_delivery_not_negative', sql`${t.freeDeliveryOverSantim} >= 0`),
  ],
);

export const deliveryZoneTranslations = pgTable(
  'delivery_zone_translations',
  {
    zoneId: integer('zone_id')
      .notNull()
      .references(() => deliveryZones.id, { onDelete: 'cascade' }),
    locale: localeEnum('locale').notNull(),
    name: text('name').notNull(),
    /** The neighborhoods (kebeles) the area covers, as shoppers read them: "Merkato, Hermata, Mentina". */
    neighborhoods: text('neighborhoods').notNull().default(''),
    /** True until a native speaker approves the text. English is the source text. */
    needsReview: boolean('needs_review').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    primaryKey({ columns: [t.zoneId, t.locale] }),
    check('delivery_zone_translations_name_not_blank', sql`length(trim(${t.name})) > 0`),
  ],
);

/**
 * A weekly delivery time, e.g. "every Monday 09:00-11:00, 10 orders", in
 * Addis Ababa clock time. generateDeliverySlots() turns it into dated slots;
 * changing a template does not change slots made from it earlier.
 */
export const deliverySlotTemplates = pgTable(
  'delivery_slot_templates',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    /** ISO weekday in Addis Ababa: 1 = Monday ... 7 = Sunday. */
    weekday: smallint('weekday').notNull(),
    /** Minutes after midnight, Addis Ababa clock time: 540 = 09:00. */
    startMinute: smallint('start_minute').notNull(),
    endMinute: smallint('end_minute').notNull(),
    capacity: integer('capacity').notNull(),
    /** Orders close this many minutes before the slot starts. */
    cutoffMinutes: integer('cutoff_minutes').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    unique('delivery_slot_templates_time_unique').on(t.weekday, t.startMinute, t.endMinute),
    check('delivery_slot_templates_weekday_range', sql`${t.weekday} BETWEEN 1 AND 7`),
    check(
      'delivery_slot_templates_time_range',
      sql`0 <= ${t.startMinute} AND ${t.startMinute} < ${t.endMinute} AND ${t.endMinute} <= 1440`,
    ),
    check('delivery_slot_templates_capacity_positive', sql`${t.capacity} > 0`),
    check('delivery_slot_templates_cutoff_not_negative', sql`${t.cutoffMinutes} >= 0`),
  ],
);

export const deliverySlotTemplateZones = pgTable(
  'delivery_slot_template_zones',
  {
    templateId: integer('template_id')
      .notNull()
      .references(() => deliverySlotTemplates.id, { onDelete: 'cascade' }),
    zoneId: integer('zone_id')
      .notNull()
      .references(() => deliveryZones.id, { onDelete: 'restrict' }),
  },
  (t) => [
    primaryKey({ columns: [t.templateId, t.zoneId] }),
    index('delivery_slot_template_zones_zone_id_idx').on(t.zoneId),
  ],
);

export const deliverySlots = pgTable(
  'delivery_slots',
  {
    id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    /** Most orders the slot takes (0: none). Lowering it never cancels orders already placed. */
    capacity: integer('capacity').notNull(),
    /** Orders close this many minutes before `starts_at`. */
    cutoffMinutes: integer('cutoff_minutes').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    /** The template it was made from; empty for a slot added by hand. */
    templateId: integer('template_id').references(() => deliverySlotTemplates.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    // Making slots from the templates again adds nothing twice.
    unique('delivery_slots_template_starts_at_unique').on(t.templateId, t.startsAt),
    check('delivery_slots_ends_after_start', sql`${t.endsAt} > ${t.startsAt}`),
    check('delivery_slots_capacity_not_negative', sql`${t.capacity} >= 0`),
    check('delivery_slots_cutoff_not_negative', sql`${t.cutoffMinutes} >= 0`),
    index('delivery_slots_starts_at_idx').on(t.startsAt),
  ],
);

export const deliverySlotZones = pgTable(
  'delivery_slot_zones',
  {
    slotId: integer('slot_id')
      .notNull()
      .references(() => deliverySlots.id, { onDelete: 'cascade' }),
    zoneId: integer('zone_id')
      .notNull()
      .references(() => deliveryZones.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.slotId, t.zoneId] }), index('delivery_slot_zones_zone_id_idx').on(t.zoneId)],
);
