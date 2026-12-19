import { normalizeOrderNumber } from '../../lib/order-number.ts';

// Personal data never goes to Gemini's free tier (docs/milestone-8-plan.md §5):
// every typed or transcribed text passes here first. Only what has a shape can
// be found: phone numbers and other long digit runs, order numbers, email
// addresses. Names and addresses in free speech can't be told apart from
// product words; the assistant never asks for them and the shopper is warned.

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;
// 6 or more digits, with spaces, dots, dashes or brackets between (phones: 09…, +251…).
const DIGIT_RUN = /\+?\d(?:[\s.()-]*\d){5,}/g;
// An order number: 8 characters, alone or as 4+4 (7KQ4-M2XP). Must hold a digit,
// so 8-letter words ("TOMATOES" reads as T0MAT0ES) are left alone.
const ORDER_LIKE = /(?<![\p{L}\p{N}])[\p{L}\p{N}]{4}[\s-]?[\p{L}\p{N}]{4}(?![\p{L}\p{N}])/gu;

export const REMOVED = '[removed]';

export function redactPersonalData(text: string): { text: string; removed: boolean } {
  let removed = false;
  const cut = () => {
    removed = true;
    return REMOVED;
  };
  const clean = text
    .replace(EMAIL, cut)
    .replace(DIGIT_RUN, cut)
    .replace(ORDER_LIKE, (match) => (/\d/.test(match) && normalizeOrderNumber(match) ? cut() : match));
  return { text: clean, removed };
}
