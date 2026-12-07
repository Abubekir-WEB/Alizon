import 'server-only';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { formatEtb } from '@/lib/money';
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from '@/lib/order-fields';
import type { CartChange, CheckoutField, FieldError, FieldErrors, PlaceOrderResult } from '@/server/checkout';
import { firstValue, type Query, retryAfterFromQuery, waitMinutes } from './answer-query';

// The answers of "Place order" other than a placed order, as translated
// messages for the checkout form. The action shows them at once; after a plain
// form post (see isPlainFormPost) they travel to the checkout page as codes in
// its address, never with what the shopper typed.

export type CheckoutOutcome =
  | Extract<PlaceOrderResult, { status: 'invalid' | 'empty' | 'rate_limited' }>
  | { status: 'changed'; changes: CartChange[] }
  | { status: 'failed' };

export type CheckoutMessages = {
  /** Messages above the form; the first one is the main one. */
  notices: string[];
  /** One message per field with a problem. */
  fieldErrors: Partial<Record<CheckoutField, string>>;
};

export const CHECKOUT_FIELDS: CheckoutField[] = ['name', 'phone', 'address', 'landmark', 'notes'];
const FIELD_ERRORS: FieldError[] = ['required', 'too_short', 'too_long', 'phone_invalid'];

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
      // No field to blame: a hidden field was missing or changed.
      const notices = Object.keys(fieldErrors).length > 0 ? [t('fixFields')] : [t('reload')];
      return { notices, fieldErrors };
    }
    case 'changed':
      return { notices: [t('changed.title'), ...outcome.changes.map((change) => describeChange(t, change))], fieldErrors: {} };
    case 'empty':
      return { notices: [t('cartEmpty')], fieldErrors: {} };
    case 'rate_limited':
      return { notices: [t('rateLimited', { minutes: waitMinutes(outcome.retryAfterSeconds) })], fieldErrors: {} };
    case 'failed':
      return { notices: [t('failed')], fieldErrors: {} };
  }
}

/** The outcome as query parameters of the checkout page: codes only. */
export function checkoutOutcomeQuery(outcome: CheckoutOutcome): Record<string, string> {
  switch (outcome.status) {
    case 'invalid': {
      const query: Record<string, string> = { problem: 'invalid' };
      for (const field of CHECKOUT_FIELDS) {
        const code = outcome.fieldErrors[field];
        if (code) query[field] = code;
      }
      return query;
    }
    case 'rate_limited':
      return { problem: 'rate_limited', minutes: String(waitMinutes(outcome.retryAfterSeconds)) };
    default:
      // 'changed': the page shows the cart as it is now.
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
      return { status: 'invalid', fieldErrors };
    }
    case 'changed':
      return { status: 'changed', changes: [] };
    case 'empty':
      return { status: 'empty' };
    case 'rate_limited':
      return { status: 'rate_limited', retryAfterSeconds: retryAfterFromQuery(query.minutes) };
    case 'failed':
      return { status: 'failed' };
    default:
      return null;
  }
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
