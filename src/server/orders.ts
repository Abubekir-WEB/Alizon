import 'server-only';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { auditLog, orderItems, orders, payments, shopSettings } from '@/db/schema';
import { type LocalDate, localDate, localEndMinute, localMinuteOfDay } from '@/lib/addis-time';
import { normalizeOrderNumber } from '@/lib/order-number';
import { maskEthiopianMobile, normalizeEthiopianMobile } from '@/lib/phone';
import type { SizeUnit } from '@/lib/units';
import { isOrderStatus, type OrderStatus } from '@/lib/order-status';
import { grantedOrderNumbers } from './order-access';
import { loadPaymentSettings } from './payments/settings';
import { consumeRateLimits, RATE_LIMITS } from './rate-limit';

// Reading orders: the order page (with access, see ./order-access.ts) and the
// "Find your order" lookup by order number and phone number.

export type { OrderStatus } from '@/lib/order-status';

/** When and where an order is delivered, as saved with it. */
export type OrderDelivery = {
  /** The area's name in the language the order was placed in. */
  zoneName: string;
  /** UTC instants, ISO 8601. */
  startsAt: string;
  endsAt: string;
  /** The Addis Ababa date and clock times (minutes after midnight), for display. */
  date: LocalDate;
  startMinute: number;
  endMinute: number;
};

/**
 * What the customer sees about paying for the order (Milestone 5), by method.
 * `chapa.state`: `start` (nothing started yet), `open` (a checkout is waiting),
 * `retry` (the last try ended without payment), `paid`, `review` (staff are
 * looking at a payment). `bank`: the shop's account, while the order waits.
 * `cod`: whether staff still have to phone the customer.
 */
export type OrderPaymentView =
  | { method: 'chapa'; state: 'start' | 'open' | 'retry' | 'paid' | 'review' }
  | {
      method: 'bank_transfer';
      /** Shown only while the order waits for the transfer; null once paid, expired or cancelled. */
      bank: { name: string; accountName: string; accountNumber: string; note: string } | null;
      paid: boolean;
    }
  | { method: 'cash_on_delivery'; needsConfirmation: boolean; paid: boolean };

export type OrderView = {
  number: string;
  status: OrderStatus;
  payment: OrderPaymentView;
  /** Whole minutes left to pay (a waiting order), or null when there is no deadline or it is not waiting. */
  minutesToPay: number | null;
  /**
   * Still waiting for an online or bank payment and within its time to pay. The
   * status alone is not enough: an order past its time stays `pending_payment`
   * until the expiry job runs, up to a day later.
   */
  canPay: boolean;
  customerName: string;
  /** "09•• ••• 567": the full number is never shown again. */
  phoneMasked: string;
  deliveryAddress: string;
  deliveryLandmark: string;
  notes: string | null;
  items: {
    productId: number;
    name: string;
    sizeValue: number;
    sizeUnit: SizeUnit;
    unitPriceSantim: number;
    quantity: number;
    lineTotalSantim: number;
  }[];
  subtotalSantim: number;
  deliveryFeeSantim: number;
  totalSantim: number;
  /** Null for orders placed before delivery areas and times (Milestone 3). */
  delivery: OrderDelivery | null;
  paymentMethod: 'chapa' | 'bank_transfer' | 'cash_on_delivery';
  /** Each status the order reached, oldest first (from the audit log; no names). `placed`: the first one. */
  timeline: { status: OrderStatus; at: string; placed: boolean }[];
  /** "Contact the store" (Milestone 6): the shop's phone (+251…) and Telegram username, when set. */
  contact: { phone: string | null; telegram: string | null };
};

/**
 * The order, if this browser may see it (`orderAccess` is the access cookie's
 * value); otherwise null, whether or not the order exists.
 */
