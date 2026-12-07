import 'server-only';
import { ORDER_NUMBER_PATTERN } from '@/lib/order-number';
import { keyedHash, safeEqual } from './keyed-hash';

// Which orders this browser may see. An order page shows the customer's name,
// address and (masked) phone, so it opens only in the browser that placed the
// order or after a lookup with the order number and the phone number. Both
// leave a signed entry "NUMBER.TOKEN" in an HttpOnly cookie; the token is an
// HMAC of the number with APP_SECRET, so it can't be made up or moved to
// another order.

export const ORDER_ACCESS_COOKIE = 'alizon_orders';
export const ORDER_ACCESS_MAX_AGE_SECONDS = 60 * 60 * 24 * 90; // 90 days
/** The most recent orders this browser keeps access to. */
const MAX_GRANTS = 10;
const orderNumberRegex = new RegExp(ORDER_NUMBER_PATTERN);

function accessToken(orderNumber: string): string {
  return keyedHash('order-access', orderNumber).slice(0, 22); // 132 bits
}

/** Order numbers this cookie value gives access to (entries with a wrong token are ignored). */
export function grantedOrderNumbers(cookieValue: string | null | undefined): string[] {
  const numbers: string[] = [];
  for (const entry of (cookieValue ?? '').split('~')) {
    const [number, token] = entry.split('.');
    if (!number || !token || !orderNumberRegex.test(number) || numbers.includes(number)) continue;
    if (safeEqual(token, accessToken(number))) numbers.push(number);
    if (numbers.length === MAX_GRANTS) break;
  }
  return numbers;
}

/** The cookie value with access to one more order (most recent first). */
export function withOrderGrant(cookieValue: string | null | undefined, orderNumber: string): string {
  const others = grantedOrderNumbers(cookieValue).filter((number) => number !== orderNumber);
  return [orderNumber, ...others]
    .slice(0, MAX_GRANTS)
    .map((number) => `${number}.${accessToken(number)}`)
    .join('~');
}
