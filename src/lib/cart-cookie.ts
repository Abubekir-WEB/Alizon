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

/** The cart cookie's value in a `document.cookie` string, if there is one. */
export function cartCookieValue(cookies: string): string | undefined {
  const part = cookies.split('; ').find((entry) => entry.startsWith(`${CART_COOKIE}=`));
  return part?.slice(CART_COOKIE.length + 1);
}

export type CartLine = { productId: number; quantity: number };

// "v1.12x2.7x1": a version, then product ID x quantity per line. Only letters,
// digits and dots, so the value never needs escaping in a cookie.
const VERSION = 'v1';
const LINE = /^(\d{1,9})x(\d{1,2})$/;

/**
 * Reads a cart cookie. Anything unexpected (another version, a bad line, a
 * zero or too large quantity, a repeated product, more than 50 lines) is left
 * out: the cookie is only a list of wishes, never trusted.
 */
export function parseCart(value: string | null | undefined): CartLine[] {
  if (!value) return [];
  let text: string;
  try {
    text = decodeURIComponent(value);
  } catch {
    return [];
  }
  const [version, ...parts] = text.split('.');
  if (version !== VERSION) return [];

  const lines: CartLine[] = [];
  const seen = new Set<number>();
  for (const part of parts) {
    if (lines.length === MAX_CART_LINES) break;
    const match = LINE.exec(part);
    if (!match) continue;
    const productId = Number(match[1]);
    const quantity = Number(match[2]);
    if (productId < 1 || quantity < 1 || quantity > MAX_LINE_QUANTITY || seen.has(productId)) continue;
    seen.add(productId);
    lines.push({ productId, quantity });
  }
  return lines;
}

/** The cookie value for these lines; an empty string means "delete the cookie". */
export function serializeCart(lines: readonly CartLine[]): string {
  if (lines.length === 0) return '';
  return [VERSION, ...lines.map((line) => `${line.productId}x${line.quantity}`)].join('.');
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
 * is added at the end. The caller checks stock and the 50-line limit.
 */
export function withQuantity(lines: readonly CartLine[], productId: number, quantity: number): CartLine[] {
  if (quantity <= 0) return lines.filter((line) => line.productId !== productId);
  if (lines.some((line) => line.productId === productId)) {
    return lines.map((line) => (line.productId === productId ? { productId, quantity } : line));
  }
  return [...lines, { productId, quantity }];
}
