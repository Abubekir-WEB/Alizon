import { describe, expect, it } from 'vitest';
import {
  canCancel,
  canCancelOrder,
  canChangeStatusFor,
  canChangeStatus,
  canMarkPaid,
  isAllowedTransition,
  isOrderStatus,
  nextStatuses,
  nextStatusesFor,
  ORDER_STATUSES,
} from './order-status';

describe('order status changes', () => {
  it('move a paid order through packing and delivery', () => {
    expect(nextStatuses('paid')).toEqual(['packing']);
    expect(nextStatuses('packing')).toEqual(['out_for_delivery']);
    // Not delivered (no one home): back to packing, to go out again.
    expect(nextStatuses('out_for_delivery')).toEqual(['delivered', 'packing']);
  });

  it('never offer paid, cancelled or expired as a plain status change', () => {
    for (const from of ORDER_STATUSES) {
      for (const to of ['paid', 'cancelled', 'expired'] as const) {
        expect(canChangeStatus(from, to), `${from} to ${to}`).toBe(false);
      }
    }
    expect(nextStatuses('pending_payment')).toEqual([]);
  });

  it('mark only a waiting order as paid', () => {
    expect(ORDER_STATUSES.filter(canMarkPaid)).toEqual(['pending_payment']);
  });

  it('cancel an order until it is out for delivery', () => {
    expect(ORDER_STATUSES.filter(canCancel)).toEqual(['pending_payment', 'paid', 'packing', 'awaiting_delivery_payment']);
  });

  it('change nothing once an order is delivered, cancelled or expired', () => {
    for (const from of ['delivered', 'cancelled', 'expired'] as const) {
      for (const to of ORDER_STATUSES) expect(isAllowedTransition(from, to), `${from} to ${to}`).toBe(false);
    }
  });

  it('skip no step and never go back to waiting for payment', () => {
    expect(isAllowedTransition('paid', 'delivered')).toBe(false);
    expect(isAllowedTransition('pending_payment', 'packing')).toBe(false);
    for (const from of ORDER_STATUSES) expect(isAllowedTransition(from, 'pending_payment'), from).toBe(false);
  });

  it('know their statuses', () => {
    expect(isOrderStatus('packing')).toBe(true);
    expect(isOrderStatus('shipped')).toBe(false);
    expect(isOrderStatus(undefined)).toBe(false);
  });
});

describe('cash on delivery orders', () => {
  it('wait for delivery, never for an online payment', () => {
    expect(isAllowedTransition('awaiting_delivery_payment', 'packing')).toBe(true);
    expect(isAllowedTransition('awaiting_delivery_payment', 'cancelled')).toBe(true);
    expect(isAllowedTransition('awaiting_delivery_payment', 'paid')).toBe(false);
    expect(isAllowedTransition('awaiting_delivery_payment', 'delivered')).toBe(false);
    for (const from of ORDER_STATUSES) expect(isAllowedTransition(from, 'awaiting_delivery_payment'), from).toBe(false);
  });

  it('are delivered only with the cash collected, not by a plain status change', () => {
    expect(nextStatusesFor('out_for_delivery', 'cash_on_delivery')).toEqual(['packing']);
    expect(canChangeStatusFor('out_for_delivery', 'delivered', 'cash_on_delivery')).toBe(false);
    expect(nextStatusesFor('out_for_delivery', 'bank_transfer')).toEqual(['delivered', 'packing']);
    expect(nextStatusesFor('out_for_delivery', 'chapa')).toEqual(['delivered', 'packing']);
    expect(nextStatusesFor('awaiting_delivery_payment', 'cash_on_delivery')).toEqual(['packing']);
  });

  it('may still be cancelled when the rider is on the way, unlike a paid order', () => {
    expect(canCancelOrder('out_for_delivery', 'cash_on_delivery')).toBe(true);
    expect(canCancelOrder('out_for_delivery', 'chapa')).toBe(false);
    expect(canCancelOrder('out_for_delivery', 'bank_transfer')).toBe(false);
    expect(canCancelOrder('delivered', 'cash_on_delivery')).toBe(false);
    expect(canCancelOrder('packing', 'chapa')).toBe(true);
  });
});
