import 'server-only';
import { cookies, headers } from 'next/headers';
import { hasLocale, type Locale } from 'next-intl';
import { routing } from '@/i18n/routing';
import {
  CART_COOKIE,
  CART_COOKIE_MAX_AGE_SECONDS,
  type CartLine,
  DELIVERY_ZONE_COOKIE,
  MAX_SAVED_LINES,
  parseCart,
  SAVED_COOKIE,
  parseRemovedLine,
  REMOVED_LINE_COOKIE,
  REMOVED_LINE_MAX_AGE_SECONDS,
  type RemovedLine,
  serializeCart,
  serializeRemovedLine,
} from '@/lib/cart-cookie';
import {
  parseReorderSummary,
  REORDER_COOKIE,
  REORDER_MAX_AGE_SECONDS,
  type ReorderSummary,
  serializeReorderSummary,
} from '@/lib/reorder-summary';
import { HISTORY_COOKIE, ORDER_ACCESS_COOKIE, ORDER_ACCESS_MAX_AGE_SECONDS } from '@/server/order-access';

// Request helpers for Server Actions and pages: cookies, the client's address
// and form fields. The functions in src/server/ never read these themselves;
// they get the values as input and context (CLAUDE.md).

// Secure cookies need HTTPS; browsers also accept them on http://localhost.
const secure = process.env.NODE_ENV === 'production';

/** The cart from its cookie (bad parts are dropped, see parseCart). */
export async function readCart(): Promise<CartLine[]> {
  return parseCart((await cookies()).get(CART_COOKIE)?.value);
}

/**
 * Saves the cart (Server Actions and route handlers); an empty cart deletes
 * the cookie. A change to the cart also forgets the removed line, so "Undo"
 * only ever undoes the last change.
 */
export async function writeCart(lines: CartLine[]): Promise<void> {
  const value = serializeCart(lines);
  const jar = await cookies();
  // Not HttpOnly: the header reads the item count in the browser. It holds no secrets.
  jar.set(CART_COOKIE, value, {
    path: '/',
    maxAge: value ? CART_COOKIE_MAX_AGE_SECONDS : 0,
    sameSite: 'lax',
    secure,
    httpOnly: false,
  });
  if (jar.has(REMOVED_LINE_COOKIE)) await writeRemovedLine(null);
  if (jar.has(REORDER_COOKIE)) await writeReorderSummary(null);
}

/** What "Order again" did, for the cart page (see REORDER_COOKIE). */
export async function readReorderSummary(): Promise<ReorderSummary | null> {
  return parseReorderSummary((await cookies()).get(REORDER_COOKIE)?.value);
}

/** Remembers what "Order again" did, after writeCart(), or forgets it (null). */
export async function writeReorderSummary(summary: ReorderSummary | null): Promise<void> {
  (await cookies()).set(REORDER_COOKIE, summary ? serializeReorderSummary(summary) : '', {
    path: '/',
    maxAge: summary ? REORDER_MAX_AGE_SECONDS : 0,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

/** The lines saved for later (see SAVED_COOKIE). */
export async function readSaved(): Promise<CartLine[]> {
  return parseCart((await cookies()).get(SAVED_COOKIE)?.value, MAX_SAVED_LINES);
}

/** Saves the saved-for-later lines; none deletes the cookie. Only the server reads it. */
export async function writeSaved(lines: CartLine[]): Promise<void> {
  const value = serializeCart(lines);
  (await cookies()).set(SAVED_COOKIE, value, {
    path: '/',
    maxAge: value ? CART_COOKIE_MAX_AGE_SECONDS : 0,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

/** The line the shopper removed last, for "Undo" (see REMOVED_LINE_COOKIE). */
export async function readRemovedLine(): Promise<RemovedLine | null> {
  return parseRemovedLine((await cookies()).get(REMOVED_LINE_COOKIE)?.value);
}

/** Remembers the removed line after writeCart(), or forgets it (null). */
export async function writeRemovedLine(line: RemovedLine | null): Promise<void> {
  (await cookies()).set(REMOVED_LINE_COOKIE, line ? serializeRemovedLine(line) : '', {
    path: '/',
    maxAge: line ? REMOVED_LINE_MAX_AGE_SECONDS : 0,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

const DELIVERY_ZONE_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;

/** The delivery area the shopper chose last, unchecked (see DELIVERY_ZONE_COOKIE). */
export async function readDeliveryZone(): Promise<string | undefined> {
  return (await cookies()).get(DELIVERY_ZONE_COOKIE)?.value;
}

/** Remembers the shopper's delivery area (Server Actions only). */
export async function writeDeliveryZone(zoneId: number): Promise<void> {
  (await cookies()).set(DELIVERY_ZONE_COOKIE, String(zoneId), {
    path: '/',
    maxAge: DELIVERY_ZONE_MAX_AGE_SECONDS,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

export async function readOrderAccess(): Promise<string | undefined> {
  return (await cookies()).get(ORDER_ACCESS_COOKIE)?.value;
}

/** Saves which orders this browser may see (Server Actions only). */
export async function writeOrderAccess(value: string): Promise<void> {
  (await cookies()).set(ORDER_ACCESS_COOKIE, value, {
    path: '/',
    maxAge: ORDER_ACCESS_MAX_AGE_SECONDS,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

/** The phone proved for "Show my past orders", unchecked (see HISTORY_COOKIE). */
export async function readHistory(): Promise<string | undefined> {
  return (await cookies()).get(HISTORY_COOKIE)?.value;
}

/** Remembers a proved phone (a signed value), or forgets it (null). Server Actions only. */
export async function writeHistory(value: string | null): Promise<void> {
  (await cookies()).set(HISTORY_COOKIE, value ?? '', {
    path: '/',
    maxAge: value ? ORDER_ACCESS_MAX_AGE_SECONDS : 0,
    sameSite: 'lax',
    secure,
    httpOnly: true,
  });
}

/**
 * The client's IP address, for rate limits. Behind Vercel (the planned host)
 * these headers are set by the platform; other hosts must set or strip them in
 * their proxy, or a client could pick its own value.
 */
export async function clientAddress(): Promise<string> {
  const list = await headers();
  const forwarded = list.get('x-forwarded-for')?.split(',')[0]?.trim();
  return list.get('x-real-ip')?.trim() || forwarded || 'unknown';
}

/**
 * True when the browser posted the form itself, because JavaScript is off or
 * has not loaded yet. With JavaScript, React sends the form with a
 * Next-Action header.
 *
 * Next.js 16 answers such a post on a page that streams part of its content
 * (cart, checkout, search, an order) with only that part, without the page
 * around it, and the browser shows a blank screen. So actions answer these
 * posts with a redirect to a page (post/redirect/get). Only codes go in the
 * address, never what the shopper typed.
 */
export async function isPlainFormPost(): Promise<boolean> {
  return !(await headers()).has('next-action');
}

/** A text field of a submitted form ('' when missing or a file). */
export function formText(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === 'string' ? value : '';
}

/**
 * The page's language, sent by forms as a hidden field: Server Actions can't
 * read the address's language (`next/root-params` doesn't work in them).
 */
export function formLocale(formData: FormData): Locale {
  const value = formText(formData, 'locale');
  return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
}
