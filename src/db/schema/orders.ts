import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { MAX_LINE_QUANTITY } from '../../lib/cart-cookie.ts';
import { ORDER_FIELD_LIMITS } from '../../lib/order-fields.ts';
import { ORDER_NUMBER_PATTERN } from '../../lib/order-number.ts';
import { ETHIOPIAN_MOBILE_PATTERN } from '../../lib/phone.ts';
import { adminUsers } from './admin.ts';
import { products } from './catalog.ts';
import { timestamps } from './columns.ts';
import { deliverySlots, deliveryZones } from './delivery.ts';
import { localeEnum, sizeUnitEnum } from './enums.ts';

// Orders (Milestone 2): guests order without an account. An order keeps copies
// of product names, sizes and prices as they were when it was placed, so later
// catalog changes never change it. Money is integer santim; orders are never
// deleted (cancelled ones keep their row). Milestone 3 adds the delivery area
// and time slot, with copies of the area's name and the slot's times.

/**
 * Orders are created `pending_payment`, then move on only through the allowed
 * transitions in src/lib/order-status.ts (Milestone 4): paid, packing, out for
 * delivery, delivered; or cancelled. `expired`: not paid in time
 * (expires_at), so its slot place and stock were released (src/server/order-expiry.ts).
 * `awaiting_delivery_payment` (Milestone 5): a cash-on-delivery order, placed
 * and waiting to be packed; its cash is collected at the door.
 * New values go at the end: Postgres adds enum values, it doesn't reorder them.
 */
export const orderStatusEnum = pgEnum('order_status', [
  'pending_payment',
  'paid',
  'cancelled',
  'expired',
  'packing',
  'out_for_delivery',
  'delivered',
  'awaiting_delivery_payment',
]);

/**
 * How the customer pays (Milestone 5, see ./payments.ts): `bank_transfer`
 * is confirmed by an admin (bank_transfer_payments); `chapa` orders become
 * paid only through a verified Chapa payment; `cash_on_delivery` is collected
 * by the rider and marked by an admin (CLAUDE.md "Payments and order status").
 */
export const paymentMethodEnum = pgEnum('payment_method', ['bank_transfer', 'chapa', 'cash_on_delivery']);

const { name, address, landmark, notes } = ORDER_FIELD_LIMITS;

