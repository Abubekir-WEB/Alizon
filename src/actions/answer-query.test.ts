import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../messages/en.json';
import {
  type CheckoutOutcome,
  checkoutOutcomeFromQuery,
  checkoutOutcomeQuery,
  describeCheckoutOutcome,
} from './checkout-answer';
import { areaAnswerFromQuery, areaAnswerQuery } from './delivery-answer';
import {
  describeLookupOutcome,
  type LookupOutcome,
  lookupOutcomeFromQuery,
  lookupOutcomeQuery,
} from './order-lookup-answer';

// Answers that travel in a page's address after a form post without
// JavaScript (isPlainFormPost): codes only, and anything else in the address
// is ignored.

vi.mock('next-intl/server', () => ({
  getTranslations: async ({ locale, namespace }: { locale: 'en'; namespace: 'Checkout' | 'OrderLookup' }) =>
    createTranslator({ locale, messages: en, namespace }),
}));

describe('checkout answers in the address', () => {
  it('carry codes, never what the shopper typed', () => {
    expect(checkoutOutcomeQuery({ status: 'invalid', fieldErrors: { phone: 'phone_invalid', name: 'too_short' } })).toEqual({
      problem: 'invalid',
      name: 'too_short',
      phone: 'phone_invalid',
    });
    expect(checkoutOutcomeQuery({ status: 'rate_limited', retryAfterSeconds: 125 })).toEqual({
      problem: 'rate_limited',
      minutes: '3',
    });
    // The page shows the cart as it is now; the list of changes stays behind.
    expect(
      checkoutOutcomeQuery({ status: 'changed', changes: [{ type: 'fee', beforeSantim: 5000, afterSantim: 6000 }] }),
    ).toEqual({ problem: 'changed' });
    // A delivery time not chosen says so, never which times were offered; a
    // time taken meanwhile says why, not which one.
    expect(checkoutOutcomeQuery({ status: 'invalid', fieldErrors: {}, deliveryErrors: { slot: 'required' } })).toEqual({
      problem: 'invalid',
      slotId: 'required',
    });
    expect(checkoutOutcomeQuery({ status: 'slot_unavailable', reason: 'full' })).toEqual({ problem: 'slot_full' });
  });

  it('are read back', () => {
    const outcomes: CheckoutOutcome[] = [
      { status: 'invalid', fieldErrors: { name: 'required', landmark: 'too_long' } },
      { status: 'invalid', fieldErrors: { phone: 'phone_invalid' }, deliveryErrors: { zone: 'required', slot: 'required' } },
      { status: 'rate_limited', retryAfterSeconds: 180 },
      { status: 'changed', changes: [] },
      { status: 'empty' },
      { status: 'zone_unavailable' },
      { status: 'slot_unavailable', reason: 'full' },
      { status: 'slot_unavailable', reason: 'closed' },
      { status: 'below_minimum' },
      { status: 'failed' },
    ];
    for (const outcome of outcomes) {
      expect(checkoutOutcomeFromQuery(checkoutOutcomeQuery(outcome))).toEqual(outcome);
    }
  });

  it('keep the checkout key after a failure, so "Place order" again finds the same order', () => {
    const key = '3f2b8c1e-9d4a-4b6f-8e2a-1c5d7f9b0a3e';
    expect(checkoutOutcomeQuery({ status: 'failed', checkoutKey: key })).toEqual({ problem: 'failed', key });
    expect(checkoutOutcomeFromQuery({ problem: 'failed', key })).toEqual({ status: 'failed', checkoutKey: key });
    // Only a key's form travels: anything else is left out both ways.
    for (const bad of ['', 'not-a-key', `${key}0`, ` ${key}`, '<script>alert(1)</script>']) {
      expect(checkoutOutcomeQuery({ status: 'failed', checkoutKey: bad })).toEqual({ problem: 'failed' });
      expect(checkoutOutcomeFromQuery({ problem: 'failed', key: bad })).toEqual({ status: 'failed' });
    }
  });

  it('ignore anything unknown or out of range', () => {
    expect(checkoutOutcomeFromQuery({})).toBeNull();
    expect(checkoutOutcomeFromQuery({ problem: 'created' })).toBeNull();
    expect(checkoutOutcomeFromQuery({ problem: 'invalid', phone: 'oops', total: 'required', name: ['required', 'x'] })).toEqual({
      status: 'invalid',
      fieldErrors: { name: 'required' },
    });
    for (const minutes of ['0', '-5', '1.5', '999999', 'soon', undefined]) {
      expect(checkoutOutcomeFromQuery({ problem: 'rate_limited', minutes })).toEqual({
        status: 'rate_limited',
        retryAfterSeconds: 60,
      });
    }
    // Delivery choices come back as "required" only, never as an area or a time.
    expect(checkoutOutcomeFromQuery({ problem: 'invalid', zoneId: '3', slotId: ['required', '7'] })).toEqual({
      status: 'invalid',
      fieldErrors: {},
      deliveryErrors: { slot: 'required' },
    });
    expect(checkoutOutcomeFromQuery({ problem: 'slot_taken' })).toBeNull();
  });

  it('become the same messages the action shows', async () => {
    expect(await describeCheckoutOutcome({ status: 'invalid', fieldErrors: { phone: 'phone_invalid' } }, 'en')).toEqual({
      notices: [en.Checkout.fixFields],
      fieldErrors: { phone: en.Checkout.errors.phoneInvalid },
      deliveryErrors: {},
    });
    // No time chosen: the delivery-time picker says so.
    expect(
      await describeCheckoutOutcome({ status: 'invalid', fieldErrors: {}, deliveryErrors: { slot: 'required' } }, 'en'),
    ).toEqual({
      notices: [en.Checkout.fixFields],
      fieldErrors: {},
      deliveryErrors: { slot: en.Checkout.errors.slotRequired },
    });
    // No field to blame: a hidden field (such as the delivery area) was missing or changed.
    for (const deliveryErrors of [undefined, { zone: 'required' as const }]) {
      expect((await describeCheckoutOutcome({ status: 'invalid', fieldErrors: {}, deliveryErrors }, 'en')).notices).toEqual([
        en.Checkout.reload,
      ]);
    }
    // A time that filled up or closed: said above the form, and the picker asks for another one.
    expect(await describeCheckoutOutcome({ status: 'slot_unavailable', reason: 'full' }, 'en')).toEqual({
      notices: [en.Checkout.slotFull],
      fieldErrors: {},
      deliveryErrors: { slot: en.Checkout.errors.slotRequired },
    });
    expect((await describeCheckoutOutcome({ status: 'slot_unavailable', reason: 'closed' }, 'en')).notices).toEqual([
      en.Checkout.slotClosed,
    ]);
    expect((await describeCheckoutOutcome({ status: 'zone_unavailable' }, 'en')).notices).toEqual([
      en.Checkout.zoneUnavailable,
    ]);
    expect((await describeCheckoutOutcome({ status: 'below_minimum' }, 'en')).notices).toEqual([en.Checkout.belowMinimum]);
    expect((await describeCheckoutOutcome({ status: 'rate_limited', retryAfterSeconds: 61 }, 'en')).notices).toEqual([
      'Too many orders in a short time. Please try again in 2 minutes.',
    ]);
    // A failure says that trying again is safe.
    expect((await describeCheckoutOutcome({ status: 'failed' }, 'en')).notices).toEqual([en.Checkout.failed]);
    expect(en.Checkout.failed).toContain("won't be placed twice");
  });
});

