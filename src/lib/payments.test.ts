import { describe, expect, it } from 'vitest';
import {
  chapaReferenceFromCheckoutUrl,
  isMerchantReference,
  judgeVerification,
  type OrderFacts,
  type PaymentFacts,
  type VerifiedPayment,
  newMerchantReference,
} from './payments';

const NOW = new Date('2026-12-12T10:00:00Z');
const LATER = new Date('2026-12-12T11:00:00Z');
const EARLIER = new Date('2026-12-12T09:00:00Z');

const payment = (extra: Partial<PaymentFacts> = {}): PaymentFacts => ({
  status: 'pending',
  merchantReference: 'AZ4K7PLM3XQ9WC2D',
  providerReference: 'chapa-ref-1',
  amountSantim: 125000,
  ...extra,
});
const order = (extra: Partial<OrderFacts> = {}): OrderFacts => ({
  status: 'pending_payment',
  totalSantim: 125000,
  expiresAt: LATER,
  slotFull: false,
  ...extra,
});
const verified = (extra: Partial<VerifiedPayment> = {}): VerifiedPayment => ({
  status: 'SUCCESS',
  chapaReference: 'chapa-ref-1',
  merchantReference: 'AZ4K7PLM3XQ9WC2D',
  amountSantim: 125000,
  currency: 'ETB',
  ...extra,
});
const judge = (parts: { payment?: PaymentFacts; order?: OrderFacts; verified?: VerifiedPayment } = {}) =>
  judgeVerification({
    payment: parts.payment ?? payment(),
    order: parts.order ?? order(),
    verified: parts.verified ?? verified(),
    now: NOW,
  });

describe('merchant references', () => {
  it('are 16 capital letters and digits, without look-alikes, and differ each time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const reference = newMerchantReference();
      expect(reference).toMatch(/^AZ[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{14}$/);
      expect(isMerchantReference(reference)).toBe(true);
      seen.add(reference);
    }
    expect(seen.size).toBe(200);
  });

  it('are at most 20 characters, as Chapa allows', () => {
    expect(newMerchantReference().length).toBeLessThanOrEqual(20);
    expect(isMerchantReference('AZ12345')).toBe(false);
    expect(isMerchantReference('a'.repeat(16))).toBe(false);
    expect(isMerchantReference('A'.repeat(21))).toBe(false);
    expect(isMerchantReference('AZ-1234567890123')).toBe(false);
    expect(isMerchantReference(42)).toBe(false);
  });

  it('give Chapa its own reference from the end of the checkout address', () => {
    expect(chapaReferenceFromCheckoutUrl('https://checkout.chapa.global/checkout/payment/abc123XYZ')).toBe('abc123XYZ');
    expect(chapaReferenceFromCheckoutUrl('https://checkout.chapa.global/checkout/payment/abc123XYZ/?x=1')).toBe('abc123XYZ');
    expect(chapaReferenceFromCheckoutUrl('not a url')).toBeNull();
    expect(chapaReferenceFromCheckoutUrl('https://checkout.chapa.global/')).toBeNull();
  });
});

describe('judging what Chapa answered', () => {
  it('pays only when status, references, currency and both amounts match and the order waits', () => {
    expect(judge()).toEqual({ outcome: 'paid' });
  });

  it('accepts the success of a payment whose Chapa reference we had not stored yet', () => {
    expect(judge({ payment: payment({ providerReference: null }) })).toEqual({ outcome: 'paid' });
  });

  it('sends a different amount to review, never to paid', () => {
    for (const amount of [124999, 125001, 0, 12500000, null]) {
      expect(judge({ verified: verified({ amountSantim: amount }) }), String(amount)).toEqual({
        outcome: 'review',
        reason: 'amount_mismatch',
      });
    }
  });

  it('sends an order total that changed since the payment started to review', () => {
    expect(judge({ order: order({ totalSantim: 130000 }) })).toEqual({ outcome: 'review', reason: 'amount_mismatch' });
  });

  it('sends another currency to review', () => {
    for (const currency of ['USD', 'etb ', null]) {
      expect(judge({ verified: verified({ currency }) }), String(currency)).toEqual({
        outcome: 'review',
        reason: 'currency_mismatch',
      });
    }
  });

  it('sends another merchant reference or Chapa reference to review', () => {
    expect(judge({ verified: verified({ merchantReference: 'AZOTHERREFERENCE' }) })).toEqual({
      outcome: 'review',
      reason: 'reference_mismatch',
    });
    expect(judge({ verified: verified({ merchantReference: null }) })).toEqual({
      outcome: 'review',
      reason: 'reference_mismatch',
    });
    expect(judge({ verified: verified({ chapaReference: 'someone-elses' }) })).toEqual({
      outcome: 'review',
      reason: 'reference_mismatch',
    });
  });

  it('does not pay any status other than SUCCESS', () => {
    for (const status of ['PENDING', 'AUTH_NEEDED', 'OTP_NEEDED']) {
      expect(judge({ verified: verified({ status }) }), status).toEqual({ outcome: 'pending' });
    }
    expect(judge({ verified: verified({ status: 'CANCELLED' }) })).toEqual({ outcome: 'failed', status: 'cancelled' });
    for (const status of ['FAILED', 'INCOMPLETE', 'BLOCKED']) {
      expect(judge({ verified: verified({ status }) }), status).toEqual({ outcome: 'failed', status: 'failed' });
    }
    // A refund word, or one we have never heard of: a person looks, nothing is applied.
    for (const status of ['FULLY_REFUNDED', 'PARTIALLY_REFUNDED', 'SOMETHING_NEW', '']) {
      expect(judge({ verified: verified({ status }) }), status).toEqual({ outcome: 'review', reason: 'unexpected_status' });
    }
  });

  it('reads the status in any letter case', () => {
    expect(judge({ verified: verified({ status: 'success' }) })).toEqual({ outcome: 'paid' });
  });

  it('never pays twice', () => {
    expect(judge({ payment: payment({ status: 'paid' }) })).toEqual({ outcome: 'already_paid' });
    expect(judge({ payment: payment({ status: 'resolved' }) })).toEqual({ outcome: 'already_paid' });
  });

  it('sends money for a cancelled or expired order to review', () => {
    expect(judge({ order: order({ status: 'cancelled' }) })).toEqual({ outcome: 'review', reason: 'order_cancelled' });
    expect(judge({ order: order({ status: 'expired' }) })).toEqual({ outcome: 'review', reason: 'order_expired' });
  });

  it('sends a second payment for an order already paid, packed, delivered or on cash to review', () => {
    for (const status of ['paid', 'packing', 'out_for_delivery', 'delivered', 'awaiting_delivery_payment']) {
      expect(judge({ order: order({ status }) }), status).toEqual({ outcome: 'review', reason: 'duplicate_payment' });
    }
  });

  it('takes a payment that arrives after the payment time while the delivery time has room', () => {
    expect(judge({ order: order({ expiresAt: EARLIER, slotFull: false }) })).toEqual({ outcome: 'paid' });
  });

  it('sends a payment after the payment time to review when the delivery time filled up', () => {
    expect(judge({ order: order({ expiresAt: EARLIER, slotFull: true }) })).toEqual({
      outcome: 'review',
      reason: 'slot_full',
    });
    // Before the payment time the order still holds its place: full does not matter.
    expect(judge({ order: order({ expiresAt: LATER, slotFull: true }) })).toEqual({ outcome: 'paid' });
  });
});
