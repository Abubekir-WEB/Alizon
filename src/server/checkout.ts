import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { type Db, getDb } from '@/db/client';
import { isUniqueViolation, retryOnConnectionError } from '@/db/connection-error';
import { deliverySlots, deliverySlotZones, orderItems, orders, payments, products } from '@/db/schema';
import { routing } from '@/i18n/routing';
import { type CartLine, MAX_CART_LINES, MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import {
  CHECKOUT_FIELDS,
  type CheckoutField,
  cleanText,
  FIELD_ERRORS,
  type FieldError,
  type FieldErrors,
} from '@/lib/checkout-fields';
import { slotAvailability } from '@/lib/delivery-rules';
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import { generateOrderNumber } from '@/lib/order-number';
import { normalizeEthiopianMobile } from '@/lib/phone';
import { type AuditEntry, type Tx, writeAudit } from './audit';
import { queueOrderNotifications } from './notifications/outbox';
import { loadCartProducts, type PricedCart, priceLines } from './cart';
import { loadDeliveryZones, placesTakenSql, publicZone } from './delivery';
import { logError } from './log-error';
import { consumeRateLimits, RATE_LIMITS } from './rate-limit';
import { createTrackingLink } from './tracking-links';
import { paymentOptionsFor, type PaymentMethod } from './payments/options';
import { loadPaymentSettings, paymentWindowMinutes } from './payments/settings';

// Guest checkout (Milestone 2; Milestone 3 adds the delivery area and time,
// Milestone 5 the payment method). The order is placed waiting for payment
// (cash on delivery: waiting for delivery); paying happens afterwards (Chapa:
// src/server/payments/start.ts). placeOrder re-prices the cart from the database inside one
// transaction, checks it against what the shopper saw, reserves a place in the
// delivery slot, takes the stock and saves the order with copies of names,
// prices and delivery details. Prices, fees or totals sent by the browser are
// never used for money: the snapshot of what the shopper saw is only compared
// (CLAUDE.md "Server-side truth"). The payment method must be one the shop offers
// for this total (src/server/payments/options.ts), checked again here.

export type { CheckoutField, FieldError, FieldErrors } from '@/lib/checkout-fields';

/** What changed between the checkout page the shopper saw and the moment they ordered. */
export type CartChange =
  | { type: 'price'; name: string; beforeSantim: number; afterSantim: number }
  | { type: 'quantity'; name: string; before: number; after: number }
  | { type: 'unavailable'; name: string }
  | { type: 'added'; name: string }
  | { type: 'removed' }
  | { type: 'fee'; beforeSantim: number; afterSantim: number }
  | { type: 'unknown' };

/** A delivery choice the form didn't send: no area, or no time chosen. */
export type DeliveryErrors = Partial<Record<'zone' | 'slot', 'required'>>;

export type PlaceOrderResult =
  | { status: 'created'; orderNumber: string; paymentMethod: PaymentMethod }
  /**
   * Field errors and missing delivery choices; none at all means a broken form
   * (e.g. a missing hidden field).
   */
  | { status: 'invalid'; fieldErrors: FieldErrors; deliveryErrors?: DeliveryErrors }
  | { status: 'changed'; changes: CartChange[]; cart: PricedCart }
  /** The delivery area doesn't exist or is no longer served. */
  | { status: 'zone_unavailable' }
  /**
   * The delivery time can't take the order: `full`, or `closed` (past its
   * cutoff, stopped, gone, or not for this area).
   */
  | { status: 'slot_unavailable'; reason: 'full' | 'closed' }
  /** The items cost less than the area's minimum order (the fee doesn't count toward it). */
  | { status: 'below_minimum'; minimumOrderSantim: number; shortfallSantim: number }
  | { status: 'empty' }
  /** No payment method chosen, or the one chosen isn't offered for this order (e.g. cash over its limit). */
  | { status: 'payment_unavailable' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

export type PlaceOrderContext = {
  cart: CartLine[];
  locale: Locale;
  /** Who is asking, for rate limits: the client's IP address. */
  clientKey: string;
  /** The time of the order (tests set it); default: now. */
  now?: Date;
};

export type PlaceOrderInput = {
  checkoutKey: unknown;
  name: unknown;
  phone: unknown;
  address: unknown;
  landmark: unknown;
  notes?: unknown;
  /** The delivery area (listDeliveryZones) and time (getDeliveryOptions) chosen. */
  zoneId: unknown;
  slotId: unknown;
  /** One of getPaymentOptions()' methods; checked again when the order is placed. */
  paymentMethod: unknown;
  /** cartSnapshot() of the checkout page the shopper saw. */
  seen: unknown;
};

// --- Input -----------------------------------------------------------------

function textField({ min, max }: { min: number; max: number }, keepLineBreaks = false) {
  return z
    .string()
    .transform((value) => cleanText(value, keepLineBreaks))
    .pipe(
      z
        .string()
        .min(1, { error: 'required' })
        .min(min, { error: 'too_short' })
        .max(max, { error: 'too_long' }),
    );
}

const phoneField = z
  .string()
  .transform((value) => value.trim())
  .pipe(
    z
      .string()
      .min(1, { error: 'required' })
      .max(PHONE_INPUT_MAX_LENGTH, { error: 'phone_invalid' })
      .refine((value) => normalizeEthiopianMobile(value) !== null, { error: 'phone_invalid' })
      .transform((value) => normalizeEthiopianMobile(value) as string),
  );

const { name, address, landmark, notes } = ORDER_FIELD_LIMITS;

const idField = z.coerce.number().int().positive().max(2_147_483_647);

const checkoutInputSchema = z.object({
  checkoutKey: z.uuid(),
  name: textField(name),
  phone: phoneField,
  address: textField(address, true),
  landmark: textField(landmark),
  notes: z
    .string()
    .optional()
    .transform((value) => cleanText(value ?? '', true))
    .pipe(z.string().max(notes.max, { error: 'too_long' }))
    .transform((value) => (value === '' ? null : value)),
  zoneId: idField,
  slotId: idField,
  paymentMethod: z.string().max(30).catch(''),
  seen: z.string().max(10_000),
});

const contextSchema = z.object({
  cart: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
        replace: z.boolean().optional(),
      }),
    )
    .max(MAX_CART_LINES),
  locale: z.enum(routing.locales),
  clientKey: z.string().min(1).max(200),
  now: z.date().optional(),
});

