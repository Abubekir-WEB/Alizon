import { describe, expect, it } from 'vitest';
import { localTimeToUtc } from './addis-time';
import {
  availableSlots,
  deliveryTotals,
  orderWithinMinutes,
  holdsSlotPlace,
  isSlotOpen,
  shownDaysEnd,
  slotAvailability,
  templateOccurrences,
} from './delivery-rules';

const at = (iso: string) => new Date(iso);
const MINUTE = 60_000;

describe('delivery fee and minimum order', () => {
  const zone = { feeSantim: 3000, minimumOrderSantim: 20000, freeDeliveryOverSantim: null };

  it('adds the fee to the items for the total', () => {
    expect(deliveryTotals(25000, zone)).toEqual({
      feeSantim: 3000,
      totalSantim: 28000,
      shortfallSantim: 0,
      freeDeliveryShortfallSantim: null,
    });
  });

  it('counts the items, not the fee, toward the minimum order', () => {
    // ETB 199.99 of items plus a ETB 30 fee is still 1 santim short.
    expect(deliveryTotals(19999, zone)).toMatchObject({ feeSantim: 3000, totalSantim: 22999, shortfallSantim: 1 });
    expect(deliveryTotals(20000, zone).shortfallSantim).toBe(0);
    expect(deliveryTotals(0, zone).shortfallSantim).toBe(20000);
  });

  it('handles an area without a fee or a minimum', () => {
    expect(deliveryTotals(4500, { feeSantim: 0, minimumOrderSantim: 0, freeDeliveryOverSantim: null })).toEqual({
      feeSantim: 0,
      totalSantim: 4500,
      shortfallSantim: 0,
      freeDeliveryShortfallSantim: null,
    });
  });

  it('makes delivery free at the area\'s free-delivery amount, not below it', () => {
    const free = { ...zone, freeDeliveryOverSantim: 100000 };
    // One santim short: the fee is paid, and the shopper is told how much is missing.
    expect(deliveryTotals(99999, free)).toEqual({
      feeSantim: 3000,
      totalSantim: 102999,
      shortfallSantim: 0,
      freeDeliveryShortfallSantim: 1,
    });
    expect(deliveryTotals(100000, free)).toEqual({
      feeSantim: 0,
      totalSantim: 100000,
      shortfallSantim: 0,
      freeDeliveryShortfallSantim: 0,
    });
    expect(deliveryTotals(250000, free)).toMatchObject({ feeSantim: 0, totalSantim: 250000 });
    // The total is always the items plus the fee (the orders table checks the same).
    for (const subtotal of [0, 1, 99999, 100000, 100001]) {
      const totals = deliveryTotals(subtotal, free);
      expect(totals.totalSantim).toBe(subtotal + totals.feeSantim);
    }
  });

  it('refuses amounts that are not whole santim', () => {
    expect(() => deliveryTotals(100.5, zone)).toThrow(TypeError);
    expect(() => deliveryTotals(100, { feeSantim: 0.1, minimumOrderSantim: 0, freeDeliveryOverSantim: null })).toThrow(TypeError);
    expect(() => deliveryTotals(100, { ...zone, freeDeliveryOverSantim: 0.5 })).toThrow(TypeError);
  });
});

describe('order-within countdown', () => {
  const closes = at('2026-12-10T09:00:00Z');
  const before = (minutes: number) => new Date(closes.getTime() - minutes * MINUTE);

  it('rounds down to 5 minutes, only under 3 hours before the cutoff', () => {
    expect(orderWithinMinutes(closes, before(180))).toBeNull();
    expect(orderWithinMinutes(closes, before(179.9))).toBe(175);
    expect(orderWithinMinutes(closes, before(84))).toBe(80);
    expect(orderWithinMinutes(closes, before(5))).toBe(5);
  });

  it('shows nothing in the last 5 minutes or after the cutoff', () => {
    expect(orderWithinMinutes(closes, before(4.9))).toBeNull();
    expect(orderWithinMinutes(closes, before(0))).toBeNull();
    expect(orderWithinMinutes(closes, before(-10))).toBeNull();
  });
});

describe('slot cutoff', () => {
  const slot = { startsAt: at('2026-12-10T06:00:00Z'), cutoffMinutes: 120, isActive: true };

  it('takes orders until the cutoff, at the cutoff itself too', () => {
    const cutoff = at('2026-12-10T04:00:00Z');
    expect(isSlotOpen(slot, new Date(cutoff.getTime() - MINUTE))).toBe(true);
    expect(isSlotOpen(slot, cutoff)).toBe(true);
    expect(isSlotOpen(slot, new Date(cutoff.getTime() + 1))).toBe(false);
  });

  it('closes a slot without a cutoff when it starts, and never takes orders once it started', () => {
    const noCutoff = { ...slot, cutoffMinutes: 0 };
    expect(isSlotOpen(noCutoff, slot.startsAt)).toBe(true);
    expect(isSlotOpen(noCutoff, new Date(slot.startsAt.getTime() + 1))).toBe(false);
  });

  it('never opens an inactive slot', () => {
    expect(isSlotOpen({ ...slot, isActive: false }, at('2026-12-01T00:00:00Z'))).toBe(false);
  });
});

