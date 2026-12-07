// The checkout form's fields and their rules. The browser checks them before
// sending the form, so a mistake shows at once instead of after a trip to the
// server (src/components/checkout/checkout-form.tsx); the server checks them
// again with its own schema (src/server/checkout.ts), and a unit test keeps
// the two in step. Only the server's check counts.
import { ORDER_FIELD_LIMITS, PHONE_INPUT_MAX_LENGTH } from './order-fields';
import { normalizeEthiopianMobile } from './phone';

export type CheckoutField = 'name' | 'phone' | 'address' | 'landmark' | 'notes';
export type FieldError = 'required' | 'too_short' | 'too_long' | 'phone_invalid';
export type FieldErrors = Partial<Record<CheckoutField, FieldError>>;

export const CHECKOUT_FIELDS: CheckoutField[] = ['name', 'phone', 'address', 'landmark', 'notes'];
export const FIELD_ERRORS: FieldError[] = ['required', 'too_short', 'too_long', 'phone_invalid'];

/**
 * Unicode NFC, without control and text-direction characters, with single
 * spaces. Line breaks are kept (at most one empty line) only where allowed.
 */
export function cleanText(value: string, keepLineBreaks = false): string {
  const text = value
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    // Escapes, not the characters themselves: invisible text-direction marks in
    // source code are hard to review.
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '');
  if (!keepLineBreaks) return text.replace(/\s+/g, ' ').trim();
  return text
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function textError(value: string, { min, max }: { min: number; max: number }): FieldError | undefined {
  if (value.length === 0) return 'required';
  if (value.length < min) return 'too_short';
  if (value.length > max) return 'too_long';
  return undefined;
}

/** The problem with one field as typed, or undefined when it is fine. */
export function checkoutFieldError(field: CheckoutField, typed: string): FieldError | undefined {
  switch (field) {
    case 'name':
    case 'landmark':
      return textError(cleanText(typed), ORDER_FIELD_LIMITS[field]);
    case 'address':
      return textError(cleanText(typed, true), ORDER_FIELD_LIMITS.address);
    case 'phone': {
      const phone = typed.trim();
      if (phone.length === 0) return 'required';
      if (phone.length > PHONE_INPUT_MAX_LENGTH || normalizeEthiopianMobile(phone) === null) return 'phone_invalid';
      return undefined;
    }
    case 'notes':
      return cleanText(typed, true).length > ORDER_FIELD_LIMITS.notes.max ? 'too_long' : undefined;
  }
}

/** The problem with each field as typed (missing fields count as empty). */
export function checkoutFieldErrors(values: Partial<Record<CheckoutField, string>>): FieldErrors {
  const errors: FieldErrors = {};
  for (const field of CHECKOUT_FIELDS) {
    const error = checkoutFieldError(field, values[field] ?? '');
    if (error) errors[field] = error;
  }
  return errors;
}
