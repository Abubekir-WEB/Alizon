import { describe, expect, it } from 'vitest';
import { eventsFor, MAX_SEND_ATTEMPTS, nextAttemptAt, retryDelayMinutes } from './notifications';
import { ORDER_STATUSES, type OrderStatus } from './order-status';

const METHODS = ['chapa', 'bank_transfer', 'cash_on_delivery'] as const;

describe('which messages an order change sends', () => {
  it('tells the customer and staff when an order is placed, whatever the method', () => {
    for (const method of METHODS) {
      for (const first of ['pending_payment', 'awaiting_delivery_payment'] as const) {
        expect(eventsFor(null, first, method)).toEqual([
          { event: 'order_placed', audience: 'customer' },
          { event: 'order_placed', audience: 'staff' },
        ]);
      }
    }
  });

  it('names the payment by its method', () => {
    expect(eventsFor('pending_payment', 'paid', 'chapa')).toEqual([{ event: 'payment_received', audience: 'customer' }]);
    expect(eventsFor('pending_payment', 'paid', 'bank_transfer')).toEqual([
      { event: 'bank_transfer_confirmed', audience: 'customer' },
    ]);
  });

  it('sends one customer message for each step a customer cares about, none for packing', () => {
    const expected: Partial<Record<OrderStatus, string>> = {
      out_for_delivery: 'out_for_delivery',
      delivered: 'delivered',
      cancelled: 'cancelled',
      expired: 'cancelled',
    };
    for (const method of METHODS) {
      for (const from of ORDER_STATUSES) {
        for (const to of ORDER_STATUSES) {
          if (from === to || to === 'paid') continue;
          const events = eventsFor(from, to, method);
          if (expected[to]) expect(events, `${from} -> ${to}`).toEqual([{ event: expected[to], audience: 'customer' }]);
          else expect(events, `${from} -> ${to}`).toEqual([]);
        }
      }
    }
  });

  it('sends nothing when the status does not change', () => {
    for (const status of ORDER_STATUSES) expect(eventsFor(status, status, 'chapa')).toEqual([]);
  });
});

describe('trying a failed message again', () => {
  it('waits 1, 2, 4, 8, 16 then 32 minutes', () => {
    expect([1, 2, 3, 4, 5, 6].map(retryDelayMinutes)).toEqual([1, 2, 4, 8, 16, 32]);
    expect(retryDelayMinutes(20)).toBe(32);
  });

  it('gives up after the last try', () => {
    const now = new Date('2026-12-15T09:00:00Z');
    expect(nextAttemptAt(1, now)).toEqual(new Date('2026-12-15T09:01:00Z'));
    expect(nextAttemptAt(MAX_SEND_ATTEMPTS - 1, now)).toEqual(new Date('2026-12-15T09:16:00Z'));
    expect(nextAttemptAt(MAX_SEND_ATTEMPTS, now)).toBeNull();
  });
});
