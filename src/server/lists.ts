import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, asc, count, desc, eq, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { orderItems, orders, savedListItems, savedLists } from '@/db/schema';
import { type CartLine, MAX_LINE_QUANTITY } from '@/lib/cart-cookie';
import { normalizeOrderNumber } from '@/lib/order-number';
import type { ReorderSummary } from '@/lib/reorder-summary';
import type { SizeUnit } from '@/lib/units';
import type { Tx } from './audit';
import { addLinesToCart } from './buy-again';
import { loadCartProducts } from './cart';
import { keyedHash } from './keyed-hash';
import { grantedOrderNumbers, historyPhone } from './order-access';
import { consumeRateLimits, RATE_LIMITS } from './rate-limit';

// Saved lists ("my weekly basket", Milestone 8.6). Only for a phone proved
// with an order number ("Show my past orders", the history cookie): the owner
// is a keyed hash of that phone, never the phone. Every function takes the
// cookie as context and checks it; a list of another owner, a made-up id and
// a deleted list all give the same answer (not found). Product lines only.

export const MAX_LISTS = 5;
export const MAX_LIST_ITEMS = 50;
export const LIST_NAME_MAX = 60;

export type ListsContext = {
  /** The history cookie (alizon_history), unchecked. */
  history?: string;
  locale: Locale;
};

/** Where products come from when they go into a list. */
export type ListSource =
  | { source: 'product'; productId: unknown }
  | { source: 'cart' }
  | { source: 'order'; number: unknown };

/** What adding needs besides the list: the cart, and the orders this browser may see. */
export type ListSourceContext = ListsContext & { cart: CartLine[]; orderAccess?: string };

function ownerOf(history: string | undefined): string | null {
  const phone = historyPhone(history);
  return phone ? keyedHash('list-owner', phone) : null;
}

const listIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);
const newListId = () => randomBytes(16).toString('base64url'); // 128 bits, 22 letters

/** A list name as kept: spaces trimmed and joined, 1 to 60 letters; null otherwise. */
export function normalizeListName(input: unknown): string | null {
  if (typeof input !== 'string' || input.length > 500) return null;
  const name = input.trim().replace(/\s+/g, ' ');
  const letters = Array.from(name).length;
  return letters >= 1 && letters <= LIST_NAME_MAX ? name : null;
}

export type ListSummary = { id: string; name: string; itemCount: number };

/** The owner's lists, most recently changed first; `no_owner` without a proved phone. */
export async function getLists(
  _input: Record<string, never>,
  context: ListsContext,
): Promise<{ status: 'no_owner' } | { status: 'ok'; lists: ListSummary[] }> {
  const owner = ownerOf(context.history);
  if (!owner) return { status: 'no_owner' };
  const lists = await getDb()
    .select({ id: savedLists.id, name: savedLists.name, itemCount: count(savedListItems.productId) })
    .from(savedLists)
    .leftJoin(savedListItems, eq(savedListItems.listId, savedLists.id))
    .where(eq(savedLists.ownerKey, owner))
    .groupBy(savedLists.id)
    .orderBy(desc(savedLists.updatedAt), asc(savedLists.id));
  return { status: 'ok', lists };
}

export type ListItemView = {
  productId: number;
  slug: string;
  name: string;
  sizeValue: number;
  sizeUnit: SizeUnit;
  /** Today's price. */
  priceSantim: number;
  quantity: number;
  /** Not sold any more, or none left today. */
  issue: 'unavailable' | 'out_of_stock' | null;
};

export type ListView = { id: string; name: string; items: ListItemView[] };

/** One of the owner's lists with today's names and prices, or null (not theirs, or no such list). */
export async function getList(input: { id: unknown }, context: ListsContext): Promise<ListView | null> {
  const owner = ownerOf(context.history);
  const id = listIdSchema.safeParse(input.id);
  if (!owner || !id.success) return null;
  const db = getDb();
  const [list] = await db
    .select({ id: savedLists.id, name: savedLists.name })
    .from(savedLists)
    .where(and(eq(savedLists.id, id.data), eq(savedLists.ownerKey, owner)));
  if (!list) return null;
  const items = await db
    .select({ productId: savedListItems.productId, quantity: savedListItems.quantity })
    .from(savedListItems)
    .where(eq(savedListItems.listId, list.id))
    .orderBy(asc(savedListItems.createdAt), asc(savedListItems.productId));
  const rows = new Map(
    (await loadCartProducts(db, items.map((item) => item.productId), context.locale)).map((row) => [row.id, row]),
  );
  return {
    ...list,
    items: items.flatMap(({ productId, quantity }) => {
      const row = rows.get(productId);
      if (!row) return [];
      const issue = !row.sellable ? 'unavailable' : row.stockQuantity !== null && row.stockQuantity <= 0 ? 'out_of_stock' : null;
      const { slug, name, sizeValue, sizeUnit, priceSantim } = row;
      return [{ productId, slug, name, sizeValue, sizeUnit, priceSantim, quantity, issue }];
    }),
  };
}

