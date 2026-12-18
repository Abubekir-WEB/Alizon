import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/db/admin-accounts';

// Admin forms answer with codes in the page's address (post/redirect/get).
// Pages read them only through these, so an address someone typed can't name
// a message that doesn't exist.

type SearchParams = Record<string, string | string[] | undefined>;

/** The address's value for `key` if it is one of `allowed`. */
export function queryCode<T extends string>(params: SearchParams, key: string, allowed: readonly T[]): T | undefined {
  const value = params[key];
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : undefined;
}

export const FIELD_PROBLEMS = [
  'required',
  'wrong',
  'too_short',
  'too_long',
  'same_as_email',
  'email_invalid',
  'email_taken',
  'slug_invalid',
  'slug_taken',
  'size_invalid',
  'unit_invalid',
  'amount_invalid',
  'old_price_not_above',
  'stock_invalid',
  'category_missing',
  'below_zero',
  'no_change',
  'number_invalid',
  'time_invalid',
  'end_before_start',
  'time_taken',
  'zones_missing',
  'date_invalid',
  'in_past',
  'end_not_after_start',
  'link_invalid',
  'link_missing',
  'button_required',
] as const;
export type FieldProblem = (typeof FIELD_PROBLEMS)[number];

/** A field's problem from the address (`error_<field>`). */
export function fieldProblem(params: SearchParams, field: string): FieldProblem | undefined {
  return queryCode(params, `error_${field}`, FIELD_PROBLEMS);
}

/** The values the problem messages need: password lengths, or `max` for other fields. */
export function problemValues(field: 'password' | 'other', max = 100) {
  return field === 'password' ? { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH } : { min: 1, max };
}

/** What the admin typed into `field`, kept in the address after a refused save (`v_<field>`). */
export function typedValue(params: SearchParams, field: string): string | undefined {
  const value = params[`v_${field}`];
  return typeof value === 'string' ? value : undefined;
}