/** The first problem per field, as a code the page translates. */
export function fieldErrorsFrom(issues: z.core.$ZodIssue[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const field = issue.path[0];
    if (typeof field !== 'string' || !CHECKOUT_FIELDS.includes(field as CheckoutField)) continue;
    errors[field as CheckoutField] ??= FIELD_ERRORS.includes(issue.message as FieldError)
      ? (issue.message as FieldError)
      : 'required';
  }
  return errors;
}

/** A missing (or broken) delivery area or time, from the form's issues. */
function deliveryErrorsFrom(issues: z.core.$ZodIssue[]): DeliveryErrors {
  const errors: DeliveryErrors = {};
  for (const issue of issues) {
    if (issue.path[0] === 'zoneId') errors.zone = 'required';
    if (issue.path[0] === 'slotId') errors.slot = 'required';
  }
  return errors;
}

const fieldsSchema = checkoutInputSchema.pick({ name: true, phone: true, address: true, landmark: true, notes: true });

/**
 * The server's check of the visible fields alone, as placeOrder() answers it.
 * The checkout form runs checkoutFieldErrors() in the browser first; a unit
 * test compares the two (src/server/checkout.test.ts).
 */
export function checkCheckoutFields(values: Partial<Record<CheckoutField, string>>): FieldErrors {
  const parsed = fieldsSchema.safeParse(values);
  return parsed.success ? {} : fieldErrorsFrom(parsed.error.issues);
}