describe('places in a slot', () => {
  const now = at('2026-12-09T08:00:00Z');

  it('are held by paid orders and by unpaid orders that have not expired', () => {
    expect(holdsSlotPlace({ status: 'paid', expiresAt: null }, now)).toBe(true);
    expect(holdsSlotPlace({ status: 'paid', expiresAt: at('2026-12-09T07:00:00Z') }, now)).toBe(true);
    expect(holdsSlotPlace({ status: 'pending_payment', expiresAt: null }, now)).toBe(true);
    expect(holdsSlotPlace({ status: 'pending_payment', expiresAt: at('2026-12-09T08:00:01Z') }, now)).toBe(true);
  });

  it('stay taken while an order is packed, on its way and after delivery', () => {
    for (const status of ['packing', 'out_for_delivery', 'delivered']) {
      expect(holdsSlotPlace({ status, expiresAt: at('2026-12-09T07:00:00Z') }, now), status).toBe(true);
    }
  });

  it('are free again once an unpaid order is past its time, cancelled or expired', () => {
    expect(holdsSlotPlace({ status: 'pending_payment', expiresAt: now }, now)).toBe(false);
    expect(holdsSlotPlace({ status: 'cancelled', expiresAt: null }, now)).toBe(false);
    expect(holdsSlotPlace({ status: 'expired', expiresAt: at('2026-12-09T07:00:00Z') }, now)).toBe(false);
  });
});

describe('which slots a shopper can choose', () => {
  const now = at('2026-12-09T08:00:00Z'); // Wednesday 11:00 in Addis Ababa
  const slot = (id: number, startsAt: string, extra: Partial<{ capacity: number; placesTaken: number; isActive: boolean; zoneIds: number[] }> = {}) => ({
    id,
    startsAt: at(startsAt),
    cutoffMinutes: 120,
    isActive: true,
    capacity: 10,
    placesTaken: 0,
    zoneIds: [1, 2],
    ...extra,
  });

  it('shows only open slots of the area with a free place, in time order', () => {
    const slots = [
      slot(1, '2026-12-10T12:00:00Z'), // tomorrow afternoon
      slot(2, '2026-12-10T06:00:00Z'), // tomorrow morning
      slot(3, '2026-12-09T09:00:00Z'), // today 12:00: closed at 10:00
      slot(4, '2026-12-09T12:00:00Z'), // today 15:00: open until 13:00
      slot(5, '2026-12-11T06:00:00Z', { isActive: false }),
      slot(6, '2026-12-11T12:00:00Z', { placesTaken: 10 }), // full
      slot(7, '2026-12-12T06:00:00Z', { zoneIds: [2] }), // another area
      slot(8, '2026-12-12T12:00:00Z', { capacity: 1, placesTaken: 0 }),
    ];
    expect(availableSlots(slots, { zoneId: 1, now }).map((s) => s.id)).toEqual([4, 2, 1, 8]);
    expect(availableSlots(slots, { zoneId: 2, now }).map((s) => s.id)).toEqual([4, 2, 1, 7, 8]);
  });

  it('says why a slot can’t take an order', () => {
    expect(slotAvailability(slot(1, '2026-12-10T06:00:00Z'), { zoneId: 1, placesTaken: 9, now })).toBe('open');
    expect(slotAvailability(slot(1, '2026-12-10T06:00:00Z'), { zoneId: 1, placesTaken: 10, now })).toBe('full');
    expect(slotAvailability(slot(1, '2026-12-10T06:00:00Z'), { zoneId: 3, placesTaken: 0, now })).toBe('closed');
    expect(slotAvailability(slot(1, '2026-12-09T09:00:00Z'), { zoneId: 1, placesTaken: 0, now })).toBe('closed');
    // A slot with capacity 0 takes no orders.
    expect(slotAvailability(slot(1, '2026-12-10T06:00:00Z', { capacity: 0 }), { zoneId: 1, placesTaken: 0, now })).toBe('full');
  });

  it('shows today and the next 6 days, ending at midnight in Addis Ababa', () => {
    expect(shownDaysEnd(now).toISOString()).toBe('2026-12-15T21:00:00.000Z'); // 16 Dec 00:00 there
    // Just after midnight in Addis Ababa (21:30 UTC) it is already the next day there.
    expect(shownDaysEnd(at('2026-12-09T21:30:00Z')).toISOString()).toBe('2026-12-16T21:00:00.000Z');
    const slots = [slot(1, '2026-12-15T20:59:00Z'), slot(2, '2026-12-15T21:00:00Z')];
    expect(availableSlots(slots, { zoneId: 1, now }).map((s) => s.id)).toEqual([1]);
  });
});

describe('weekly slot templates', () => {
  it('give each date on their weekday, at Addis Ababa clock times, in UTC', () => {
    // Monday 09:00-11:00, for 14 days from Wednesday 9 December 2026.
    const monday = { weekday: 1, startMinute: 9 * 60, endMinute: 11 * 60 };
    expect(templateOccurrences(monday, '2026-12-09', 14)).toEqual([
      { date: '2026-12-14', startsAt: at('2026-12-14T06:00:00Z'), endsAt: at('2026-12-14T08:00:00Z') },
      { date: '2026-12-21', startsAt: at('2026-12-21T06:00:00Z'), endsAt: at('2026-12-21T08:00:00Z') },
    ]);
  });

  it('keep a slot just after midnight on its own Addis Ababa date, though its UTC date is the day before', () => {
    // Thursday 00:30-02:00 there is Wednesday 21:30-23:00 UTC.
    const lateNight = { weekday: 4, startMinute: 30, endMinute: 120 };
    expect(templateOccurrences(lateNight, '2026-12-09', 2)).toEqual([
      { date: '2026-12-10', startsAt: at('2026-12-09T21:30:00Z'), endsAt: at('2026-12-09T23:00:00Z') },
    ]);
    expect(localTimeToUtc('2026-12-10', 30).getUTCDate()).toBe(9);
  });

  it('can end a slot at midnight', () => {
    const evening = { weekday: 3, startMinute: 22 * 60, endMinute: 1440 };
    expect(templateOccurrences(evening, '2026-12-09', 1)).toEqual([
      { date: '2026-12-09', startsAt: at('2026-12-09T19:00:00Z'), endsAt: at('2026-12-09T21:00:00Z') },
    ]);
  });
});
