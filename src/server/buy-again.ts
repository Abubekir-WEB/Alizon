import 'server-only';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { orderItems, orders } from '@/db/schema';
import { type CartLine, MAX_CART_LINES, MAX_LINE_QUANTITY, quantityInCart, withQuantity } from '@/lib/cart-cookie';
import { normalizeOrderNumber } from '@/lib/order-number';
import { PLACE_HOLDING_STATUSES } from '@/lib/order-status';
import type { ReorderSummary } from '@/lib/reorder-summary';
import { loadCartProducts } from './cart';
import type { ProductCard } from './catalog';
import { getCachedShopProducts } from './catalog-cache';
import { grantedOrderNumbers, historyPhone } from './order-access';

// Returning customers (Milestone 8.6): "Buy again" and "Order again". Both see
// only orders this browser may see: the ones in its order-access cookie, and
// (Buy again only) the orders of a phone proved with an order number
// ("Show my past orders", the history cookie). Product lines only: never a
// name, phone or address. The cookies' values come in as context, unchecked;
// their signatures are checked here.

export type HistoryContext = {
  /** The order-access cookie (alizon_orders). */
  orderAccess?: string;
  /** The history cookie (alizon_history). */
  history?: string;
  locale: Locale;
};

/** Paid and later orders: what the shopper really bought (not unpaid, cancelled or expired ones). */
const BOUGHT = PLACE_HOLDING_STATUSES;
export const BUY_AGAIN_COUNT = 8;

/**
 * Up to `limit` products this shopper bought, most recent first, as the
 * catalog's cards (today's price and stock). Products no longer sold are left
 * out, and so are `exclude` (e.g. what is already in the cart).
 */
export async function getBuyAgain(
  input: { limit?: number; exclude?: number[] },
  context: HistoryContext,
): Promise<ProductCard[]> {
  const { limit, exclude } = z
    .object({
      limit: z.number().int().min(1).max(24).default(BUY_AGAIN_COUNT),
      exclude: z.array(z.number().int()).max(100).default([]),
    })
    .parse(input);
  const numbers = grantedOrderNumbers(context.orderAccess);
  const phone = historyPhone(context.history);
  if (numbers.length === 0 && !phone) return [];

  const lastBought = sql`max(${orders.createdAt})`;
  const rows = await getDb()
    .select({ productId: orderItems.productId })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        inArray(orders.status, [...BOUGHT]),
        or(
          numbers.length > 0 ? inArray(orders.number, numbers) : undefined,
          phone ? eq(orders.customerPhone, phone) : undefined,
        ),
      ),
    )
    .groupBy(orderItems.productId)
    .orderBy(desc(lastBought), orderItems.productId)
    .limit(limit + exclude.length + 20);

  const cards = new Map((await getCachedShopProducts(context.locale)).map((card) => [card.id, card]));
  const skip = new Set(exclude);
  return rows
    .filter((row) => !skip.has(row.productId))
    .flatMap((row) => cards.get(row.productId) ?? [])
    .slice(0, limit);
}

export type ReorderResult =
  | { status: 'done'; cart: CartLine[]; summary: ReorderSummary }
  /** Not an order number, or not one this browser may see: the same answer. */
  | { status: 'not_found' };

/**
 * "Order again": puts an order's products in the cart at today's price, as
 * many packs as ordered (added to what the cart already has), fewer when
 * stock or the most per product says so. Products no longer sold or out of
 * stock are left out. Only orders in this browser's order-access cookie.
 */
export async function reorder(
  input: { number: unknown },
  context: { orderAccess?: string; cart: CartLine[]; locale: Locale },
): Promise<ReorderResult> {
  const number = normalizeOrderNumber(z.string().max(40).catch('').parse(input.number));
  if (!number || !grantedOrderNumbers(context.orderAccess).includes(number)) return { status: 'not_found' };

  const items = await getDb()
    .select({ productId: orderItems.productId, quantity: orderItems.quantity, paidSantim: orderItems.unitPriceSantim })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(eq(orders.number, number))
    .orderBy(orderItems.productId);
  if (items.length === 0) return { status: 'not_found' };
  return { status: 'done', ...(await addLinesToCart(items, number, context.cart, context.locale)) };
}

