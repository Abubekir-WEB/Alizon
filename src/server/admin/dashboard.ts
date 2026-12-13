import 'server-only';
import { and, asc, count, eq, gte, isNotNull, isNull, lt, lte, min, or, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { deliverySlots, orders, payments, products } from '@/db/schema';
import { type LocalDate, localDate, localEndMinute, localMinuteOfDay, localTimeToUtc } from '@/lib/addis-time';
import { placesTakenSql } from '../delivery';
import { type AdminContext, authorize } from './auth';
import { LOW_STOCK } from './catalog';

// The admin start page's counts (Milestone 4, orders.view: owner and staff).

/** The dashboard lists delivery times 80% full or more that start within this many hours. */
const BUSY_SLOT_HOURS = 48;

export type BusySlot = {
  id: number;
  date: LocalDate;
  startMinute: number;
  endMinute: number;
  capacity: number;
  placesTaken: number;
};

export type Dashboard = {
  today: LocalDate;
  ordersToday: number;
  waitingPayment: number;
  oldestWaiting: Date | null;
  lowStock: number;
  /** Online payments Chapa confirmed that wait for an admin to look (Milestone 5). */
  paymentsToReview: number;
  busySlots: BusySlot[];
};

/**
 * The start page's counts: orders placed today (Addis Ababa date), orders
 * still waiting for payment and the oldest of them, products with low stock,
 * and the delivery times in the next 48 hours that are 80% full or more.
 */
export async function getDashboard(_input: Record<string, never>, context: AdminContext): Promise<Dashboard> {
  await authorize(context, 'orders.view');
  const now = context.now ?? new Date();
  const today = localDate(now);
  const db = getDb();
  const [{ ordersToday }] = await db
    .select({ ordersToday: count() })
    .from(orders)
    .where(gte(orders.createdAt, localTimeToUtc(today, 0)));
  const [waiting] = await db
    .select({ waitingPayment: count(), oldestWaiting: min(orders.createdAt) })
    .from(orders)
    .where(
      and(
        eq(orders.status, 'pending_payment'),
        or(isNull(orders.expiresAt), sql`${orders.expiresAt} > ${now.toISOString()}::timestamptz`),
      ),
    );
  const [{ paymentsToReview }] = await db
    .select({ paymentsToReview: count() })
    .from(payments)
    .where(eq(payments.status, 'needs_review'));
  const [{ lowStock }] = await db
    .select({ lowStock: count() })
    .from(products)
    .where(and(isNull(products.deletedAt), isNotNull(products.stockQuantity), lte(products.stockQuantity, LOW_STOCK)));
  const soon = await db
    .select({
      id: deliverySlots.id,
      startsAt: deliverySlots.startsAt,
      endsAt: deliverySlots.endsAt,
      capacity: deliverySlots.capacity,
      placesTaken: placesTakenSql(deliverySlots.id, now),
    })
    .from(deliverySlots)
    .where(
      and(
        eq(deliverySlots.isActive, true),
        gte(deliverySlots.endsAt, now),
        lt(deliverySlots.startsAt, new Date(now.getTime() + BUSY_SLOT_HOURS * 3_600_000)),
      ),
    )
    .orderBy(asc(deliverySlots.startsAt), asc(deliverySlots.id));
  return {
    today,
    ordersToday,
    waitingPayment: waiting.waitingPayment,
    oldestWaiting: waiting.oldestWaiting ? new Date(waiting.oldestWaiting) : null,
    lowStock,
    paymentsToReview,
    busySlots: soon
      // Integer math: taken / capacity >= 0.8 is 5 * taken >= 4 * capacity.
      .filter((slot) => slot.capacity > 0 && 5 * slot.placesTaken >= 4 * slot.capacity)
      .map((slot) => ({
        id: slot.id,
        date: localDate(slot.startsAt),
        startMinute: localMinuteOfDay(slot.startsAt),
        endMinute: localEndMinute(slot.startsAt, slot.endsAt),
        capacity: slot.capacity,
        placesTaken: slot.placesTaken,
      })),
  };
}
