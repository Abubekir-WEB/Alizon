import 'server-only';
import type { Locale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { FindOrderResult, LookupField, LookupFieldError } from '@/server/orders';
import { firstValue, type Query, retryAfterFromQuery, waitMinutes } from './answer-query';

// The answers of "Find your order" other than a match, as translated messages
// for the form. The action shows them at once; after a plain form post on an
// order page (see isPlainFormPost) they travel to that page as codes in its
// address, never with what the shopper typed.

export type LookupOutcome = Exclude<FindOrderResult, { status: 'found' }> | { status: 'failed' };

export type LookupMessages = {
  /** The message above the form. */
  notice: string;
  /** One message per field with a problem. */
  fieldErrors: Partial<Record<LookupField, string>>;
};

const FIELDS: LookupField[] = ['number', 'phone'];
const FIELD_ERRORS: LookupFieldError[] = ['required', 'number_invalid', 'phone_invalid'];

export async function describeLookupOutcome(outcome: LookupOutcome, locale: Locale): Promise<LookupMessages> {
  const t = await getTranslations({ locale, namespace: 'OrderLookup' });
  switch (outcome.status) {
    case 'invalid': {
      const fieldErrors: LookupMessages['fieldErrors'] = {};
      for (const field of FIELDS) {
        const code = outcome.fieldErrors[field];
        if (!code) continue;
        fieldErrors[field] =
          code === 'required'
            ? t('errors.required')
            : code === 'number_invalid'
              ? t('errors.numberInvalid')
              : t('errors.phoneInvalid');
      }
      return { notice: t('fixFields'), fieldErrors };
    }
    case 'not_found':
      return { notice: t('notFound'), fieldErrors: {} };
    case 'rate_limited':
      return { notice: t('rateLimited', { minutes: waitMinutes(outcome.retryAfterSeconds) }), fieldErrors: {} };
    case 'failed':
      return { notice: t('failed'), fieldErrors: {} };
  }
}

/** The outcome as query parameters of the order page: codes only. */
export function lookupOutcomeQuery(outcome: LookupOutcome): Record<string, string> {
  switch (outcome.status) {
    case 'invalid': {
      const query: Record<string, string> = { lookup: 'invalid' };
      for (const field of FIELDS) {
        const code = outcome.fieldErrors[field];
        if (code) query[field] = code;
      }
      return query;
    }
    case 'rate_limited':
      return { lookup: 'rate_limited', minutes: String(waitMinutes(outcome.retryAfterSeconds)) };
    default:
      return { lookup: outcome.status };
  }
}

/** Reads lookupOutcomeQuery() back; null when the address has no (valid) answer. */
export function lookupOutcomeFromQuery(query: Query): LookupOutcome | null {
  switch (firstValue(query.lookup)) {
    case 'invalid': {
      const fieldErrors: Partial<Record<LookupField, LookupFieldError>> = {};
      for (const field of FIELDS) {
        const code = firstValue(query[field]);
        if (FIELD_ERRORS.includes(code as LookupFieldError)) fieldErrors[field] = code as LookupFieldError;
      }
      return { status: 'invalid', fieldErrors };
    }
    case 'not_found':
      return { status: 'not_found' };
    case 'rate_limited':
      return { status: 'rate_limited', retryAfterSeconds: retryAfterFromQuery(query.minutes) };
    case 'failed':
      return { status: 'failed' };
    default:
      return null;
  }
}