// --- What the shopper saw --------------------------------------------------

const snapshotSchema = z.object({
  lines: z
    .array(
      z.tuple([
        z.number().int().positive(),
        z.number().int().min(1).max(MAX_LINE_QUANTITY),
        z.number().int().positive(),
      ]),
    )
    .max(MAX_CART_LINES),
  fee: z.number().int().min(0),
  total: z.number().int().min(0),
});
type Snapshot = z.infer<typeof snapshotSchema>;

/**
 * What the checkout page shows, for its hidden "seen" field: each line that
 * can be bought (product, quantity, unit price), the fee and the total.
 */
export function cartSnapshot(cart: PricedCart): string {
  const snapshot: Snapshot = {
    lines: cart.lines
      .filter((line) => line.quantity > 0)
      .map((line) => [line.productId, line.quantity, line.unitPriceSantim]),
    fee: cart.deliveryFeeSantim,
    total: cart.totalSantim,
  };
  return JSON.stringify(snapshot);
}

function readSnapshot(value: string): Snapshot | null {
  try {
    const parsed = snapshotSchema.safeParse(JSON.parse(value));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Every difference between what the shopper saw and the cart priced now. */
export function diffCart(seen: Snapshot | null, current: PricedCart): CartChange[] {
  if (!seen) return [{ type: 'unknown' }];
  const changes: CartChange[] = [];
  const seenLines = new Map(seen.lines.map(([productId, quantity, priceSantim]) => [productId, { quantity, priceSantim }]));
  const currentLines = new Map(current.lines.map((line) => [line.productId, line]));

  let removed = false;
  for (const [productId, before] of seenLines) {
    const line = currentLines.get(productId);
    if (!line) {
      removed = true;
    } else if (line.quantity === 0) {
      changes.push({ type: 'unavailable', name: line.name });
    } else {
      if (line.unitPriceSantim !== before.priceSantim) {
        changes.push({
          type: 'price',
          name: line.name,
          beforeSantim: before.priceSantim,
          afterSantim: line.unitPriceSantim,
        });
      }
      if (line.quantity !== before.quantity) {
        changes.push({ type: 'quantity', name: line.name, before: before.quantity, after: line.quantity });
      }
    }
  }
  if (removed) changes.push({ type: 'removed' });
  for (const line of current.lines) {
    if (line.quantity > 0 && !seenLines.has(line.productId)) changes.push({ type: 'added', name: line.name });
  }
  if (current.deliveryFeeSantim !== seen.fee) {
    changes.push({ type: 'fee', beforeSantim: seen.fee, afterSantim: current.deliveryFeeSantim });
  }
  // Lines and fee match, so the totals do too; anything else is a broken snapshot.
  if (changes.length === 0 && current.totalSantim !== seen.total) changes.push({ type: 'unknown' });
  return changes;
}

// --- Placing the order -----------------------------------------------------

/** Thrown inside the transaction to roll it back and answer with `result`. */
class OrderNotPlaced extends Error {
  readonly result: PlaceOrderResult;

  constructor(result: PlaceOrderResult) {
    super('Order not placed');
    this.result = result;
  }
}

async function orderForCheckoutKey(checkoutKey: string, db: Db | Tx = getDb()) {
  const [order] = await db
    .select({ number: orders.number, customerPhone: orders.customerPhone, paymentMethod: orders.paymentMethod })
    .from(orders)
    .where(eq(orders.checkoutKey, checkoutKey))
    .limit(1);
  return order;
}

/** The answer when this checkout page already placed an order: that order, for the same phone number only. */
function alreadyPlaced(
  placed: { number: string; customerPhone: string; paymentMethod: PaymentMethod },
  phone: string,
): PlaceOrderResult {
  return placed.customerPhone === phone
    ? { status: 'created', orderNumber: placed.number, paymentMethod: placed.paymentMethod }
    : { status: 'invalid', fieldErrors: {} };
}

const MAX_NUMBER_ATTEMPTS = 5;

/**
 * Places a guest order with status `pending_payment`, or says why not. In one
 * transaction: lock the delivery slot and check it has a free place for the
 * area, lock the cart's products, price them and the area's fee from the
 * database, compare with what the shopper saw, check the area's minimum order,
 * take the counted stock, save the order (which holds the slot place until it
 * expires, see orderPaymentWindowMinutes), its items and the audit log. The
 * same checkout key twice returns the first order.
 */
export async function placeOrder(input: PlaceOrderInput, context: PlaceOrderContext): Promise<PlaceOrderResult> {
  const { cart, locale, clientKey, now = new Date() } = contextSchema.parse(context);
  const parsed = checkoutInputSchema.safeParse(input);
  if (!parsed.success) {
    const deliveryErrors = deliveryErrorsFrom(parsed.error.issues);
    return {
      status: 'invalid',
      fieldErrors: fieldErrorsFrom(parsed.error.issues),
      ...(Object.keys(deliveryErrors).length > 0 && { deliveryErrors }),
    };
  }
  const order = parsed.data;

  // When the connection to the database fails (a slow network, or Neon waking
  // a paused database), all of this runs once more. That is safe: the
  // checkout key finds an order that the first run saved before its answer
  // was lost, a transaction cut short is rolled back, and a rate limit that
  // was counted is not counted again.
  let limitCounted = false;
  return retryOnConnectionError<PlaceOrderResult>(
    async () => {
      // A double tap, or a retry after a lost response: answer with the order
      // this checkout page already placed.
      const existing = await orderForCheckoutKey(order.checkoutKey);
      if (existing) return alreadyPlaced(existing, order.phone);
      if (cart.length === 0) return { status: 'empty' };

      if (!limitCounted) {
        const limit = await consumeRateLimits([
          { rule: RATE_LIMITS.orderPerAddress, identifier: clientKey },
          { rule: RATE_LIMITS.orderPerPhone, identifier: order.phone },
        ]);
        if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };
        limitCounted = true;
      }
      return saveOrder(order, cart, locale, now);
    },
    (error) => logError('placeOrder, trying once more', error),
  );
}

/**
 * The transaction of placeOrder(): reserves a place in the delivery slot,
 * checks the cart against what the shopper saw and saves the order.
 */
async function saveOrder(
  order: z.infer<typeof checkoutInputSchema>,
  cart: CartLine[],
  locale: Locale,
  now: Date,
): Promise<PlaceOrderResult> {
  const seen = readSnapshot(order.seen);

  try {
    // Read committed, Postgres' default, set here because the checks below
    // rely on it: each statement sees what was committed before it started.
    return await getDb().transaction(async (tx) => {
      // The slot row first, locked until this transaction ends: orders for the
      // same slot take turns here, so the count below, a statement of its own
      // that starts after the lock is granted, sees every order saved before.
      // (A count in the locking statement would read data from before the wait.)
      const [slot] = await tx
        .select({
          id: deliverySlots.id,
          startsAt: deliverySlots.startsAt,
          endsAt: deliverySlots.endsAt,
          capacity: deliverySlots.capacity,
          cutoffMinutes: deliverySlots.cutoffMinutes,
          isActive: deliverySlots.isActive,
        })
        .from(deliverySlots)
        .where(eq(deliverySlots.id, order.slotId))
        .for('update');
      // The same checkout page sent twice at once (a double tap without
      // JavaScript, or a retry while the first answer was on its way): the
      // first request held this lock until its order was saved, so the order
      // shows now. Answer with it, not with "full" for the place it took.
      const twin = await orderForCheckoutKey(order.checkoutKey, tx);
      if (twin) return alreadyPlaced(twin, order.phone);
      // The area's row is share-locked: its fee can't change before the order is saved.
      const [zone] = await loadDeliveryZones(tx, locale, { zoneId: order.zoneId, lock: true });
      if (!zone) throw new OrderNotPlaced({ status: 'zone_unavailable' });
      if (!slot) throw new OrderNotPlaced({ status: 'slot_unavailable', reason: 'closed' });

      const served = await tx
        .select({ zoneId: deliverySlotZones.zoneId })
        .from(deliverySlotZones)
        .where(eq(deliverySlotZones.slotId, slot.id));
      const taken = await tx.execute<{ places_taken: number }>(
        sql`SELECT ${placesTakenSql(slot.id, now)} AS places_taken`,
      );
      const availability = slotAvailability(
        { ...slot, zoneIds: served.map((row) => row.zoneId) },
        { zoneId: zone.id, placesTaken: Number(taken.rows[0]?.places_taken ?? 0), now },
      );
      if (availability !== 'open') throw new OrderNotPlaced({ status: 'slot_unavailable', reason: availability });

      const rows = await loadCartProducts(
        tx,
        cart.map((line) => line.productId),
        locale,
        { lock: true },
      );
      const priced = priceLines(cart, rows, publicZone(zone));
      const changes = diffCart(seen, priced);
      if (changes.length > 0 || !priced.canCheckout) {
        throw new OrderNotPlaced({ status: 'changed', changes, cart: priced });
      }
      if (priced.shortfallSantim > 0) {
        throw new OrderNotPlaced({
          status: 'below_minimum',
          minimumOrderSantim: zone.minimumOrderSantim,
          shortfallSantim: priced.shortfallSantim,
        });
      }
      // The payment method must be one the shop offers for this total (the
      // settings are read inside the transaction, so a switch-off is seen).
      const settings = await loadPaymentSettings(tx);
      const method = paymentOptionsFor(priced.totalSantim, settings).methods.find((m) => m === order.paymentMethod);
      if (!method) throw new OrderNotPlaced({ status: 'payment_unavailable' });
      // A cash order from a phone with no delivered order yet is phoned before packing.
      let codNeedsConfirmation = false;
      if (method === 'cash_on_delivery' && settings.codNewCustomerConfirmation) {
        const [delivered] = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.customerPhone, order.phone), eq(orders.status, 'delivered')))
          .limit(1);
        codNeedsConfirmation = !delivered;
      }
      const paymentWindow = paymentWindowMinutes(method, settings, { needsConfirmation: codNeedsConfirmation });
      // Never past the delivery start: a payment after it is for a delivery that can't happen.
      const expiresAt =
        paymentWindow === null ? null : new Date(Math.min(now.getTime() + paymentWindow * 60_000, slot.startsAt.getTime()));
      const status = method === 'cash_on_delivery' ? 'awaiting_delivery_payment' : 'pending_payment';
      const lines = priced.lines.filter((line) => line.quantity > 0);
      const audit: AuditEntry[] = [];

      // Take the stock where it is counted. The rows are locked, so the
      // condition always holds; it stays as a second guard.
      for (const line of lines) {
        if (line.stockQuantity === null) continue;
        const [updated] = await tx
          .update(products)
          .set({ stockQuantity: sql`${products.stockQuantity} - ${line.quantity}` })
          .where(and(eq(products.id, line.productId), gte(products.stockQuantity, line.quantity)))
          .returning({ stockQuantity: products.stockQuantity });
        if (!updated) throw new Error(`Stock of product ${line.productId} changed during checkout.`);
        audit.push({
          actorType: 'customer',
          actorId: null,
          action: 'stock.decremented',
          entityType: 'product',
          entityId: String(line.productId),
          before: { stockQuantity: line.stockQuantity },
          after: { stockQuantity: updated.stockQuantity },
        });
      }

      // A new random number; on the rare clash with an existing one, another.
      let created: { id: number; number: string } | undefined;
      for (let attempt = 0; !created && attempt < MAX_NUMBER_ATTEMPTS; attempt++) {
        [created] = await tx
          .insert(orders)
          .values({
            number: generateOrderNumber(),
            locale,
            customerName: order.name,
            customerPhone: order.phone,
            deliveryAddress: order.address,
            deliveryLandmark: order.landmark,
            notes: order.notes,
            subtotalSantim: priced.subtotalSantim,
            deliveryFeeSantim: priced.deliveryFeeSantim,
            totalSantim: priced.totalSantim,
            checkoutKey: order.checkoutKey,
            status,
            paymentMethod: method,
            deliveryZoneId: zone.id,
            deliverySlotId: slot.id,
            deliveryZoneName: zone.name,
            deliveryZoneNameEn: zone.nameEn,
            deliveryStartsAt: slot.startsAt,
            deliveryEndsAt: slot.endsAt,
            expiresAt,
          })
          .onConflictDoNothing({ target: orders.number })
          .returning({ id: orders.id, number: orders.number });
      }
      if (!created) throw new Error('Could not find a free order number.');

      const rowsById = new Map(rows.map((row) => [row.id, row]));
      await tx.insert(orderItems).values(
        lines.map((line) => ({
          orderId: created.id,
          productId: line.productId,
          productName: line.name,
          productNameEn: rowsById.get(line.productId)?.nameEn ?? line.name,
          sizeValue: line.sizeValue,
          sizeUnit: line.sizeUnit,
          unitPriceSantim: line.unitPriceSantim,
          quantity: line.quantity,
          lineTotalSantim: line.lineTotalSantim,
          takenFromStock: line.stockQuantity !== null,
          replaceIfOut: line.replace,
        })),
      );

      // Bank transfer and cash orders have their one payment row from the start; a
      // Chapa order gets one per attempt when the customer goes to pay (start.ts).
      if (method !== 'chapa') {
        const [payment] = await tx
          .insert(payments)
          .values({
            orderId: created.id,
            method,
            status: 'pending',
            amountSantim: priced.totalSantim,
            codNeedsConfirmation,
          })
          .returning({ id: payments.id });
        audit.push({
          actorType: 'customer',
          actorId: null,
          action: 'payment.created',
          entityType: 'payment',
          entityId: String(payment.id),
          before: null,
          after: { order: created.number, method, amountSantim: priced.totalSantim, codNeedsConfirmation },
        });
      }

      // No name, phone or address in the audit log.
      audit.unshift({
        actorType: 'customer',
        actorId: null,
        action: 'order.created',
        entityType: 'order',
        entityId: created.number,
        before: null,
        after: {
          status,
          paymentMethod: method,
          locale,
          subtotalSantim: priced.subtotalSantim,
          deliveryFeeSantim: priced.deliveryFeeSantim,
          totalSantim: priced.totalSantim,
          deliveryZoneId: zone.id,
          deliverySlotId: slot.id,
          deliveryStartsAt: slot.startsAt.toISOString(),
          expiresAt: expiresAt?.toISOString() ?? null,
          items: lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            unitPriceSantim: line.unitPriceSantim,
          })),
        },
      });
      await writeAudit(tx, audit);
      // A tracking link for the customer's messages, and the "order placed" messages (Milestone 6).
      await createTrackingLink(tx, created.id, null);
      await queueOrderNotifications(tx, { orderId: created.id, from: null, to: status });

      return { status: 'created', orderNumber: created.number, paymentMethod: method } as const;
    }, { isolationLevel: 'read committed' });
  } catch (error) {
    if (error instanceof OrderNotPlaced) return error.result;
    // The same checkout key placed an order at the same moment: answer with it.
    if (isUniqueViolation(error, 'orders_checkout_key_unique')) {
      const placed = await orderForCheckoutKey(order.checkoutKey);
      if (placed && placed.customerPhone === order.phone) {
        return { status: 'created', orderNumber: placed.number, paymentMethod: placed.paymentMethod };
      }
    }
    throw error;
  }
}
