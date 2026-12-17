import { ORDER_NUMBER_PATTERN } from './order-number';

// What "Order again" or a saved list's "Add all to cart" did, shown on the cart
// page (Milestone 8.6). Kept in a short HttpOnly cookie, not in the address:
// product ids and prices only.
// "v1.<order, empty for a list>.<lines added>.<limited>.<unavailable>.<changed>.<cart full>",
// lists of ids joined with "-", a changed price as "<id>x<old price in santim>".

export const REORDER_COOKIE = 'alizon_reorder';
/** Long enough to reach the cart page; any change to the cart forgets it sooner. */
export const REORDER_MAX_AGE_SECONDS = 5 * 60;
const MAX_IDS = 50;

export type ReorderSummary = {
  /** The order, or null for a saved list. */
  orderNumber: string | null;
  /** Lines added or topped up. */
  added: number;
  /** Products added with fewer packs than ordered (stock, or the most per product). */
  limited: number[];
  /** Products no longer sold, or out of stock. */
  unavailable: number[];
  /** Products whose price is not what the order paid. */
  changed: { productId: number; oldPriceSantim: number }[];
  /** Products left out because the cart has no room for more lines. */
  cartFull: number[];
};

const ID = '\\d{1,9}';
const ids = `((?:${ID}(?:-${ID}){0,${MAX_IDS - 1}})?)`;
const prices = `((?:${ID}x${ID}(?:-${ID}x${ID}){0,${MAX_IDS - 1}})?)`;
const SUMMARY = new RegExp(
  `^v1\\.((?:${ORDER_NUMBER_PATTERN.slice(1, -1)})?)\\.(\\d{1,2})\\.${ids}\\.${ids}\\.${prices}\\.${ids}$`,
);

const joinIds = (list: number[]) => list.slice(0, MAX_IDS).join('-');
const splitIds = (text: string) => (text ? text.split('-').map(Number) : []);

export function serializeReorderSummary(summary: ReorderSummary): string {
  return [
    'v1',
    summary.orderNumber ?? '',
    Math.min(summary.added, 99),
    joinIds(summary.limited),
    joinIds(summary.unavailable),
    summary.changed
      .slice(0, MAX_IDS)
      .map((entry) => `${entry.productId}x${entry.oldPriceSantim}`)
      .join('-'),
    joinIds(summary.cartFull),
  ].join('.');
}

/** The summary in a cookie value, or null for anything else. */
export function parseReorderSummary(value: string | null | undefined): ReorderSummary | null {
  const match = SUMMARY.exec(value ?? '');
  if (!match) return null;
  const [, orderNumber, added, limited, unavailable, changed, cartFull] = match;
  return {
    orderNumber: orderNumber || null,
    added: Number(added),
    limited: splitIds(limited),
    unavailable: splitIds(unavailable),
    changed: changed
      ? changed.split('-').map((entry) => {
          const [productId, oldPriceSantim] = entry.split('x').map(Number);
          return { productId, oldPriceSantim };
        })
      : [],
    cartFull: splitIds(cartFull),
  };
}
