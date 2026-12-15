import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { adminUsers } from './admin.ts';
import { localeEnum } from './enums.ts';
import { orders } from './orders.ts';

// Milestone 6: tracking links, the notification outbox, the owner's message
// templates, staff comments on an order and the shop's contact settings.

/** What a message is about. New values go at the end. */
export const notificationEventEnum = pgEnum('notification_event', [
  'order_placed',
  'payment_received',
  'bank_transfer_confirmed',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'payment_needs_review',
  'tracking_link',
]);

/**
 * pending: waiting to be sent (or for its next try); sending: claimed by a
 * sender; ready: a manual channel, waiting for staff to send it by hand;
 * sent; failed: out of tries; skipped: nothing to send to (e.g. the staff
 * channel isn't set up).
 */
export const notificationStatusEnum = pgEnum('notification_status', [
  'pending',
  'sending',
  'ready',
  'sent',
  'failed',
  'skipped',
]);

export const notificationAudienceEnum = pgEnum('notification_audience', ['customer', 'staff']);

/**
 * Tracking links (/t/<token>): the token is the row id plus an HMAC of it with
 * APP_SECRET (src/server/tracking-links.ts), so no token is stored here.
 */
export const orderTrackingLinks = pgTable(
  'order_tracking_links',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    /** The admin who made it; null when made with the order. */
    createdBy: integer('created_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (t) => [index('order_tracking_links_order_idx').on(t.orderId)],
);

/**
 * The outbox: one row per message. It is written in the same transaction as
 * the order change and sent after it commits, so a failed send never touches
 * the order. No phone number here: the customer's is read from the order at
 * send time. `payload` holds template values only (order number, total, time).
 */
export const notifications = pgTable(
  'notifications',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    event: notificationEventEnum('event').notNull(),
    audience: notificationAudienceEnum('audience').notNull(),
    channel: text('channel').notNull(),
    locale: localeEnum('locale').notNull(),
    payload: jsonb('payload').notNull(),
    status: notificationStatusEnum('status').notNull().default('pending'),
    attempts: smallint('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    /** An error code, never a message text. */
    lastError: text('last_error'),
    /** When a sender claimed it (a stuck `sending` row is picked up again). */
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    /** The admin who sent a manual message. */
    sentBy: integer('sent_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    /** Repeats of one event (a resent tracking link) get the next number. */
    sequence: smallint('sequence').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // A repeated webhook or a double click can't queue the same message twice.
    uniqueIndex('notifications_once').on(t.orderId, t.event, t.audience, t.sequence),
    index('notifications_due_idx').on(t.status, t.nextAttemptAt),
    check('notifications_attempts', sql`${t.attempts} >= 0`),
  ],
);

/** The owner's own wording of a customer message, per event and language (else the default text). */
export const messageTemplates = pgTable(
  'message_templates',
  {
    event: notificationEventEnum('event').notNull(),
    locale: localeEnum('locale').notNull(),
    body: text('body').notNull(),
    updatedBy: integer('updated_by')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('message_templates_event_locale').on(t.event, t.locale),
    check('message_templates_body_length', sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
  ],
);

/** Staff-only comments on an order: added, never edited or deleted. */
export const orderComments = pgTable(
  'order_comments',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    adminId: integer('admin_id')
      .notNull()
      .references(() => adminUsers.id, { onDelete: 'restrict' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('order_comments_order_idx').on(t.orderId, t.createdAt),
    check('order_comments_body_length', sql`char_length(${t.body}) BETWEEN 1 AND 1000`),
  ],
);

/** The shop's contact details shown to customers ("Contact the store"), one row (id 1), owner-edited. */
export const shopSettings = pgTable(
  'shop_settings',
  {
    id: smallint('id').primaryKey().default(1),
    /** +2519… / +2517…, or empty. */
    contactPhone: text('contact_phone').notNull().default(''),
    /** A Telegram username without @, or empty. */
    contactTelegram: text('contact_telegram').notNull().default(''),
    updatedBy: integer('updated_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('shop_settings_single_row', sql`${t.id} = 1`),
    check('shop_settings_telegram', sql`${t.contactTelegram} ~ '^([A-Za-z][A-Za-z0-9_]{4,31})?$'`),
  ],
);
