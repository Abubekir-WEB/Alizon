import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { orderItems, orders } from '@/db/schema';
import { type LocalDate, localDate, localEndMinute, localMinuteOfDay } from '@/lib/addis-time';
import { normalizeOrderNumber } from '@/lib/order-number';
import { maskEthiopianMobile, normalizeEthiopianMobile } from '@/lib/phone';
import type { SizeUnit } from '@/lib/units';
import type { OrderStatus } from '@/lib/order-status';
import { grantedOrderNumbers } from './order-access';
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

export type OrderView = {
  number: string;
  status: OrderStatus;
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
};

/**
 * The order, if this browser may see it (`orderAccess` is the access cookie's
 * value); otherwise null, whether or not the order exists.
 */
export async function getOrder(
  input: { number: unknown },
  context: { orderAccess: string | null | undefined },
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

  return {
    number: order.number,
    status: order.status,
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
  };
}

export type LookupField = 'number' | 'phone';
export type LookupFieldError = 'required' | 'number_invalid' | 'phone_invalid';

export type FindOrderResult =
  | { status: 'found'; orderNumber: string }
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
  return order ? { status: 'found', orderNumber: order.number } : { status: 'not_found' };
}
