import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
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
import { timestamps } from './columns.ts';
import { orders, paymentMethodEnum } from './orders.ts';

// Payments (Milestone 5): one row per payment attempt of an order. A Chapa
// order gets a new row (new merchant reference) for every try; a bank transfer
// or cash-on-delivery order has one row from the start. Money is integer
// santim. Nothing here stores a key, a signature or an Authorization header,
// and the verification JSON keeps only an allow-list of Chapa's fields (no
// customer name, phone or email).

/**
 * Where a payment attempt stands. `created`: saved, Chapa not asked yet.
 * `pending`: waiting for the customer (Chapa's checkout, a bank transfer, cash
 * on delivery). `paid`: confirmed (the only status that pays an order, see
 * src/server/payments/apply.ts). `failed` / `cancelled` / `expired`: what
 * Chapa last said; a later verified success still counts while the order can
 * take it. `needs_review`: money arrived that must not be applied on its own
 * (see paymentReviewReasonEnum). `resolved`: an owner dealt with a review item.
 * `initiation_failed`: Chapa did not start the payment. New values go at the end.
 */
export const paymentStatusEnum = pgEnum('payment_status', [
  'created',
  'pending',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'needs_review',
  'resolved',
  'initiation_failed',
]);

/** Why a verified payment was not applied to its order (shown in "Payments needing review"). */
export const paymentReviewReasonEnum = pgEnum('payment_review_reason', [
  'amount_mismatch',
  'currency_mismatch',
  'reference_mismatch',
  'order_cancelled',
  'order_expired',
  'slot_full',
  'duplicate_payment',
  'unexpected_status',
]);

export const payments = pgTable(
  'payments',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    orderId: bigint('order_id', { mode: 'number' })
      .notNull()
      .references(() => orders.id, { onDelete: 'restrict' }),
    method: paymentMethodEnum('method').notNull(),
    status: paymentStatusEnum('status').notNull(),
    /** The order's total when the attempt started: what Chapa is asked for and must report. */
    amountSantim: bigint('amount_santim', { mode: 'number' }).notNull(),
    currency: text('currency').notNull().default('ETB'),
    /** Our reference for Chapa (Chapa only): 16 random characters, at most 20 as Chapa allows. */
    merchantReference: text('merchant_reference').unique(),
    /** Chapa's reference, the last part of the checkout address; set when Chapa starts the payment. */
    providerReference: text('provider_reference').unique(),
    /** Sent to Chapa as Idempotency-Key; the same value when this attempt's start is retried. */
    idempotencyKey: text('idempotency_key'),
    checkoutUrl: text('checkout_url'),
    checkoutExpiresAt: timestamp('checkout_expires_at', { withTimezone: true }),
    /** The status Chapa last reported (its own words, e.g. PENDING). */
    providerStatus: text('provider_status'),
    /** The last verify answer, reduced to the fields we need (no customer details). */
    verification: jsonb('verification'),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    reviewReason: paymentReviewReasonEnum('review_reason'),
    reviewedBy: integer('reviewed_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    // Cash on delivery.
    /** A new customer's order that staff must confirm by phone before it is packed. */
    codNeedsConfirmation: boolean('cod_needs_confirmation').notNull().default(false),
    codConfirmedBy: integer('cod_confirmed_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    codConfirmedAt: timestamp('cod_confirmed_at', { withTimezone: true }),
    /** The admin who marked the cash as collected (paid_at is when). */
    codCollectedBy: integer('cod_collected_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    ...timestamps,
  },
  (t) => [
    check('payments_amount_positive', sql`${t.amountSantim} > 0`),
    check('payments_currency_etb', sql`${t.currency} = 'ETB'`),
    check(
      'payments_merchant_reference_format',
      sql`${t.merchantReference} IS NULL OR ${t.merchantReference} ~ '^[A-Z0-9]{8,20}$'`,
    ),
    check('payments_review_note_length', sql`${t.reviewNote} IS NULL OR char_length(${t.reviewNote}) <= 500`),
    index('payments_order_idx').on(t.orderId, t.createdAt),
    // An order is paid once: a second success for it is a payment to review.
    uniqueIndex('payments_one_paid_per_order')
      .on(t.orderId)
      .where(sql`${t.status} = 'paid'`),
    // Bank transfer and cash orders have a single payment row.
    uniqueIndex('payments_one_offline_per_order')
      .on(t.orderId)
      .where(sql`${t.method} <> 'chapa'`),
    index('payments_needs_review_idx')
      .on(t.createdAt)
      .where(sql`${t.status} = 'needs_review'`),
    // The sweep job's search for attempts still waiting for Chapa.
    index('payments_pending_chapa_idx')
      .on(t.createdAt)
      .where(sql`${t.status} IN ('created', 'pending') AND ${t.merchantReference} IS NOT NULL`),
  ],
);

/**
 * One row per time Chapa was asked about a payment (customer returning,
 * webhook, admin, sweep job): what it answered and what we did with it.
 */
export const paymentVerifications = pgTable(
  'payment_verifications',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    paymentId: bigint('payment_id', { mode: 'number' })
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    /** return, callback, webhook, admin, sweep or start. */
    source: text('source').notNull(),
    /** HTTP status of Chapa's answer; empty when there was none (timeout, network). */
    httpStatus: integer('http_status'),
    /** Chapa's status word (SUCCESS, PENDING, ...), when it answered. */
    providerStatus: text('provider_status'),
    /** paid, already_paid, pending, failed, review, error or ignored. */
    outcome: text('outcome').notNull(),
    /** A review reason or an error code, never a message from Chapa. */
    detail: text('detail'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('payment_verifications_payment_idx').on(t.paymentId, t.createdAt)],
);

/**
 * Chapa webhooks that passed the signature check, so a repeated delivery of
 * the same event is recognised (Chapa's docs: dedupe on a hash of the raw
 * body, scoped to the environment). Holds no customer data.
 */
export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    /** SHA-256 of the raw body, in hex. */
    bodyHash: text('body_hash').notNull(),
    /** test, live, or unknown when the body could not be read. */
    mode: text('mode').notNull(),
    event: text('event'),
    merchantReference: text('merchant_reference'),
    chapaReference: text('chapa_reference'),
    outcome: text('outcome'),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp('processed_at', { withTimezone: true }),
  },
  (t) => [uniqueIndex('payment_webhook_events_body_unique').on(t.mode, t.bodyHash)],
);

