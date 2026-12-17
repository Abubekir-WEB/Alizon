// The cart lives in a cookie: no account needed, it survives reloads, and the
// server can render the cart page from it. It holds only product IDs and
// quantities, never prices: the server prices every line from the database
// (src/server/cart.ts). Only the server writes it (Server Actions and POST
// /api/cart); the browser reads it to show the item count in the header, so it
// is not HttpOnly (nothing secret). No imports: the browser uses this file too.

export const CART_COOKIE = 'alizon_cart';
export const CART_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days
export const MAX_CART_LINES = 50;
export const MAX_LINE_QUANTITY = 99;
/** Fired on `window` after the server changed the cart cookie. */
export const CART_CHANGED_EVENT = 'alizon:cart-changed';
/**
 * The delivery area the shopper chose last (an area ID), for the delivery fee
 * on the cart and checkout pages. Only the server reads and writes it
 * (HttpOnly), and checks it against the areas served wherever it is used.
 */
export const DELIVERY_ZONE_COOKIE = 'alizon_zone';

/** The cart cookie's value in a `document.cookie` string, if there is one. */
export function cartCookieValue(cookies: string): string | undefined {
  const part = cookies.split('; ').find((entry) => entry.startsWith(`${CART_COOKIE}=`));
  return part?.slice(CART_COOKIE.length + 1);
}

/** `replace`: if it runs out, the shopper wants something similar instead of a refund. */
export type CartLine = { productId: number; quantity: number; replace?: boolean };

// "v2.12x2.7x1r": a version, then product ID x quantity per line, and "r" when
// the shopper wants a replacement if it runs out. Only letters, digits and
// dots, so the value never needs escaping in a cookie. "v1" (no flags) is
// still read.
const VERSION = 'v2';
const VERSIONS = ['v1', 'v2'];
const LINE = /^(\d{1,9})x(\d{1,2})(r?)$/;

/**
 * Lines "saved for later": out of the cart, nothing reserved, in a cookie of
 * their own (HttpOnly: only the server reads it), in the cart's format.
 */
export const SAVED_COOKIE = 'alizon_saved';
export const MAX_SAVED_LINES = 20;

/**
 * Reads a cart cookie (or the saved-for-later one, with its own `maxLines`).
 * Anything unexpected (another version, a bad line, a zero or too large
 * quantity, a repeated product, more than 50 lines) is left out: the cookie
 * is only a list of wishes, never trusted.
 */
export function parseCart(value: string | null | undefined, maxLines = MAX_CART_LINES): CartLine[] {
  if (!value) return [];
  let text: string;
  try {
    text = decodeURIComponent(value);
  } catch {
    return [];
  }
  const [version, ...parts] = text.split('.');
  if (!VERSIONS.includes(version)) return [];

  const lines: CartLine[] = [];
  const seen = new Set<number>();
  for (const part of parts) {
    if (lines.length === maxLines) break;
    const match = LINE.exec(part);
    if (!match) continue;
    const productId = Number(match[1]);
    const quantity = Number(match[2]);
    if (productId < 1 || quantity < 1 || quantity > MAX_LINE_QUANTITY || seen.has(productId)) continue;
    seen.add(productId);
    lines.push(match[3] ? { productId, quantity, replace: true } : { productId, quantity });
  }
  return lines;
}

/** The cookie value for these lines; an empty string means "delete the cookie". */
export function serializeCart(lines: readonly CartLine[]): string {
  if (lines.length === 0) return '';
  return [VERSION, ...lines.map((line) => `${line.productId}x${line.quantity}${line.replace ? 'r' : ''}`)].join('.');
}

/** Number of packs in the cart (the header's count). */
export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

export function quantityInCart(lines: readonly CartLine[], productId: number): number {
  return lines.find((line) => line.productId === productId)?.quantity ?? 0;
}

/**
 * The cart with one product's quantity set: 0 removes the line, a new product
 * is added at the end (its replace choice kept). The caller checks stock and
 * the 50-line limit.
 */
export function withQuantity(lines: readonly CartLine[], productId: number, quantity: number): CartLine[] {
  if (quantity <= 0) return lines.filter((line) => line.productId !== productId);
  if (lines.some((line) => line.productId === productId)) {
    return lines.map((line) => (line.productId === productId ? { ...line, quantity } : line));
  }
  return [...lines, { productId, quantity }];
}

/**
 * The cart with a product's line at `index` (counted without that line),
 * holding `quantity`: "Undo" after Remove puts a line back where it was.
 */
export function withLineAt(lines: readonly CartLine[], productId: number, quantity: number, index: number): CartLine[] {
  const others = lines.filter((line) => line.productId !== productId);
  const at = Math.min(Math.max(Math.trunc(index), 0), others.length);
  return [...others.slice(0, at), { productId, quantity }, ...others.slice(at)];
}

// --- The last removed line ("Undo") -------------------------------------------

/**
 * The line the shopper removed last, so the cart page can offer to put it
 * back. A cookie of its own (HttpOnly, short-lived); any other change to the
 * cart forgets it. Like the cart, only a wish: the server checks it again.
 */
export const REMOVED_LINE_COOKIE = 'alizon_cart_removed';
export const REMOVED_LINE_MAX_AGE_SECONDS = 15 * 60;

/** A removed line: its product and quantity, and where it was in the cart (0 = first). */
export type RemovedLine = CartLine & { index: number };

const REMOVED = /^v1\.(\d{1,9})x(\d{1,2})@(\d{1,2})$/;

export function serializeRemovedLine({ productId, quantity, index }: RemovedLine): string {
  return `v1.${productId}x${quantity}@${index}`;
}

/** Reads the removed-line cookie; null when there is none or it is not as written. */
export function parseRemovedLine(value: string | null | undefined): RemovedLine | null {
  const match = value ? REMOVED.exec(value) : null;
  if (!match) return null;
  const [productId, quantity, index] = [Number(match[1]), Number(match[2]), Number(match[3])];
  if (productId < 1 || quantity < 1 || quantity > MAX_LINE_QUANTITY || index >= MAX_CART_LINES) return null;
  return { productId, quantity, index };
}