describe('order lookup answers in the address', () => {
  it('are read back, with codes only', () => {
    expect(lookupOutcomeQuery({ status: 'not_found' })).toEqual({ lookup: 'not_found' });
    const outcomes: LookupOutcome[] = [
      { status: 'not_found' },
      { status: 'invalid', fieldErrors: { number: 'number_invalid', phone: 'required' } },
      { status: 'rate_limited', retryAfterSeconds: 600 },
      { status: 'failed' },
    ];
    for (const outcome of outcomes) {
      expect(lookupOutcomeFromQuery(lookupOutcomeQuery(outcome))).toEqual(outcome);
    }
  });

  it('ignore anything unknown', () => {
    expect(lookupOutcomeFromQuery({ placed: '1' })).toBeNull();
    expect(lookupOutcomeFromQuery({ lookup: 'found' })).toBeNull();
    expect(lookupOutcomeFromQuery({ lookup: 'invalid', number: '0911000000' })).toEqual({
      status: 'invalid',
      fieldErrors: {},
    });
  });

  it('become the same messages the action shows', async () => {
    expect(await describeLookupOutcome({ status: 'not_found' }, 'en')).toEqual({
      notice: en.OrderLookup.notFound,
      fieldErrors: {},
    });
  });
});

describe('delivery area answers in the address', () => {
  it('are read back, with codes and area ids only', () => {
    for (const status of ['not_found', 'unavailable', 'invalid', 'failed'] as const) {
      expect(areaAnswerFromQuery(areaAnswerQuery({ status }))).toEqual({ status });
    }
    expect(areaAnswerFromQuery({ area: 'several', areas: '3.7' })).toEqual({ status: 'several', zoneIds: [3, 7] });
  });

  it('open the list of areas for "Choose another area" (no delivery time left)', () => {
    expect(areaAnswerFromQuery({ area: 'change' })).toEqual({ status: 'change' });
  });

  it('ignore anything unknown', () => {
    expect(areaAnswerFromQuery({})).toBeNull();
    expect(areaAnswerFromQuery({ area: 'gone' })).toBeNull();
    expect(areaAnswerFromQuery({ area: 'several', areas: 'x.-1' })).toBeNull();
  });
});
