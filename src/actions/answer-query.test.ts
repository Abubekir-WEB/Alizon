import { createTranslator } from 'next-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../messages/en.json';
import {
  type CheckoutOutcome,
  checkoutOutcomeFromQuery,
  checkoutOutcomeQuery,
  describeCheckoutOutcome,
} from './checkout-answer';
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
  });

  it('are read back', () => {
    const outcomes: CheckoutOutcome[] = [
      { status: 'invalid', fieldErrors: { name: 'required', landmark: 'too_long' } },
      { status: 'rate_limited', retryAfterSeconds: 180 },
      { status: 'changed', changes: [] },
      { status: 'empty' },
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
  });

  it('become the same messages the action shows', async () => {
    expect(await describeCheckoutOutcome({ status: 'invalid', fieldErrors: { phone: 'phone_invalid' } }, 'en')).toEqual({
      notices: [en.Checkout.fixFields],
      fieldErrors: { phone: en.Checkout.errors.phoneInvalid },
    });
    // No field to blame: a hidden field was missing or changed.
    expect((await describeCheckoutOutcome({ status: 'invalid', fieldErrors: {} }, 'en')).notices).toEqual([
      en.Checkout.reload,
    ]);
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
