// Queuing messages (Milestone 6). Rows are written in the caller's
// transaction, so they exist exactly when the order change does; sending
// happens after the commit (src/server/notifications/send.ts), so a failed
// send can never block or undo an order. Node runs this file for
// `npm run jobs` (through ./order-release.ts), so its imports are relative
// with an extension, and nothing here may import `server-only`.
import { and, eq, max } from 'drizzle-orm';
import type { NeonDatabase } from 'drizzle-orm/neon-serverless';
import { eventsFor, type NotificationEvent, type NotificationTarget } from '../lib/notifications.ts';
import * as schema from './schema/index.ts';

type Db = NeonDatabase<typeof schema>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type OrderStatus = (typeof schema.orderStatusEnum.enumValues)[number];

/** Template values saved with a message: no name, phone or address. */
export type NotificationPayload = {
  number: string;
  totalSantim: number;
  paymentMethod: 'chapa' | 'bank_transfer' | 'cash_on_delivery';
  /** English area name, for staff alerts. */
  zoneName: string | null;
  startsAt: string | null;
  endsAt: string | null;
};

/**
 * Channels that never send by themselves: the row waits as `ready` until
 * staff send it by hand (the admin order page opens Telegram with the
 * message filled in) and mark it sent.
 */
export const MANUAL_CHANNELS: ReadonlySet<string> = new Set(['telegram-link']);

/** The channel for customer messages: NOTIFY_CUSTOMER_CHANNEL, default the manual Telegram link. */
export function customerChannelId(): string {
  return process.env.NOTIFY_CUSTOMER_CHANNEL?.trim() || 'telegram-link';
}

/** The channel for staff alerts: NOTIFY_STAFF_CHANNEL, default the Telegram bot; "none" turns them off. */
export function staffChannelId(): string {
  return process.env.NOTIFY_STAFF_CHANNEL?.trim() || 'telegram-bot';
}

/** Events that may happen more than once for one order: each gets the next sequence number. */
const REPEATABLE: ReadonlySet<NotificationEvent> = new Set(['tracking_link', 'payment_needs_review']);

export type OrderChange = { orderId: number } & ({ from: OrderStatus | null; to: OrderStatus } | { event: NotificationEvent });

/**
 * Queues the messages for an order change: either a change of status (`from`
 * null when the order is placed) or one event. Duplicates (a repeated webhook)
 * are ignored. Returns how many rows were added.
 */
export async function queueNotificationRows(tx: Tx, change: OrderChange): Promise<number> {
  const [order] = await tx
    .select({
      number: schema.orders.number,
      locale: schema.orders.locale,
      totalSantim: schema.orders.totalSantim,
      paymentMethod: schema.orders.paymentMethod,
      zoneName: schema.orders.deliveryZoneNameEn,
      startsAt: schema.orders.deliveryStartsAt,
      endsAt: schema.orders.deliveryEndsAt,
    })
    .from(schema.orders)
    .where(eq(schema.orders.id, change.orderId));
  if (!order) return 0;

  const targets: NotificationTarget[] =
    'event' in change
      ? [{ event: change.event, audience: change.event === 'payment_needs_review' ? 'staff' : 'customer' }]
      : eventsFor(change.from, change.to, order.paymentMethod);
  if (targets.length === 0) return 0;

  const payload: NotificationPayload = {
    number: order.number,
    totalSantim: order.totalSantim,
    paymentMethod: order.paymentMethod,
    zoneName: order.zoneName,
    startsAt: order.startsAt?.toISOString() ?? null,
    endsAt: order.endsAt?.toISOString() ?? null,
  };
  const rows: (typeof schema.notifications.$inferInsert)[] = [];
  for (const { event, audience } of targets) {
    const channel = audience === 'customer' ? customerChannelId() : staffChannelId();
    let sequence = 0;
    if (REPEATABLE.has(event)) {
      const [last] = await tx
        .select({ sequence: max(schema.notifications.sequence) })
        .from(schema.notifications)
        .where(
          and(
            eq(schema.notifications.orderId, change.orderId),
            eq(schema.notifications.event, event),
            eq(schema.notifications.audience, audience),
          ),
        );
      sequence = last?.sequence == null ? 0 : last.sequence + 1;
    }
    rows.push({
      orderId: change.orderId,
      event,
      audience,
      channel,
      // Staff read English; the customer gets the language they ordered in.
      locale: audience === 'customer' ? order.locale : 'en',
      payload,
      status: channel === 'none' ? 'skipped' : MANUAL_CHANNELS.has(channel) ? 'ready' : 'pending',
      sequence,
    });
  }
  const added = await tx.insert(schema.notifications).values(rows).onConflictDoNothing().returning({ id: schema.notifications.id });
  return added.length;
}