export const orders = pgTable(
  'orders',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /** Short, random and not sequential, e.g. 7KQ4M2XP (shown as 7KQ4-M2XP). */
    number: text('number').notNull().unique(),
    status: orderStatusEnum('status').notNull().default('pending_payment'),
    /** The language the customer ordered in (names in order_items are in it). */
    locale: localeEnum('locale').notNull(),
    customerName: text('customer_name').notNull(),
    /** Ethiopian mobile number in international form: +2519XXXXXXXX or +2517XXXXXXXX. */
    customerPhone: text('customer_phone').notNull(),
    /** Neighborhood (kebele) and directions. */
    deliveryAddress: text('delivery_address').notNull(),
    deliveryLandmark: text('delivery_landmark').notNull(),
    notes: text('notes'),
    subtotalSantim: bigint('subtotal_santim', { mode: 'number' }).notNull(),
    /** The delivery area's fee when the order was placed (Milestone 2 orders: the flat fee). */
    deliveryFeeSantim: bigint('delivery_fee_santim', { mode: 'number' }).notNull(),
    totalSantim: bigint('total_santim', { mode: 'number' }).notNull(),
    paymentMethod: paymentMethodEnum('payment_method').notNull().default('bank_transfer'),
    /**
     * Random key of the checkout page that placed the order: the same key twice
     * (double tap, retry after a lost response) returns this order, not a new one.
     */
    checkoutKey: uuid('checkout_key').notNull().unique(),
    // Delivery (Milestone 3). All empty only for orders placed before it.
    deliveryZoneId: integer('delivery_zone_id').references(() => deliveryZones.id, { onDelete: 'restrict' }),
    deliverySlotId: integer('delivery_slot_id').references(() => deliverySlots.id, { onDelete: 'restrict' }),
    /** The area's name in the order's language when it was placed. */
    deliveryZoneName: text('delivery_zone_name'),
    /** English area name for staff, whatever language the customer used. */
    deliveryZoneNameEn: text('delivery_zone_name_en'),
    /** The slot's times when the order was placed (UTC). */
    deliveryStartsAt: timestamp('delivery_starts_at', { withTimezone: true }),
    deliveryEndsAt: timestamp('delivery_ends_at', { withTimezone: true }),
    /**
     * When an unpaid order stops holding its slot place and stock; empty:
     * never. Set from ORDER_PAYMENT_WINDOW_MINUTES when the order is placed.
     */
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check('orders_number_format', sql`${t.number} ~ ${sql.raw(`'${ORDER_NUMBER_PATTERN}'`)}`),
    check('orders_customer_phone_format', sql`${t.customerPhone} ~ ${sql.raw(`'${ETHIOPIAN_MOBILE_PATTERN}'`)}`),
    check(
      'orders_customer_name_length',
      sql`char_length(${t.customerName}) BETWEEN ${sql.raw(String(name.min))} AND ${sql.raw(String(name.max))}`,
    ),
    check(
      'orders_delivery_address_length',
      sql`char_length(${t.deliveryAddress}) BETWEEN ${sql.raw(String(address.min))} AND ${sql.raw(String(address.max))}`,
    ),
    check(
      'orders_delivery_landmark_length',
      sql`char_length(${t.deliveryLandmark}) BETWEEN ${sql.raw(String(landmark.min))} AND ${sql.raw(String(landmark.max))}`,
    ),
    check('orders_notes_length', sql`${t.notes} IS NULL OR char_length(${t.notes}) <= ${sql.raw(String(notes.max))}`),
    check('orders_money_not_negative', sql`${t.subtotalSantim} >= 0 AND ${t.deliveryFeeSantim} >= 0`),
    check('orders_total_is_subtotal_plus_fee', sql`${t.totalSantim} = ${t.subtotalSantim} + ${t.deliveryFeeSantim}`),
    // The six delivery columns are all set, or (before Milestone 3) all empty.
    check(
      'orders_delivery_all_or_none',
      sql`num_nulls(${t.deliveryZoneId}, ${t.deliverySlotId}, ${t.deliveryZoneName}, ${t.deliveryZoneNameEn}, ${t.deliveryStartsAt}, ${t.deliveryEndsAt}) IN (0, 6)`,
    ),
    check(
      'orders_delivery_ends_after_start',
      sql`${t.deliveryEndsAt} IS NULL OR ${t.deliveryEndsAt} > ${t.deliveryStartsAt}`,
    ),
    // Order lookup and per-phone limits; the admin's order list later.
    index('orders_customer_phone_idx').on(t.customerPhone, t.createdAt),
    index('orders_status_idx').on(t.status, t.createdAt),
    // Counting the orders that hold a slot's places.
    index('orders_delivery_slot_idx').on(t.deliverySlotId, t.status),
    // The expiry job's search for unpaid orders past their time (waiting for
    // payment, or a cash order still to be confirmed by phone).
    index('orders_expires_at_idx')
      .on(t.expiresAt)
      .where(sql`${t.expiresAt} IS NOT NULL`),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    /** Products are deactivated, never deleted, so an ordered product always exists. */
    productId: integer('product_id')
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    /** Name in the order's language when it was placed. */
    productName: text('product_name').notNull(),
    /** English name for staff, whatever language the customer used. */
    productNameEn: text('product_name_en').notNull(),
    sizeValue: integer('size_value').notNull(),
    sizeUnit: sizeUnitEnum('size_unit').notNull(),
    unitPriceSantim: integer('unit_price_santim').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotalSantim: bigint('line_total_santim', { mode: 'number' }).notNull(),
    /**
     * The order took these packs from counted stock, so releasing the order
     * (expired, cancelled) puts them back. False when stock was not counted.
     */
    takenFromStock: boolean('taken_from_stock').notNull().default(false),
    /** The shopper's choice if it runs out: replace with something similar (true) or refund (false). */
    replaceIfOut: boolean('replace_if_out').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.productId] }),
    check('order_items_unit_price_positive', sql`${t.unitPriceSantim} > 0`),
    check('order_items_quantity_range', sql`${t.quantity} BETWEEN 1 AND ${sql.raw(String(MAX_LINE_QUANTITY))}`),
    check('order_items_line_total', sql`${t.lineTotalSantim} = ${t.unitPriceSantim}::bigint * ${t.quantity}`),
    index('order_items_product_id_idx').on(t.productId),
  ],
);

/**
 * A bank transfer an admin confirmed (CLAUDE.md "Payments and order status"):
 * the only way, besides a verified Chapa webhook, for an order to become paid.
 * One per order; who confirmed it, when, the bank's reference and the amount
 * received. The amount must be the order's total (src/server/admin/orders.ts).
 */
export const bankTransferPayments = pgTable(
  'bank_transfer_payments',
  {
    orderId: bigint('order_id', { mode: 'number' })
      .primaryKey()
      .references(() => orders.id, { onDelete: 'restrict' }),
    amountSantim: bigint('amount_santim', { mode: 'number' }).notNull(),
    /**
     * The bank's reference (transaction) number from the receipt, without
     * spaces and in capitals. One receipt pays one order: a reference used
     * before is refused.
     */
    bankReference: text('bank_reference').notNull(),
    note: text('note'),
    confirmedBy: integer('confirmed_by')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'restrict' }),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('bank_transfer_payments_amount_positive', sql`${t.amountSantim} > 0`),
    check('bank_transfer_payments_reference_length', sql`char_length(trim(${t.bankReference})) BETWEEN 3 AND 64`),
    check('bank_transfer_payments_note_length', sql`${t.note} IS NULL OR char_length(${t.note}) <= 500`),
    uniqueIndex('bank_transfer_payments_reference_unique').on(t.bankReference),
  ],
);
