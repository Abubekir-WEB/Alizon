import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Locale } from 'next-intl';
import { z } from 'zod';
import { type Db, getDb } from '@/db/client';
import { categories, products, productTranslations } from '@/db/schema';
import { routing } from '@/i18n/routing';
import {
  type CartLine,
  cartItemCount,
  MAX_CART_LINES,
  MAX_LINE_QUANTITY,
  MAX_SAVED_LINES,
  quantityInCart,
  withLineAt,
  withQuantity,
} from '@/lib/cart-cookie';
import { deliveryTotals } from '@/lib/delivery-rules';
import { lineTotalSantim, sumSantim } from '@/lib/money';
import type { SizeUnit } from '@/lib/units';
import type { Tx } from './audit';
import { type DeliveryZone, loadDeliveryZones, publicZone } from './delivery';

// The cart (CLAUDE.md "Server-side truth"). The cart itself is only product IDs
// and quantities (src/lib/cart-cookie.ts); every price, total and fee here comes
// from the database, read fresh on each call (never cached). Like every
// function in src/server/, each takes one validated input plus an explicit
// context and returns plain data: the Server Actions in src/actions/ read and
// write the cookie around them, and the voice assistant can call them later.

export type CartContext = { cart: CartLine[]; locale: Locale };
/** The cart and the lines saved for later (each from its own cookie). */
export type SavedContext = CartContext & { saved: CartLine[] };

/**
 * Why a line can't be bought as asked: the product is no longer sold, is out
 * of stock, or has fewer packs left than the cart asks for (then the line is
 * lowered to what is left).
 */
export type CartIssue = 'unavailable' | 'out_of_stock' | 'limited';

export type PricedLine = {
  productId: number;
  slug: string;
  name: string;
  sizeValue: number;
  sizeUnit: SizeUnit;
  unitPriceSantim: number;
  oldPriceSantim: number | null;
  /** Photo key, or null for the placeholder picture. */
  imageKey: string | null;
  /** Packs the cart asks for. */
  requestedQuantity: number;
  /** Packs that can be bought now: as asked, lowered to the stock, or 0. */
  quantity: number;
  /** Packs left, when stock is counted (null: not counted, e.g. fresh produce). */
  stockQuantity: number | null;
  lineTotalSantim: number;
  issue: CartIssue | null;
  /** If it runs out: replace with something similar (true) or refund (false, the default). */
  replace: boolean;
};

export type PricedCart = {
  lines: PricedLine[];
  /** Packs that can be bought. */
  itemCount: number;
  subtotalSantim: number;
  /** The delivery area's fee; 0 when no area is chosen or nothing can be bought. */
  deliveryFeeSantim: number;
  totalSantim: number;
  /** At least one line can be bought. */
  canCheckout: boolean;
  /** The delivery area the fee is for; null until the shopper chooses one. */
  zone: DeliveryZone | null;
  /** How much more the items must cost for the area's minimum order (0: reached, or no area yet). */
  shortfallSantim: number;
  /** How much more for free delivery (0: free now); null without an area, or when it has no free delivery. */
  freeDeliveryShortfallSantim: number | null;
};

const lineSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(MAX_LINE_QUANTITY),
  replace: z.boolean().optional(),
});
const contextSchema = z.object({
  cart: z.array(lineSchema).max(MAX_CART_LINES),
  locale: z.enum(routing.locales),
});
const savedContextSchema = contextSchema.extend({ saved: z.array(lineSchema).max(MAX_SAVED_LINES) });

const productIdSchema = z.coerce.number().int().positive().max(2_147_483_647);
const addInputSchema = z.object({
  productId: productIdSchema,
  quantity: z.coerce.number().int().min(1).max(MAX_LINE_QUANTITY).default(1),
});
const setInputSchema = z.object({
  productId: productIdSchema,
  quantity: z.coerce.number().int().min(0).max(MAX_LINE_QUANTITY),
});
const removeInputSchema = z.object({ productId: productIdSchema });