export async function getOrder(
  input: { number: unknown },
  context: { orderAccess: string | null | undefined; now?: Date },
): Promise<OrderView | null> {
  const number = normalizeOrderNumber(z.string().max(40).catch('').parse(input.number));
  if (!number || !grantedOrderNumbers(context.orderAccess).includes(number)) return null;

  const db = getDb();
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1);
  if (!order) return null;
  const items = await db
    .select({
      productId: orderItems.productId,
      name: orderItems.productName,
      sizeValue: orderItems.sizeValue,
      sizeUnit: orderItems.sizeUnit,
      unitPriceSantim: orderItems.unitPriceSantim,
      quantity: orderItems.quantity,
      lineTotalSantim: orderItems.lineTotalSantim,
    })
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id))
    .orderBy(asc(orderItems.productName), asc(orderItems.productId));

  const attempts = await db
    .select({
      status: payments.status,
      checkoutUrl: payments.checkoutUrl,
      checkoutExpiresAt: payments.checkoutExpiresAt,
      codNeedsConfirmation: payments.codNeedsConfirmation,
      codConfirmedAt: payments.codConfirmedAt,
    })
    .from(payments)
    .where(eq(payments.orderId, order.id))
    .orderBy(desc(payments.id));
  const [history, [shop]] = await Promise.all([
    db
      .select({ action: auditLog.action, at: auditLog.occurredAt, after: auditLog.after })
      .from(auditLog)
      .where(and(eq(auditLog.entityType, 'order'), eq(auditLog.entityId, order.number)))
      .orderBy(asc(auditLog.occurredAt), asc(auditLog.id)),
    db.select().from(shopSettings).limit(1),
  ]);
  const timeline: OrderView['timeline'] = [];
  for (const entry of history) {
    const status = (entry.after as { status?: unknown } | null)?.status;
    if (isOrderStatus(status)) timeline.push({ status, at: entry.at.toISOString(), placed: entry.action === 'order.created' });
  }

  const now = context.now ?? new Date();
  const inTime = order.expiresAt === null || order.expiresAt.getTime() > now.getTime();
  const waiting = (order.status === 'pending_payment' || order.status === 'awaiting_delivery_payment') && inTime;
  const canPay = order.status === 'pending_payment' && inTime;
  const minutesToPay =
    waiting && order.expiresAt ? Math.max(1, Math.ceil((order.expiresAt.getTime() - now.getTime()) / 60_000)) : null;
  let payment: OrderPaymentView;
  if (order.paymentMethod === 'chapa') {
    const latest = attempts[0];
    let state: 'start' | 'open' | 'retry' | 'paid' | 'review' = 'start';
    if (attempts.some((attempt) => attempt.status === 'paid')) state = 'paid';
    else if (attempts.some((attempt) => attempt.status === 'needs_review')) state = 'review';
    else if (
      latest?.status === 'pending' &&
      latest.checkoutUrl &&
      (latest.checkoutExpiresAt === null || latest.checkoutExpiresAt.getTime() > now.getTime())
    ) {
      state = 'open';
    } else if (latest) state = 'retry';
    payment = { method: 'chapa', state };
  } else if (order.paymentMethod === 'bank_transfer') {
    const bank = canPay ? await loadPaymentSettings(db) : null;
    payment = {
      method: 'bank_transfer',
      bank: bank && bank.bankName
        ? { name: bank.bankName, accountName: bank.bankAccountName, accountNumber: bank.bankAccountNumber, note: bank.bankNote }
        : null,
      paid: attempts.some((attempt) => attempt.status === 'paid'),
    };
  } else {
    const cash = attempts[0];
    payment = {
      method: 'cash_on_delivery',
      needsConfirmation: Boolean(cash?.codNeedsConfirmation && !cash.codConfirmedAt),
      paid: attempts.some((attempt) => attempt.status === 'paid'),
    };
  }

  return {
    number: order.number,
    status: order.status,
    payment,
    minutesToPay,
    canPay,
    customerName: order.customerName,
    phoneMasked: maskEthiopianMobile(order.customerPhone),
    deliveryAddress: order.deliveryAddress,
    deliveryLandmark: order.deliveryLandmark,
    notes: order.notes,
    items,
    subtotalSantim: order.subtotalSantim,
    deliveryFeeSantim: order.deliveryFeeSantim,
    totalSantim: order.totalSantim,
    delivery:
      order.deliveryZoneName && order.deliveryStartsAt && order.deliveryEndsAt
        ? {
            zoneName: order.deliveryZoneName,
            startsAt: order.deliveryStartsAt.toISOString(),
            endsAt: order.deliveryEndsAt.toISOString(),
            date: localDate(order.deliveryStartsAt),
            startMinute: localMinuteOfDay(order.deliveryStartsAt),
            endMinute: localEndMinute(order.deliveryStartsAt, order.deliveryEndsAt),
          }
        : null,
    paymentMethod: order.paymentMethod,
    timeline,
    contact: { phone: shop?.contactPhone || null, telegram: shop?.contactTelegram || null },
  };
}

export type LookupField = 'number' | 'phone';
export type LookupFieldError = 'required' | 'number_invalid' | 'phone_invalid';

export type FindOrderResult =
  /** `phone`: the order's phone, as typed and checked (for "Show my past orders"). */
  | { status: 'found'; orderNumber: string; phone: string }
  /** Wrong number, wrong phone or both: the same answer, so nothing can be learned from it. */
  | { status: 'not_found' }
  | { status: 'invalid'; fieldErrors: Partial<Record<LookupField, LookupFieldError>> }
  | { status: 'rate_limited'; retryAfterSeconds: number };

/**
 * Finds an order by its number and the phone number it was placed with.
 * Rate-limited per client address and per order number, so phone numbers
 * can't be tried one after another.
 */
export async function findOrder(
  input: { number: unknown; phone: unknown },
  context: { clientKey: string },
): Promise<FindOrderResult> {
  const { clientKey } = z.object({ clientKey: z.string().min(1).max(200) }).parse(context);
  const text = (value: unknown) => z.string().max(40).catch('').parse(value).trim();
  const numberText = text(input.number);
  const phoneText = text(input.phone);
  const number = normalizeOrderNumber(numberText);
  const phone = normalizeEthiopianMobile(phoneText);

  const fieldErrors: Partial<Record<LookupField, LookupFieldError>> = {};
  if (!number) fieldErrors.number = numberText ? 'number_invalid' : 'required';
  if (!phone) fieldErrors.phone = phoneText ? 'phone_invalid' : 'required';
  if (!number || !phone) return { status: 'invalid', fieldErrors };

  const limit = await consumeRateLimits([
    { rule: RATE_LIMITS.lookupPerAddress, identifier: clientKey },
    { rule: RATE_LIMITS.lookupPerOrder, identifier: number },
  ]);
  if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };

  const [order] = await getDb()
    .select({ number: orders.number })
    .from(orders)
    .where(and(eq(orders.number, number), eq(orders.customerPhone, phone)))
    .limit(1);
  return order ? { status: 'found', orderNumber: order.number, phone } : { status: 'not_found' };
}
