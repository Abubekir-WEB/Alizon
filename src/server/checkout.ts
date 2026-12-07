import 'server-only';
import { and, eq, gte, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { retryOnConnectionError } from '@/db/connection-error';
import { orderItems, orders, products } from '@/db/schema';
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
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import { generateOrderNumber } from '@/lib/order-number';
import { normalizeEthiopianMobile } from '@/lib/phone';
import { type AuditEntry, writeAudit } from './audit';
import { loadCartProducts, type PricedCart, priceLines } from './cart';
import { logError } from './log-error';
import { consumeRateLimits, RATE_LIMITS } from './rate-limit';
import { flatDeliveryFeeSantim } from './settings';

// Guest checkout (Milestone 2, no payment yet). placeOrder re-prices the cart
// from the database inside one transaction, checks it against what the
// shopper saw, takes the stock and saves the order with copies of names and
// prices. Prices or totals sent by the browser are never used for money: the
// snapshot of what the shopper saw is only compared (CLAUDE.md "Server-side truth").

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

export type PlaceOrderResult =
  | { status: 'created'; orderNumber: string }
  /** Field errors; none at all means a broken form (e.g. a missing hidden field). */
  | { status: 'invalid'; fieldErrors: FieldErrors }
  | { status: 'changed'; changes: CartChange[]; cart: PricedCart }
  | { status: 'empty' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

export type PlaceOrderContext = {
  cart: CartLine[];
  locale: Locale;
  /** Who is asking, for rate limits: the client's IP address. */
  clientKey: string;
};

export type PlaceOrderInput = {
  checkoutKey: unknown;
  name: unknown;
  phone: unknown;
  address: unknown;
  landmark: unknown;
  notes?: unknown;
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
  seen: z.string().max(10_000),
});

const contextSchema = z.object({
  cart: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
      }),
    )
    .max(MAX_CART_LINES),
  locale: z.enum(routing.locales),
  clientKey: z.string().min(1).max(200),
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

/** True if a unique constraint (Postgres error 23505) stopped the query. */
function isUniqueViolation(error: unknown, constraint: string): boolean {
  for (let current = error; current && typeof current === 'object'; current = (current as { cause?: unknown }).cause) {
    const { code, constraint: name } = current as { code?: unknown; constraint?: unknown };
    if (code === '23505' && name === constraint) return true;
  }
  return false;
}

async function orderForCheckoutKey(checkoutKey: string) {
  const [order] = await getDb()
    .select({ number: orders.number, customerPhone: orders.customerPhone })
    .from(orders)
    .where(eq(orders.checkoutKey, checkoutKey))
    .limit(1);
  return order;
}

const MAX_NUMBER_ATTEMPTS = 5;

/**
 * Places a guest order with status `pending_payment`, or says why not. In one
 * transaction: lock the cart's products, price them from the database, compare
 * with what the shopper saw, take the counted stock, save the order, its items
 * and the audit log. The same checkout key twice returns the first order.
 */
export async function placeOrder(input: PlaceOrderInput, context: PlaceOrderContext): Promise<PlaceOrderResult> {
  const { cart, locale, clientKey } = contextSchema.parse(context);
  const parsed = checkoutInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', fieldErrors: fieldErrorsFrom(parsed.error.issues) };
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
      if (existing) {
        return existing.customerPhone === order.phone
          ? { status: 'created', orderNumber: existing.number }
          : { status: 'invalid', fieldErrors: {} };
      }
      if (cart.length === 0) return { status: 'empty' };

      if (!limitCounted) {
        const limit = await consumeRateLimits([
          { rule: RATE_LIMITS.orderPerAddress, identifier: clientKey },
          { rule: RATE_LIMITS.orderPerPhone, identifier: order.phone },
        ]);
        if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };
        limitCounted = true;
      }
      return saveOrder(order, cart, locale);
    },
    (error) => logError('placeOrder, trying once more', error),
  );
}

/** The transaction of placeOrder(): checks the cart against what the shopper saw and saves the order. */
async function saveOrder(
  order: z.infer<typeof checkoutInputSchema>,
  cart: CartLine[],
  locale: Locale,
): Promise<PlaceOrderResult> {
  const deliveryFeeSantim = flatDeliveryFeeSantim();
  const seen = readSnapshot(order.seen);

  try {
    return await getDb().transaction(async (tx) => {
      const rows = await loadCartProducts(
        tx,
        cart.map((line) => line.productId),
        locale,
        { lock: true },
      );
      const priced = priceLines(cart, rows, deliveryFeeSantim);
      const changes = diffCart(seen, priced);
      if (changes.length > 0 || !priced.canCheckout) {
        throw new OrderNotPlaced({ status: 'changed', changes, cart: priced });
      }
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
        })),
      );

      // No name, phone or address in the audit log.
      audit.unshift({
        actorType: 'customer',
        actorId: null,
        action: 'order.created',
        entityType: 'order',
        entityId: created.number,
        before: null,
        after: {
          status: 'pending_payment',
          locale,
          subtotalSantim: priced.subtotalSantim,
          deliveryFeeSantim: priced.deliveryFeeSantim,
          totalSantim: priced.totalSantim,
          items: lines.map((line) => ({
            productId: line.productId,
            quantity: line.quantity,
            unitPriceSantim: line.unitPriceSantim,
          })),
        },
      });
      await writeAudit(tx, audit);

      return { status: 'created', orderNumber: created.number } as const;
    });
  } catch (error) {
    if (error instanceof OrderNotPlaced) return error.result;
    // The same checkout key placed an order at the same moment: answer with it.
    if (isUniqueViolation(error, 'orders_checkout_key_unique')) {
      const placed = await orderForCheckoutKey(order.checkoutKey);
      if (placed && placed.customerPhone === order.phone) return { status: 'created', orderNumber: placed.number };
    }
    throw error;
  }
}
