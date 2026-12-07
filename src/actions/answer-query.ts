import 'server-only';

// Helpers for answers that travel in a page's address after a form post
// without JavaScript (see isPlainFormPost): checkout-answer.ts and
// order-lookup-answer.ts.

export type Query = Record<string, string | string[] | undefined>;

const MAX_WAIT_MINUTES = 24 * 60;

/** The first value of a query parameter. */
export function firstValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Whole minutes to wait (1 to 1440), for "try again in … minutes". */
export function waitMinutes(retryAfterSeconds: number): number {
  return Math.min(MAX_WAIT_MINUTES, Math.max(1, Math.ceil(retryAfterSeconds / 60)));
}

/** The wait in seconds from a "minutes" parameter; one minute if it is missing or wrong. */
export function retryAfterFromQuery(value: string | string[] | undefined): number {
  const minutes = Number(firstValue(value));
  return (Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_WAIT_MINUTES ? minutes : 1) * 60;
}
