import type { OrderStatus } from './order-status';

// Which messages an order change sends (Milestone 6), and when a failed send
// is tried again. No imports beyond types: the database enum mirrors the list.

export const NOTIFICATION_EVENTS = [
  'order_placed',
  'payment_received',
  'bank_transfer_confirmed',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'payment_needs_review',
  'tracking_link',
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

/** Events the customer gets, so the owner can word them per language. */
export const CUSTOMER_EVENTS = [
  'order_placed',
  'payment_received',
  'bank_transfer_confirmed',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'tracking_link',
] as const satisfies readonly NotificationEvent[];
export type CustomerEvent = (typeof CUSTOMER_EVENTS)[number];

export type NotificationAudience = 'customer' | 'staff';
export type NotificationTarget = { event: NotificationEvent; audience: NotificationAudience };

export function isCustomerEvent(value: unknown): value is CustomerEvent {
  return typeof value === 'string' && (CUSTOMER_EVENTS as readonly string[]).includes(value);
}

/**
 * The messages an order change sends. `from` is null when the order is placed.
 * Packing and "back to packing" send nothing; an expired order is told it was
 * cancelled.
 */
export function eventsFor(
  from: OrderStatus | null,
  to: OrderStatus,
  paymentMethod: 'chapa' | 'bank_transfer' | 'cash_on_delivery',
): NotificationTarget[] {
  if (from === null) {
    return [
      { event: 'order_placed', audience: 'customer' },
      { event: 'order_placed', audience: 'staff' },
    ];
  }
  if (from === to) return [];
  switch (to) {
    case 'paid':
      return [{ event: paymentMethod === 'bank_transfer' ? 'bank_transfer_confirmed' : 'payment_received', audience: 'customer' }];
    case 'out_for_delivery':
      return [{ event: 'out_for_delivery', audience: 'customer' }];
    case 'delivered':
      return [{ event: 'delivered', audience: 'customer' }];
    case 'cancelled':
    case 'expired':
      return [{ event: 'cancelled', audience: 'customer' }];
    default:
      return [];
  }
}

/** Tries before a message is marked failed (the admin can still retry it). */
export const MAX_SEND_ATTEMPTS = 6;

/** Minutes to wait after the `attempts`-th failed try: 1, 2, 4, 8, 16, 32. */
export function retryDelayMinutes(attempts: number): number {
  return 2 ** Math.min(Math.max(attempts, 1) - 1, 5);
}

/** When the next try is due, or null when the message is out of tries. */
export function nextAttemptAt(attempts: number, now: Date): Date | null {
  if (attempts >= MAX_SEND_ATTEMPTS) return null;
  return new Date(now.getTime() + retryDelayMinutes(attempts) * 60_000);
}
