// Order statuses and the changes allowed between them (Milestone 4). The
// server enforces these (src/server/admin/orders.ts); the admin pages only
// offer what is allowed here. No imports: the database schema mirrors the list.

export const ORDER_STATUSES = [
  'pending_payment',
  'paid',
  'packing',
  'out_for_delivery',
  'delivered',
  'cancelled',
  'expired',
  'awaiting_delivery_payment',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/**
 * Every change an admin may make, by current status. Two of them have their
 * own path, never the general "change status":
 * - `paid`: only "Mark bank transfer as paid", with the bank's reference
 *   (later also a verified Chapa webhook). CLAUDE.md "Payments and order status".
 * - `cancelled`: only "Cancel order", with a reason; it gives back stock and
 *   frees the delivery place in the same transaction.
 * `expired` is set only by the expiry job, never by an admin.
 * `awaiting_delivery_payment` (Milestone 5) is a cash-on-delivery order that
 * is placed and not yet packed; it never becomes `paid`: the cash is marked
 * collected when the order is delivered (src/server/payments/cod.ts), and a
 * new customer's order must first be confirmed by phone before packing.
 */
const ALLOWED: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ['paid', 'cancelled'],
  awaiting_delivery_payment: ['packing', 'cancelled'],
  paid: ['packing', 'cancelled'],
  packing: ['out_for_delivery', 'cancelled'],
  // Not delivered (no one home): back to packing, to go out again.
  out_for_delivery: ['delivered', 'packing'],
  delivered: [],
  cancelled: [],
  expired: [],
};

/** Statuses only reached through their own path (see ALLOWED). */
const OWN_PATH: ReadonlySet<OrderStatus> = new Set(['paid', 'cancelled', 'expired']);

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

/** True when an admin may move an order from `from` to `to` in any way. */
export function isAllowedTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED[from].includes(to);
}

/** The statuses "change status" offers from `from` (never paid, cancelled or expired). */
export function nextStatuses(from: OrderStatus): OrderStatus[] {
  return ALLOWED[from].filter((status) => !OWN_PATH.has(status));
}

/** True when "change status" may move an order from `from` to `to`. */
export function canChangeStatus(from: OrderStatus, to: OrderStatus): boolean {
  return nextStatuses(from).includes(to);
}

export function canMarkPaid(from: OrderStatus): boolean {
  return isAllowedTransition(from, 'paid');
}

export function canCancel(from: OrderStatus): boolean {
  return isAllowedTransition(from, 'cancelled');
}

export type OrderPaymentMethod = 'bank_transfer' | 'chapa' | 'cash_on_delivery';

/**
 * Cancelling, by payment method: a cash-on-delivery order can also be
 * cancelled while out for delivery (the customer refused it at the door).
 */
export function canCancelOrder(from: OrderStatus, method: OrderPaymentMethod): boolean {
  return canCancel(from) || (method === 'cash_on_delivery' && from === 'out_for_delivery');
}

/**
 * "Change status" by payment method: a cash order is delivered only through
 * "Delivered, cash collected", which records the money, never as a plain
 * status change.
 */
export function canChangeStatusFor(from: OrderStatus, to: OrderStatus, method: OrderPaymentMethod): boolean {
  if (method === 'cash_on_delivery' && to === 'delivered') return false;
  return canChangeStatus(from, to);
}

/** The buttons "change status" offers for an order, by status and payment method. */
export function nextStatusesFor(from: OrderStatus, method: OrderPaymentMethod): OrderStatus[] {
  return nextStatuses(from).filter((to) => canChangeStatusFor(from, to, method));
}

/**
 * Statuses that hold the order's delivery place for good. A waiting order
 * (`pending_payment`, or a cash order `awaiting_delivery_payment` that still
 * needs its confirming call) holds it too, until its `expires_at` (holdsSlotPlace() in
 * src/lib/delivery-rules.ts, placesTakenSql() in src/server/delivery.ts).
 */
export const PLACE_HOLDING_STATUSES: readonly OrderStatus[] = ['paid', 'packing', 'out_for_delivery', 'delivered'];
