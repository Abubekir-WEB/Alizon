import 'server-only';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { CHECKOUT_FIELDS, type CheckoutField, FIELD_ERRORS, type FieldError, type FieldErrors } from '@/lib/checkout-fields';
import { formatEtb } from '@/lib/money';
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import type { CartChange, DeliveryErrors, PlaceOrderResult } from '@/server/checkout';
import { firstValue, type Query, retryAfterFromQuery, waitMinutes } from './answer-query';

// The answers of "Place order" other than a placed order, as translated
// messages for the checkout form. The action shows them at once; after a plain
// form post (see isPlainFormPost) they travel to the checkout page as codes in
// its address, never with what the shopper typed.

export type CheckoutOutcome =
  | Extract<
      PlaceOrderResult,
      { status: 'invalid' | 'empty' | 'rate_limited' | 'zone_unavailable' | 'slot_unavailable' | 'payment_unavailable' }
    >
  | { status: 'changed'; changes: CartChange[] }
  /** The amounts are on the page itself (its order summary). */
  | { status: 'below_minimum' }
  /**
   * The server failed, so the order may or may not be saved. `checkoutKey`:
   * the form's key, for the page to use again, so tapping "Place order" again
   * can't place a second order.
   */
  | { status: 'failed'; checkoutKey?: string };

/** A message for the delivery-time picker (choose a time, or another one). */
export type DeliveryMessages = { slot?: string };

export type CheckoutMessages = {
  /** Messages above the form; the first one is the main one. */
  notices: string[];
  /** One message per field with a problem. */
  fieldErrors: Partial<Record<CheckoutField, string>>;
  deliveryErrors: DeliveryMessages;
};

/** A checkout key's form (randomUUID()); placeOrder() checks it properly. */
const CHECKOUT_KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Translate = Awaited<ReturnType<typeof getTranslations<'Checkout'>>>;

export async function describeCheckoutOutcome(outcome: CheckoutOutcome, locale: Locale): Promise<CheckoutMessages> {
  const t = await getTranslations({ locale, namespace: 'Checkout' });
  switch (outcome.status) {
    case 'invalid': {
      const fieldErrors: CheckoutMessages['fieldErrors'] = {};
      for (const field of CHECKOUT_FIELDS) {
        const code = outcome.fieldErrors[field];
        if (code) fieldErrors[field] = fieldErrorMessage(t, field, code);
      }
      const deliveryErrors: DeliveryMessages = outcome.deliveryErrors?.slot ? { slot: t('errors.slotRequired') } : {};
      // No field to blame: a hidden field (e.g. the delivery area) was missing or changed.
      const notices =
        Object.keys(fieldErrors).length > 0 || deliveryErrors.slot ? [t('fixFields')] : [t('reload')];
      return { notices, fieldErrors, deliveryErrors };
    }
    case 'changed':
      return only([t('changed.title'), ...outcome.changes.map((change) => describeChange(t, change))]);
    case 'empty':
      return only([t('cartEmpty')]);
    case 'zone_unavailable':
      return only([t('zoneUnavailable')]);
    case 'slot_unavailable':
      // The page shows the times left; the picker asks for one of them.
      return {
        notices: [outcome.reason === 'full' ? t('slotFull') : t('slotClosed')],
        fieldErrors: {},
        deliveryErrors: { slot: t('errors.slotRequired') },
      };
    case 'below_minimum':
      return only([t('belowMinimum')]);
    case 'payment_unavailable':
      return only([t('paymentUnavailable')]);
    case 'rate_limited':
      return only([t('rateLimited', { minutes: waitMinutes(outcome.retryAfterSeconds) })]);
    case 'failed':
      return only([t('failed')]);
  }
}

/** Messages above the form only. */
function only(notices: string[]): CheckoutMessages {
  return { notices, fieldErrors: {}, deliveryErrors: {} };
}

/**
 * The outcome as query parameters of the checkout page: codes only, and for
 * 'failed' the form's checkout key (random, nothing the shopper typed).
 */