export type CartProductRow = {
  id: number;
  slug: string;
  name: string;
  nameEn: string;
  sizeValue: number;
  sizeUnit: SizeUnit;
  priceSantim: number;
  oldPriceSantim: number | null;
  stockQuantity: number | null;
  imageKey: string | null;
  /** Active product in an active category: the catalog shows it. */
  sellable: boolean;
};

/**
 * The cart's products with their current price and stock, in id order. With
 * `lock`, the product rows stay locked until the transaction ends (checkout:
 * prices and stock can't change between the check and the order).
 */
export async function loadCartProducts(
  db: Db | Tx,
  productIds: number[],
  locale: Locale,
  { lock = false } = {},
): Promise<CartProductRow[]> {
  if (productIds.length === 0) return [];
  const local = alias(productTranslations, 'local_text');
  const english = alias(productTranslations, 'english_text');
  const query = db
    .select({
      id: products.id,
      slug: products.slug,
      name: sql<string>`coalesce(${local.name}, ${english.name})`,
      nameEn: english.name,
      sizeValue: products.sizeValue,
      sizeUnit: products.sizeUnit,
      priceSantim: products.priceSantim,
      oldPriceSantim: products.oldPriceSantim,
      stockQuantity: products.stockQuantity,
      imageKey: products.imageKey,
      sellable: sql<boolean>`(${products.isActive} AND ${categories.isActive})`,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .innerJoin(english, and(eq(english.productId, products.id), eq(english.locale, routing.defaultLocale)))
    .leftJoin(local, and(eq(local.productId, products.id), eq(local.locale, locale)))
    .where(inArray(products.id, productIds))
    .orderBy(asc(products.id));
  return lock ? query.for('update', { of: products }) : query;
}

/**
 * Prices cart lines with the given product rows, for delivery to `zone` (its
 * fee and minimum order; none chosen yet: no fee). Lines for unknown products
 * are left out; lines that can't be bought stay in the list with an issue and
 * a quantity of 0, so the shopper sees them and can remove them.
 */
export function priceLines(cart: CartLine[], rows: CartProductRow[], zone: DeliveryZone | null): PricedCart {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const lines: PricedLine[] = [];
  for (const { productId, quantity: requested, replace } of cart) {
    const row = byId.get(productId);
    if (!row) continue;
    let quantity = requested;
    let issue: CartIssue | null = null;
    if (!row.sellable) {
      quantity = 0;
      issue = 'unavailable';
    } else if (row.stockQuantity !== null && row.stockQuantity <= 0) {
      quantity = 0;
      issue = 'out_of_stock';
    } else if (row.stockQuantity !== null && requested > row.stockQuantity) {
      quantity = row.stockQuantity;
      issue = 'limited';
    }
    lines.push({
      productId,
      slug: row.slug,
      name: row.name,
      sizeValue: row.sizeValue,
      sizeUnit: row.sizeUnit,
      unitPriceSantim: row.priceSantim,
      oldPriceSantim: row.oldPriceSantim,
      imageKey: row.imageKey,
      requestedQuantity: requested,
      quantity,
      stockQuantity: row.stockQuantity,
      lineTotalSantim: lineTotalSantim(row.priceSantim, quantity),
      issue,
      replace: replace === true,
    });
  }
  const subtotalSantim = sumSantim(lines.map((line) => line.lineTotalSantim));
  const canCheckout = lines.some((line) => line.quantity > 0);
  const delivery =
    canCheckout && zone
      ? deliveryTotals(subtotalSantim, zone)
      : { feeSantim: 0, totalSantim: subtotalSantim, shortfallSantim: 0, freeDeliveryShortfallSantim: null };
  return {
    lines,
    itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
    subtotalSantim,
    deliveryFeeSantim: delivery.feeSantim,
    totalSantim: delivery.totalSantim,
    canCheckout,
    zone,
    shortfallSantim: delivery.shortfallSantim,
    freeDeliveryShortfallSantim: delivery.freeDeliveryShortfallSantim,
  };
}

/** A product the shopper just removed from the cart, for "Undo". */
export type RemovedProduct = { productId: number; name: string };

const getCartInputSchema = z.object({ removedProductId: productIdSchema.optional() });

/** A line saved for later, with today's price; `issue` when it can't go back to the cart now. */
export type SavedLine = {
  productId: number;
  slug: string;
  name: string;
  sizeValue: number;
  sizeUnit: SizeUnit;
  unitPriceSantim: number;
  imageKey: string | null;
  quantity: number;
  issue: 'unavailable' | 'out_of_stock' | null;
};

export type CartView = PricedCart & {
  removed: RemovedProduct | null;
  saved: SavedLine[];
  /** The areas served, in display order, for the shopper to choose from. */
  zones: DeliveryZone[];
  /** The lowest fee of any area, for "from ETB …" before an area is chosen; null: no areas. */
  lowestFeeSantim: number | null;
};

/**
 * The cart priced from the database right now, for delivery to the area
 * `zoneId` (the shopper's choice so far, from its cookie; unknown or no longer
 * served: none). With `removedProductId` (the line the shopper removed last),
 * also that product's name, when it can be put back: not in the cart again,
 * still sold and in stock. Same query.
 */
export async function getCart(
  input: { removedProductId?: unknown },
  context: CartContext & { zoneId?: unknown; saved?: CartLine[] },
): Promise<CartView> {
  // A broken removed-line cookie only means no "Undo"; a broken area cookie, no area.
  const removedId = getCartInputSchema.safeParse(input).data?.removedProductId;
  const zoneId = productIdSchema.safeParse(context.zoneId).data;
  const { cart, locale, saved } = savedContextSchema.parse({ saved: [], ...context });
  const ids = cart.map((line) => line.productId);
  const askRemoved = removedId !== undefined && !ids.includes(removedId);
  const savedIds = saved.map((line) => line.productId);
  const db = getDb();
  const rows = await loadCartProducts(db, [...ids, ...savedIds, ...(askRemoved ? [removedId] : [])], locale);
  const zones = await loadDeliveryZones(db, locale);
  const zone = zones.find((candidate) => candidate.id === zoneId);
  const row = askRemoved ? rows.find((candidate) => candidate.id === removedId) : undefined;
  const canPutBack = row !== undefined && row.sellable && (row.stockQuantity === null || row.stockQuantity > 0);
  return {
    ...priceLines(cart, rows, zone ? publicZone(zone) : null),
    removed: canPutBack ? { productId: row.id, name: row.name } : null,
    saved: saved.flatMap((line) => {
      const product = rows.find((candidate) => candidate.id === line.productId);
      if (!product) return [];
      const issue = !product.sellable
        ? 'unavailable'
        : product.stockQuantity !== null && product.stockQuantity <= 0
          ? 'out_of_stock'
          : null;
      return [
        {
          productId: product.id,
          slug: product.slug,
          name: product.name,
          sizeValue: product.sizeValue,
          sizeUnit: product.sizeUnit,
          unitPriceSantim: product.priceSantim,
          imageKey: product.imageKey,
          quantity: line.quantity,
          issue,
        } satisfies SavedLine,
      ];
    }),
    zones: zones.map(publicZone),
    lowestFeeSantim: zones.length > 0 ? Math.min(...zones.map((candidate) => candidate.feeSantim)) : null,
  };
}

export type CartChangeResult =
  | {
      /** added / updated / removed: done as asked. limited: lowered to `limit`. */
      status: 'added' | 'updated' | 'removed' | 'limited';
      cart: CartLine[];
      /** Packs of this product in the cart now. */
      quantity: number;
      /** For `limited`: the most this cart can hold, and why. */
      limit?: { quantity: number; reason: 'stock' | 'max_per_product' };
      itemCount: number;
    }
  | { status: 'unavailable' | 'out_of_stock' | 'cart_full' | 'invalid'; cart: CartLine[]; itemCount: number };

function unchanged(status: 'unavailable' | 'out_of_stock' | 'cart_full' | 'invalid', cart: CartLine[]): CartChangeResult {
  return { status, cart, itemCount: cartItemCount(cart) };
}

/** Sets one product's quantity, checked against what can be bought. */
async function setQuantity(
  cart: CartLine[],
  locale: Locale,
  productId: number,
  wanted: number,
  status: 'added' | 'updated',
): Promise<CartChangeResult> {
  const [row] = await loadCartProducts(getDb(), [productId], locale);
  if (!row || !row.sellable) return unchanged('unavailable', cart);
  const stockLimit = row.stockQuantity ?? MAX_LINE_QUANTITY;
  if (stockLimit <= 0) return unchanged('out_of_stock', cart);
  if (quantityInCart(cart, productId) === 0 && cart.length >= MAX_CART_LINES) return unchanged('cart_full', cart);

  const limit = Math.min(stockLimit, MAX_LINE_QUANTITY);
  const quantity = Math.min(wanted, limit);
  const next = withQuantity(cart, productId, quantity);
  const result = { cart: next, quantity, itemCount: cartItemCount(next) };
  if (quantity < wanted) {
    const reason = stockLimit < MAX_LINE_QUANTITY ? 'stock' : 'max_per_product';
    return { status: 'limited', ...result, limit: { quantity: limit, reason } };
  }
  return { status, ...result };
}

/** Adds packs of a product (1 by default) to the cart. */
export async function addToCart(
  input: { productId: unknown; quantity?: unknown },
  context: CartContext,
): Promise<CartChangeResult> {
  const { cart, locale } = contextSchema.parse(context);
  const parsed = addInputSchema.safeParse(input);
  if (!parsed.success) return unchanged('invalid', cart);
  const { productId, quantity } = parsed.data;
  return setQuantity(cart, locale, productId, quantityInCart(cart, productId) + quantity, 'added');
}

/** Sets a product's quantity in the cart; 0 removes it. */
export async function setCartQuantity(
  input: { productId: unknown; quantity: unknown },
  context: CartContext,
): Promise<CartChangeResult> {
  const { cart, locale } = contextSchema.parse(context);
  const parsed = setInputSchema.safeParse(input);
  if (!parsed.success) return unchanged('invalid', cart);
  const { productId, quantity } = parsed.data;
  if (quantity === 0) return removeFromCart({ productId }, context);
  return setQuantity(cart, locale, productId, quantity, 'updated');
}

/** Removes a product from the cart (always allowed, even if no longer sold). */
export async function removeFromCart(input: { productId: unknown }, context: CartContext): Promise<CartChangeResult> {
  const { cart } = contextSchema.parse(context);
  const parsed = removeInputSchema.safeParse(input);
  if (!parsed.success) return unchanged('invalid', cart);
  const next = withQuantity(cart, parsed.data.productId, 0);
  return { status: 'removed', cart: next, quantity: 0, itemCount: cartItemCount(next) };
}

const restoreInputSchema = z.object({
  productId: productIdSchema,
  quantity: z.coerce.number().int().min(1).max(MAX_LINE_QUANTITY),
  index: z.coerce.number().int().min(0).max(MAX_CART_LINES - 1),
});

/**
 * "Undo" after Remove: puts the line back where it was (`index`) with its
 * quantity, checked against what can be bought now like any other change.
 */
export async function restoreCartLine(
  input: { productId: unknown; quantity: unknown; index: unknown },
  context: CartContext,
): Promise<CartChangeResult> {
  const { cart, locale } = contextSchema.parse(context);
  const parsed = restoreInputSchema.safeParse(input);
  if (!parsed.success) return unchanged('invalid', cart);
  const { productId, quantity, index } = parsed.data;
  const result = await setQuantity(cart, locale, productId, quantity, 'added');
  if (result.status !== 'added' && result.status !== 'limited') return result;
  return { ...result, cart: withLineAt(cart, productId, result.quantity, index) };
}

// --- Replace if it runs out, and "Save for later" --------------------------------

const substitutionInputSchema = z.object({ productId: productIdSchema, replace: z.enum(['0', '1']) });

/** "If it runs out": replace with something similar ('1') or refund ('0') for one cart line. */
export async function setSubstitution(
  input: { productId: unknown; replace: unknown },
  context: CartContext,
): Promise<{ status: 'updated' | 'invalid'; cart: CartLine[] }> {
  const { cart } = contextSchema.parse(context);
  const parsed = substitutionInputSchema.safeParse(input);
  if (!parsed.success || quantityInCart(cart, parsed.data.productId) === 0) return { status: 'invalid', cart };
  const { productId, replace } = parsed.data;
  return {
    status: 'updated',
    cart: cart.map((line) =>
      line.productId !== productId ? line : replace === '1' ? { ...line, replace: true } : { productId, quantity: line.quantity },
    ),
  };
}

export type SavedChangeResult = {
  /** saved_full: 20 lines are saved already. */
  status: 'saved' | 'moved' | 'removed' | 'saved_full' | 'invalid' | 'unavailable' | 'out_of_stock' | 'cart_full';
  cart: CartLine[];
  saved: CartLine[];
};

/**
 * Moves a line out of the cart into "Saved for later" (first in that list).
 * Nothing is reserved for it; it is priced again when it comes back.
 */
export async function saveForLater(input: { productId: unknown }, context: SavedContext): Promise<SavedChangeResult> {
  const { cart, saved } = savedContextSchema.parse(context);
  const parsed = removeInputSchema.safeParse(input);
  const line = parsed.success ? cart.find((candidate) => candidate.productId === parsed.data.productId) : undefined;
  if (!line) return { status: 'invalid', cart, saved };
  const others = saved.filter((candidate) => candidate.productId !== line.productId);
  if (others.length >= MAX_SAVED_LINES) return { status: 'saved_full', cart, saved };
  return {
    status: 'saved',
    cart: withQuantity(cart, line.productId, 0),
    saved: [{ productId: line.productId, quantity: line.quantity }, ...others],
  };
}

/**
 * Puts a saved line back in the cart, checked like any other add (still sold,
 * in stock, at most what is left). Added to any packs already in the cart.
 */
export async function moveToCart(input: { productId: unknown }, context: SavedContext): Promise<SavedChangeResult> {
  const { cart, saved, locale } = savedContextSchema.parse(context);
  const parsed = removeInputSchema.safeParse(input);
  const line = parsed.success ? saved.find((candidate) => candidate.productId === parsed.data.productId) : undefined;
  if (!line) return { status: 'invalid', cart, saved };
  const wanted = Math.min(quantityInCart(cart, line.productId) + line.quantity, MAX_LINE_QUANTITY);
  const result = await setQuantity(cart, locale, line.productId, wanted, 'added');
  if (result.status === 'unavailable' || result.status === 'out_of_stock' || result.status === 'cart_full') {
    return { status: result.status, cart, saved };
  }
  return { status: 'moved', cart: result.cart, saved: withQuantity(saved, line.productId, 0) };
}

/** Removes a line from "Saved for later". */
export async function removeSaved(input: { productId: unknown }, context: SavedContext): Promise<SavedChangeResult> {
  const { cart, saved } = savedContextSchema.parse(context);
  const parsed = removeInputSchema.safeParse(input);
  if (!parsed.success) return { status: 'invalid', cart, saved };
  return { status: 'removed', cart, saved: withQuantity(saved, parsed.data.productId, 0) };
}