export type ListChangeResult =
  | { status: 'done'; id: string }
  /** No proved phone: lists need "Show my past orders" first. */
  | { status: 'no_owner' }
  /** Not the owner's list, no such list, or (adding) no such order for this browser. */
  | { status: 'not_found' }
  | { status: 'invalid' }
  | { status: 'too_many_lists' }
  | { status: 'list_full' }
  /** Nothing that can be bought to add. */
  | { status: 'unavailable' }
  | { status: 'rate_limited' };

/** Checks the owner and counts one change against their limit. */
async function writer(context: ListsContext): Promise<{ owner: string } | ListChangeResult> {
  const owner = ownerOf(context.history);
  if (!owner) return { status: 'no_owner' };
  const limit = await consumeRateLimits([{ rule: RATE_LIMITS.listWritesPerOwner, identifier: owner }]);
  return limit.allowed ? { owner } : { status: 'rate_limited' };
}

/** Locks the owner's list for the rest of the transaction; false when it isn't theirs. */
async function lockList(tx: Tx, id: string, owner: string): Promise<boolean> {
  const [row] = await tx
    .select({ id: savedLists.id })
    .from(savedLists)
    .where(and(eq(savedLists.id, id), eq(savedLists.ownerKey, owner)))
    .for('update');
  return row !== undefined;
}

/** A new list (at most 5 per owner), with products from `source` when given. */
export async function createList(
  input: { name: unknown } & Partial<ListSource>,
  context: ListSourceContext,
): Promise<ListChangeResult> {
  const name = normalizeListName(input.name);
  if (!name) return { status: 'invalid' };
  const lines = input.source ? await sourceLines(input as ListSource, context) : [];
  if (lines === null) return { status: 'not_found' };
  if (input.source && lines.length === 0) return { status: 'unavailable' };
  const who = await writer(context);
  if (!('owner' in who)) return who;
  const id = newListId();
  return getDb().transaction(async (tx) => {
    // One owner's creates one after another, so two at once can't make a sixth list.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`saved-lists:${who.owner}`}))`);
    const [{ lists }] = await tx.select({ lists: count() }).from(savedLists).where(eq(savedLists.ownerKey, who.owner));
    if (lists >= MAX_LISTS) return { status: 'too_many_lists' } as const;
    if (lines.length > MAX_LIST_ITEMS) return { status: 'list_full' } as const;
    await tx.insert(savedLists).values({ id, ownerKey: who.owner, name });
    if (lines.length > 0) await tx.insert(savedListItems).values(lines.map((line) => ({ listId: id, ...line })));
    return { status: 'done', id } as const;
  });
}

export async function renameList(input: { id: unknown; name: unknown }, context: ListsContext): Promise<ListChangeResult> {
  const id = listIdSchema.safeParse(input.id);
  const name = normalizeListName(input.name);
  if (!id.success) return { status: 'not_found' };
  if (!name) return { status: 'invalid' };
  const who = await writer(context);
  if (!('owner' in who)) return who;
  const [row] = await getDb()
    .update(savedLists)
    .set({ name })
    .where(and(eq(savedLists.id, id.data), eq(savedLists.ownerKey, who.owner)))
    .returning({ id: savedLists.id });
  return row ? { status: 'done', id: row.id } : { status: 'not_found' };
}

export async function deleteList(input: { id: unknown }, context: ListsContext): Promise<ListChangeResult> {
  const id = listIdSchema.safeParse(input.id);
  if (!id.success) return { status: 'not_found' };
  const who = await writer(context);
  if (!('owner' in who)) return who;
  const [row] = await getDb()
    .delete(savedLists)
    .where(and(eq(savedLists.id, id.data), eq(savedLists.ownerKey, who.owner)))
    .returning({ id: savedLists.id });
  return row ? { status: 'done', id: row.id } : { status: 'not_found' };
}

/**
 * The products a source puts in a list: one pack of a product, the cart's
 * lines, or an order's lines (only an order this browser may see). Only
 * products on sale now; null for an order that can't be used.
 */