/** The most recent order this browser may see (the shopping helper's "order my last order again"), or null. */
export async function latestGrantedOrder(context: { orderAccess?: string }): Promise<string | null> {
  const numbers = grantedOrderNumbers(context.orderAccess);
  if (numbers.length === 0) return null;
  const [row] = await getDb()
    .select({ number: orders.number })
    .from(orders)
    .where(inArray(orders.number, numbers))
    .orderBy(desc(orders.createdAt))
    .limit(1);
  return row?.number ?? null;
}

/**
 * Puts products in the cart (Order again, a saved list's "Add all to cart"):
 * as many packs as each line asks, added to what the cart has, fewer when
 * stock or the most per product says so; products no longer sold or out of
 * stock are left out. `paidSantim`: what an order paid, to say which prices changed.
 */
export async function addLinesToCart(
  lines: { productId: number; quantity: number; paidSantim?: number }[],
  orderNumber: string | null,
  cart: CartLine[],
  locale: Locale,
): Promise<{ cart: CartLine[]; summary: ReorderSummary }> {
  const rows = new Map(
    (await loadCartProducts(getDb(), lines.map((line) => line.productId), locale)).map((row) => [row.id, row]),
  );
  const summary: ReorderSummary = { orderNumber, added: 0, limited: [], unavailable: [], changed: [], cartFull: [] };
  for (const item of lines) {
    const row = rows.get(item.productId);
    const stock = Math.min(row?.stockQuantity ?? MAX_LINE_QUANTITY, MAX_LINE_QUANTITY);
    if (!row || !row.sellable || stock <= 0) {
      summary.unavailable.push(item.productId);
      continue;
    }
    const inCart = quantityInCart(cart, item.productId);
    if (inCart === 0 && cart.length >= MAX_CART_LINES) {
      summary.cartFull.push(item.productId);
      continue;
    }
    const wanted = inCart + item.quantity;
    const quantity = Math.min(wanted, stock);
    if (quantity < wanted) summary.limited.push(item.productId);
    if (quantity > inCart) {
      cart = withQuantity(cart, item.productId, quantity);
      summary.added += 1;
    }
    if (item.paidSantim !== undefined && row.priceSantim !== item.paidSantim) {
      summary.changed.push({ productId: item.productId, oldPriceSantim: item.paidSantim });
    }
  }
  return { cart, summary };
}

export type ReorderNotice = {
  orderNumber: string | null;
  added: number;
  limited: string[];
  unavailable: string[];
  changed: { name: string; oldPriceSantim: number; priceSantim: number }[];
  cartFull: string[];
};

/** The summary with product names and today's prices, for the cart page. */
export async function describeReorder(summary: ReorderSummary, locale: Locale): Promise<ReorderNotice> {
  const ids = [
    ...new Set([...summary.limited, ...summary.unavailable, ...summary.changed.map((c) => c.productId), ...summary.cartFull]),
  ];
  const rows = new Map((await loadCartProducts(getDb(), ids, locale)).map((row) => [row.id, row]));
  const names = (list: number[]) => list.flatMap((id) => rows.get(id)?.name ?? []);
  return {
    orderNumber: summary.orderNumber,
    added: summary.added,
    limited: names(summary.limited),
    unavailable: names(summary.unavailable),
    changed: summary.changed.flatMap(({ productId, oldPriceSantim }) => {
      const row = rows.get(productId);
      return row ? [{ name: row.name, oldPriceSantim, priceSantim: row.priceSantim }] : [];
    }),
    cartFull: names(summary.cartFull),
  };
}
