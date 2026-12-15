// Releasing orders. An order that was not paid in time (`expires_at`)
// expires (Milestone 3); an admin can cancel one that is waiting for payment,
// paid or being packed (Milestone 4, src/lib/order-status.ts). Its delivery-slot
// place is free as soon as its status changes (an expired order's place even
// as soon as `expires_at` passes, see holdsSlotPlace in
// src/lib/delivery-rules.ts), and the packs it took from counted stock go back.
// The job route (src/app/api/jobs/expire-orders) and `npm run jobs` call
// expireOrders(); Node runs this file for the latter, so its imports are
// relative with an extension, and nothing here may import `server-only`.
import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import { queueNotificationRows } from './notification-queue.ts';
import * as schema from './schema/index.ts';

type Db = NeonDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export type ReleaseActor = { actorType: 'customer' | 'admin' | 'system'; actorId: string | null };

/** The expiry job's audit log actor. */
export const SYSTEM_ACTOR: ReleaseActor = { actorType: 'system', actorId: null };

/** The statuses an order may be released from: only unpaid ones expire. */
const RELEASABLE_FROM = {
  expired: ['pending_payment', 'awaiting_delivery_payment'],
  // 'out_for_delivery': a cash order the customer refused at the door.
  cancelled: ['pending_payment', 'awaiting_delivery_payment', 'paid', 'packing', 'out_for_delivery'],
} as const satisfies Record<'expired' | 'cancelled', readonly (typeof schema.orderStatusEnum.enumValues)[number][]>;

type ReleasableStatus = (typeof RELEASABLE_FROM)[keyof typeof RELEASABLE_FROM][number];

/**
 * Moves orders to `to` (expired: only unpaid ones; cancelled: also paid and
 * packed ones) and puts the packs they took back into counted stock, with
 * audit log entries, inside the caller's transaction. The caller has locked
 * the order rows (FOR UPDATE) and read their status in that lock. Products are
 * locked in id order, as placing an order does, so two releases can't
 * deadlock. `reason` (a cancellation's) goes into the order's audit entry.
 */
export async function releaseOrders(
  tx: Tx,
  lockedOrders: readonly { id: number; number: string; status?: ReleasableStatus }[],
  { to, actor, reason }: { to: 'expired' | 'cancelled'; actor: ReleaseActor; reason?: string },
): Promise<void> {
  if (lockedOrders.length === 0) return;
  const ids = lockedOrders.map((order) => order.id);
  const numberById = new Map(lockedOrders.map((order) => [order.id, order.number]));

  const items = await tx
    .select({
      orderId: schema.orderItems.orderId,
      productId: schema.orderItems.productId,
      quantity: schema.orderItems.quantity,
    })
    .from(schema.orderItems)
    .where(and(inArray(schema.orderItems.orderId, ids), eq(schema.orderItems.takenFromStock, true)));
  const returned = new Map<number, { quantity: number; orders: string[] }>();
  for (const item of items) {
    const entry = returned.get(item.productId) ?? { quantity: 0, orders: [] };
    entry.quantity += item.quantity;
    entry.orders.push(numberById.get(item.orderId) ?? String(item.orderId));
    returned.set(item.productId, entry);
  }

  const audit: (typeof schema.auditLog.$inferInsert)[] = [];
  if (returned.size > 0) {
    const products = await tx
      .select({ id: schema.products.id, stockQuantity: schema.products.stockQuantity })
      .from(schema.products)
      .where(inArray(schema.products.id, [...returned.keys()]))
      .orderBy(asc(schema.products.id))
      .for('update');
    for (const product of products) {
      // Stock no longer counted (e.g. switched to fresh produce): nothing to put back.
      if (product.stockQuantity === null) continue;
      const { quantity, orders } = returned.get(product.id) as { quantity: number; orders: string[] };
      const [updated] = await tx
        .update(schema.products)
        .set({ stockQuantity: sql`${schema.products.stockQuantity} + ${quantity}` })
        .where(eq(schema.products.id, product.id))
        .returning({ stockQuantity: schema.products.stockQuantity });
      audit.push({
        ...actor,
        action: 'stock.restored',
        entityType: 'product',
        entityId: String(product.id),
        before: { stockQuantity: product.stockQuantity },
        after: { stockQuantity: updated.stockQuantity, orders },
      });
    }
  }

  const changed = await tx
    .update(schema.orders)
    .set({ status: to })
    .where(and(inArray(schema.orders.id, ids), inArray(schema.orders.status, [...RELEASABLE_FROM[to]])))
    .returning({ id: schema.orders.id });
  // The rows are locked, so this can't happen; if it does, nothing is saved.
  if (changed.length !== ids.length) throw new Error('An order changed while it was being released.');
  // A payment still waiting for its customer ends with the order. A Chapa
  // checkout the customer still pays later is caught when Chapa is asked: an
  // expired or cancelled order is never fulfilled, it goes to review
  // (src/server/payments/apply.ts).
  const open = await tx
    .select({
      id: schema.payments.id,
      orderId: schema.payments.orderId,
      status: schema.payments.status,
    })
    .from(schema.payments)
    .where(and(inArray(schema.payments.orderId, ids), inArray(schema.payments.status, ['created', 'pending'])))
    .for('update');
  if (open.length > 0) {
    await tx
      .update(schema.payments)
      .set({ status: to })
      .where(inArray(schema.payments.id, open.map((payment) => payment.id)));
    for (const payment of open) {
      audit.push({
        ...actor,
        action: `payment.${to}`,
        entityType: 'payment',
        entityId: String(payment.id),
        before: { status: payment.status, order: numberById.get(payment.orderId) },
        after: { status: to },
      });
    }
  }
  for (const order of lockedOrders) {
    audit.push({
      ...actor,
      action: `order.${to}`,
      entityType: 'order',
      entityId: order.number,
      before: { status: order.status ?? 'pending_payment' },
      after: reason ? { status: to, reason } : { status: to },
    });
  }
  await tx.insert(schema.auditLog).values(audit);
  // The customer's "cancelled" message (an expired order is told it was cancelled too).
  for (const order of lockedOrders) {
    await queueNotificationRows(tx, { orderId: order.id, from: order.status ?? 'pending_payment', to });
  }
}

/**
 * Expires up to `limit` unpaid orders whose `expires_at` has passed, oldest
 * first, in one transaction. Orders another transaction holds right now (an
 * order being paid, a second run of this job) are skipped and left for the
 * next run (SKIP LOCKED). Returns the numbers of the orders it expired.
 */
export async function expireOrders(db: Db, { now, limit = 100 }: { now: Date; limit?: number }): Promise<string[]> {
  return db.transaction(async (tx) => {
    const due = await tx
      .select({ id: schema.orders.id, number: schema.orders.number, status: schema.orders.status })
      .from(schema.orders)
      .where(
        and(
          inArray(schema.orders.status, ['pending_payment', 'awaiting_delivery_payment']),
          lte(schema.orders.expiresAt, now),
        ),
      )
      .orderBy(asc(schema.orders.expiresAt), asc(schema.orders.id))
      .limit(limit)
      .for('update', { skipLocked: true });
    await releaseOrders(
      tx,
      due.map((order) => ({ ...order, status: order.status as 'pending_payment' | 'awaiting_delivery_payment' })),
      { to: 'expired', actor: SYSTEM_ACTOR },
    );
    return due.map((order) => order.number);
  });
}