async function sourceLines(
  input: ListSource,
  context: ListSourceContext,
): Promise<{ productId: number; quantity: number }[] | null> {
  let lines: { productId: number; quantity: number }[];
  if (input.source === 'product') {
    const productId = z.coerce.number().int().positive().max(2_147_483_647).safeParse(input.productId);
    lines = productId.success ? [{ productId: productId.data, quantity: 1 }] : [];
  } else if (input.source === 'cart') {
    lines = context.cart.filter((line) => line.quantity > 0).map(({ productId, quantity }) => ({ productId, quantity }));
  } else {
    const number = normalizeOrderNumber(z.string().max(40).catch('').parse(input.number));
    if (!number || !grantedOrderNumbers(context.orderAccess).includes(number)) return null;
    lines = await getDb()
      .select({ productId: orderItems.productId, quantity: orderItems.quantity })
      .from(orderItems)
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(eq(orders.number, number));
  }
  if (lines.length === 0) return [];
  const sellable = new Set(
    (await loadCartProducts(getDb(), lines.map((line) => line.productId), context.locale))
      .filter((row) => row.sellable)
      .map((row) => row.id),
  );
  return lines.filter((line) => sellable.has(line.productId));
}

/**
 * What the "Add to a list" page offers to add: how many products can go in,
 * and the product's name when it is one; null for an order this browser can't use.
 */
export async function describeListSource(
  input: ListSource,
  context: ListSourceContext,
): Promise<{ count: number; productName: string | null } | null> {
  const lines = await sourceLines(input, context);
  if (lines === null) return null;
  if (input.source !== 'product' || lines.length === 0) return { count: lines.length, productName: null };
  const [row] = await loadCartProducts(getDb(), [lines[0].productId], context.locale);
  return { count: 1, productName: row?.name ?? null };
}

/** Adds products to a list (packs added to what it has, at most 99 each); all or nothing past 50 products. */
export async function addToList(input: { id: unknown } & ListSource, context: ListSourceContext): Promise<ListChangeResult> {
  const id = listIdSchema.safeParse(input.id);
  if (!id.success) return { status: 'not_found' };
  const lines = await sourceLines(input, context);
  if (lines === null) return { status: 'not_found' };
  if (lines.length === 0) return { status: 'unavailable' };
  const who = await writer(context);
  if (!('owner' in who)) return who;
  return getDb().transaction(async (tx) => {
    if (!(await lockList(tx, id.data, who.owner))) return { status: 'not_found' } as const;
    const existing = await tx
      .select({ productId: savedListItems.productId })
      .from(savedListItems)
      .where(eq(savedListItems.listId, id.data));
    const have = new Set(existing.map((row) => row.productId));
    const added = lines.filter((line) => !have.has(line.productId)).length;
    if (have.size + added > MAX_LIST_ITEMS) return { status: 'list_full' } as const;
    await tx
      .insert(savedListItems)
      .values(lines.map((line) => ({ listId: id.data, ...line })))
      .onConflictDoUpdate({
        target: [savedListItems.listId, savedListItems.productId],
        set: { quantity: sql`least(${savedListItems.quantity} + excluded.quantity, ${MAX_LINE_QUANTITY})`, updatedAt: new Date() },
      });
    await tx.update(savedLists).set({ updatedAt: new Date() }).where(eq(savedLists.id, id.data));
    return { status: 'done', id: id.data } as const;
  });
}

/** Sets a product's packs in a list (1 to 99); 0 takes it out. */
export async function setListItem(
  input: { id: unknown; productId: unknown; quantity: unknown },
  context: ListsContext,
): Promise<ListChangeResult> {
  const id = listIdSchema.safeParse(input.id);
  const parsed = z
    .object({
      productId: z.coerce.number().int().positive().max(2_147_483_647),
      quantity: z.coerce.number().int().min(0).max(MAX_LINE_QUANTITY),
    })
    .safeParse(input);
  if (!id.success) return { status: 'not_found' };
  if (!parsed.success) return { status: 'invalid' };
  const { productId, quantity } = parsed.data;
  const who = await writer(context);
  if (!('owner' in who)) return who;
  return getDb().transaction(async (tx) => {
    if (!(await lockList(tx, id.data, who.owner))) return { status: 'not_found' } as const;
    const item = and(eq(savedListItems.listId, id.data), eq(savedListItems.productId, productId));
    if (quantity === 0) await tx.delete(savedListItems).where(item);
    else await tx.update(savedListItems).set({ quantity }).where(item);
    await tx.update(savedLists).set({ updatedAt: new Date() }).where(eq(savedLists.id, id.data));
    return { status: 'done', id: id.data } as const;
  });
}

/** "Add all to cart": the list's products at today's prices, as "Order again" does. */
export async function listToCart(
  input: { id: unknown },
  context: ListsContext & { cart: CartLine[] },
): Promise<{ status: 'done'; cart: CartLine[]; summary: ReorderSummary } | { status: 'not_found' }> {
  const list = await getList(input, context);
  if (!list) return { status: 'not_found' };
  const lines = list.items.map(({ productId, quantity }) => ({ productId, quantity }));
  return { status: 'done', ...(await addLinesToCart(lines, null, context.cart, context.locale)) };
}