/**
 * The shop's payment settings, one row (id 1), edited by the owner in the
 * admin area: the bank account customers pay into, cash on delivery rules and
 * how long an unpaid order holds its delivery place per method. Empty bank
 * details hide the bank transfer choice at checkout.
 */
export const paymentSettings = pgTable(
  'payment_settings',
  {
    id: smallint('id').primaryKey().default(1),
    bankName: text('bank_name').notNull().default(''),
    bankAccountName: text('bank_account_name').notNull().default(''),
    bankAccountNumber: text('bank_account_number').notNull().default(''),
    bankNote: text('bank_note').notNull().default(''),
    codEnabled: boolean('cod_enabled').notNull().default(false),
    /** Largest order total (santim) a customer may pay in cash at the door. */
    codMaxSantim: bigint('cod_max_santim', { mode: 'number' }).notNull().default(500000),
    /** A customer with no delivered order must be phoned by staff before the order is packed. */
    codNewCustomerConfirmation: boolean('cod_new_customer_confirmation').notNull().default(true),
    chapaWindowMinutes: integer('chapa_window_minutes').notNull().default(60),
    bankWindowMinutes: integer('bank_window_minutes').notNull().default(1440),
    /** How long a cash order waits for its confirming phone call. */
    codConfirmWindowMinutes: integer('cod_confirm_window_minutes').notNull().default(1440),
    updatedBy: integer('updated_by').references(() => adminUsers.id, { onDelete: 'restrict' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('payment_settings_single_row', sql`${t.id} = 1`),
    check('payment_settings_cod_max_positive', sql`${t.codMaxSantim} > 0`),
    check(
      'payment_settings_windows',
      sql`${t.chapaWindowMinutes} BETWEEN 10 AND 10080 AND ${t.bankWindowMinutes} BETWEEN 10 AND 10080 AND ${t.codConfirmWindowMinutes} BETWEEN 10 AND 10080`,
    ),
  ],
);
