// The delivery rules (Milestone 3), as plain functions: when a slot takes
// orders, which orders hold a place in it, the fee and minimum order, and the
// dated slots of a weekly template. The server (src/server/delivery.ts,
// src/server/checkout.ts) and the slot generator (src/db/delivery-slots.ts)
// use them; the unit tests pin them down. Node runs this file for the seed and
// jobs scripts, so its imports are relative with an extension.
import { addDays, isoWeekday, type LocalDate, localDate, localTimeToUtc } from './addis-time.ts';
import { sumSantim } from './money.ts';
import { type OrderStatus, PLACE_HOLDING_STATUSES } from './order-status.ts';

/** Days of delivery times the checkout offers: today and the next 6, so each weekday appears once. */
export const DELIVERY_DAYS_SHOWN = 7;

/** How many days ahead the slot generator keeps slots ready (it runs daily). */
export const SLOT_DAYS_AHEAD = 14;

const MINUTE = 60_000;

/** When orders for a slot close: `cutoffMinutes` before it starts. */
export function orderingClosesAt(slot: { startsAt: Date; cutoffMinutes: number }): Date {
  return new Date(slot.startsAt.getTime() - slot.cutoffMinutes * MINUTE);
}

/**
 * A slot takes orders while it is active and its cutoff hasn't passed (at
 * the cutoff itself it still does). A cutoff of 0 closes it when it starts.
 */
export function isSlotOpen(slot: { startsAt: Date; cutoffMinutes: number; isActive: boolean }, now: Date): boolean {
  return slot.isActive && now.getTime() <= orderingClosesAt(slot).getTime();
}

/**
 * An order holds a place in its slot once paid (also while packed, on its way
 * and delivered), or while waiting for payment (a cash order: for its
 * confirming call) and not past `expiresAt` (none: it doesn't expire). Cancelled and expired orders don't, so their
 * place is free again at once, before the expiry job runs. The SQL in
 * src/server/delivery.ts (placesTakenSql) is the same rule.
 */
export function holdsSlotPlace(order: { status: string; expiresAt: Date | null }, now: Date): boolean {
  if (PLACE_HOLDING_STATUSES.includes(order.status as OrderStatus)) return true;
  return (
    (order.status === 'pending_payment' || order.status === 'awaiting_delivery_payment') &&
    (order.expiresAt === null || order.expiresAt.getTime() > now.getTime())
  );
}

export type SlotRules = {
  startsAt: Date;
  cutoffMinutes: number;
  isActive: boolean;
  capacity: number;
  zoneIds: readonly number[];
};

/**
 * Whether a slot can take one more order for an area now: `open`, `full`
 * (every place is held), or `closed` (inactive, past its cutoff, or not
 * serving that area).
 */
export function slotAvailability(
  slot: SlotRules,
  { zoneId, placesTaken, now }: { zoneId: number; placesTaken: number; now: Date },
): 'open' | 'full' | 'closed' {
  if (!slot.zoneIds.includes(zoneId) || !isSlotOpen(slot, now)) return 'closed';
  return placesTaken < slot.capacity ? 'open' : 'full';
}

/**
 * The slots a shopper in `zoneId` can choose now, in time order: open, with a
 * free place, and starting before the end of the days shown (Addis Ababa dates).
 */
export function availableSlots<T extends SlotRules & { placesTaken: number }>(
  slots: readonly T[],
  { zoneId, now }: { zoneId: number; now: Date },
): T[] {
  const end = shownDaysEnd(now).getTime();
  return slots
    .filter((slot) => slot.startsAt.getTime() < end)
    .filter((slot) => slotAvailability(slot, { zoneId, placesTaken: slot.placesTaken, now }) === 'open')
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

/** The instant the days shown end: midnight in Addis Ababa after today + 6 days. */
export function shownDaysEnd(now: Date): Date {
  return localTimeToUtc(addDays(localDate(now), DELIVERY_DAYS_SHOWN), 0);
}

/**
 * "Order within 1 h 20 min": the minutes left before a slot stops taking
 * orders, rounded down to 5, only when that is under 3 hours away (and at
 * least 5 minutes). Null otherwise: no countdown is shown. The caller shows it
 * only for a slot that starts today.
 */
export function orderWithinMinutes(closesAt: Date, now: Date): number | null {
  const left = closesAt.getTime() - now.getTime();
  if (left >= 3 * 60 * MINUTE) return null;
  const minutes = Math.floor(left / (5 * MINUTE)) * 5;
  return minutes >= 5 ? minutes : null;
}

export type DeliveryTotals = {
  feeSantim: number;
  totalSantim: number;
  /** How much more the items must cost for the area's minimum order (0: reached). */
  shortfallSantim: number;
  /** How much more for free delivery (0: free now); null when the area has no free delivery. */
  freeDeliveryShortfallSantim: number | null;
};

/**
 * Delivery fee, total and the amounts missing for the minimum order and for
 * free delivery, in santim. Both apply to the items (the subtotal), not the
 * fee. At or over the area's free-delivery amount the fee is 0. The cart and
 * checkout both price through this one function (src/server/cart.ts).
 */
export function deliveryTotals(
  subtotalSantim: number,
  zone: { feeSantim: number; minimumOrderSantim: number; freeDeliveryOverSantim: number | null },
): DeliveryTotals {
  const shortfallSantim = Math.max(0, sumSantim([zone.minimumOrderSantim, -subtotalSantim]));
  const freeDeliveryShortfallSantim =
    zone.freeDeliveryOverSantim === null ? null : Math.max(0, sumSantim([zone.freeDeliveryOverSantim, -subtotalSantim]));
  const feeSantim = freeDeliveryShortfallSantim === 0 ? 0 : zone.feeSantim;
  return {
    feeSantim,
    totalSantim: sumSantim([subtotalSantim, feeSantim]),
    shortfallSantim,
    freeDeliveryShortfallSantim,
  };
}

export type SlotTemplateTimes = { weekday: number; startMinute: number; endMinute: number };

/**
 * The dated slots of a weekly template for the `days` Addis Ababa dates from
 * `from`: each date on the template's weekday, at its clock times, in UTC.
 */
export function templateOccurrences(
  template: SlotTemplateTimes,
  from: LocalDate,
  days: number,
): { date: LocalDate; startsAt: Date; endsAt: Date }[] {
  const occurrences = [];
  for (let offset = 0; offset < days; offset++) {
    const date = addDays(from, offset);
    if (isoWeekday(date) !== template.weekday) continue;
    occurrences.push({
      date,
      startsAt: localTimeToUtc(date, template.startMinute),
      endsAt: localTimeToUtc(date, template.endMinute),
    });
  }
  return occurrences;
}