export function checkoutOutcomeQuery(outcome: CheckoutOutcome): Record<string, string> {
  switch (outcome.status) {
    case 'invalid': {
      const query: Record<string, string> = { problem: 'invalid' };
      for (const field of CHECKOUT_FIELDS) {
        const code = outcome.fieldErrors[field];
        if (code) query[field] = code;
      }
      if (outcome.deliveryErrors?.zone) query.zoneId = outcome.deliveryErrors.zone;
      if (outcome.deliveryErrors?.slot) query.slotId = outcome.deliveryErrors.slot;
      return query;
    }
    case 'slot_unavailable':
      return { problem: outcome.reason === 'full' ? 'slot_full' : 'slot_closed' };
    case 'rate_limited':
      return { problem: 'rate_limited', minutes: String(waitMinutes(outcome.retryAfterSeconds)) };
    case 'failed':
      return outcome.checkoutKey && CHECKOUT_KEY.test(outcome.checkoutKey)
        ? { problem: 'failed', key: outcome.checkoutKey }
        : { problem: 'failed' };
    default:
      // 'changed', 'empty', 'zone_unavailable', 'below_minimum': the page
      // shows the cart and the delivery area as they are now.
      return { problem: outcome.status };
  }
}

/** Reads checkoutOutcomeQuery() back; null when the address has no (valid) answer. */
export function checkoutOutcomeFromQuery(query: Query): CheckoutOutcome | null {
  switch (firstValue(query.problem)) {
    case 'invalid': {
      const fieldErrors: FieldErrors = {};
      for (const field of CHECKOUT_FIELDS) {
        const code = firstValue(query[field]);
        if (FIELD_ERRORS.includes(code as FieldError)) fieldErrors[field] = code as FieldError;
      }
      const deliveryErrors: DeliveryErrors = {};
      if (firstValue(query.zoneId) === 'required') deliveryErrors.zone = 'required';
      if (firstValue(query.slotId) === 'required') deliveryErrors.slot = 'required';
      // The same shape as placeOrder's answer: deliveryErrors only when there are some.
      return { status: 'invalid', fieldErrors, ...(Object.keys(deliveryErrors).length > 0 && { deliveryErrors }) };
    }
    case 'changed':
      return { status: 'changed', changes: [] };
    case 'empty':
      return { status: 'empty' };
    case 'zone_unavailable':
      return { status: 'zone_unavailable' };
    case 'slot_full':
      return { status: 'slot_unavailable', reason: 'full' };
    case 'slot_closed':
      return { status: 'slot_unavailable', reason: 'closed' };
    case 'below_minimum':
      return { status: 'below_minimum' };
    case 'payment_unavailable':
      return { status: 'payment_unavailable' };
    case 'rate_limited':
      return { status: 'rate_limited', retryAfterSeconds: retryAfterFromQuery(query.minutes) };
    case 'failed': {
      const key = firstValue(query.key);
      return key && CHECKOUT_KEY.test(key) ? { status: 'failed', checkoutKey: key } : { status: 'failed' };
    }
    default:
      return null;
  }
}

/**
 * Every message the checkout form can show next to a field, for its own check
 * in the browser (the same words as the server's answer).
 */
export async function checkoutFieldMessages(
  locale: Locale,
): Promise<Record<CheckoutField, Partial<Record<FieldError, string>>>> {
  const t = await getTranslations({ locale, namespace: 'Checkout' });
  return Object.fromEntries(
    CHECKOUT_FIELDS.map((field) => [
      field,
      Object.fromEntries(FIELD_ERRORS.map((code) => [code, fieldErrorMessage(t, field, code)])),
    ]),
  ) as Record<CheckoutField, Partial<Record<FieldError, string>>>;
}

function fieldErrorMessage(t: Translate, field: CheckoutField, code: FieldError): string {
  switch (code) {
    case 'required':
      return t('errors.required');
    case 'too_short':
      return t('errors.tooShort', {
        min: field === 'name' || field === 'address' || field === 'landmark' ? ORDER_FIELD_LIMITS[field].min : 1,
      });
    case 'too_long':
      return t('errors.tooLong', { max: field === 'phone' ? PHONE_INPUT_MAX_LENGTH : ORDER_FIELD_LIMITS[field].max });
    case 'phone_invalid':
      return t('errors.phoneInvalid');
  }
}

function describeChange(t: Translate, change: CartChange): string {
  switch (change.type) {
    case 'price':
      return t('changed.price', {
        name: change.name,
        before: formatEtb(change.beforeSantim),
        after: formatEtb(change.afterSantim),
      });
    case 'quantity':
      return t('changed.quantity', { name: change.name, count: change.after });
    case 'unavailable':
      return t('changed.unavailable', { name: change.name });
    case 'added':
      return t('changed.added', { name: change.name });
    case 'removed':
      return t('changed.removed');
    case 'fee':
      return t('changed.fee', { before: formatEtb(change.beforeSantim), after: formatEtb(change.afterSantim) });
    case 'unknown':
      return t('changed.unknown');
  }
}
