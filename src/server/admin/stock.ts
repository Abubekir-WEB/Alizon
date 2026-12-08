import 'server-only';
import { asc, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { products, stockAdjustmentReasonEnum, stockAdjustments } from '@/db/schema';
import { parseEtbInput } from '@/lib/money';
import { parseStock, type StockChangeMode, stockChange } from '@/lib/product-fields';
import { type AuditEntry, type Tx, writeAudit } from '../audit';
import { type Admin, type AdminContext, adminActor, authorize } from './auth';
import { can } from './permissions';

// Stock and price changes by admins (Milestone 4). A stock change has a reason
// and is made under a lock on the product's row (checkout takes the same
// lock), so the before and after numbers in stock_adjustments are exact and
// stock never goes below 0. Every change writes an audit entry.

export const STOCK_REASONS = stockAdjustmentReasonEnum.enumValues;
export type StockReason = (typeof STOCK_REASONS)[number];

export type AdjustStockResult =
  | { status: 'done'; quantityAfter: number }
  | { status: 'not_found' }
  /** The product's stock is not counted (e.g. fresh produce). */
  | { status: 'not_counted' }
  | { status: 'invalid'; fieldErrors: Partial<Record<'amount' | 'reason' | 'note', string>> };

const adjustSchema = z.object({
  productId: z.coerce.number().int().positive().max(2_147_483_647),
  mode: z.enum(['add', 'remove', 'set']),
  amount: z.string(),
  reason: z.string(),
  note: z.string(),
});

async function recordStockChange(
  tx: Tx,
  admin: Admin,
  product: { id: number; stockQuantity: number },
  change: number,
  reason: StockReason,
  note: string | null,
): Promise<void> {
  const quantityAfter = product.stockQuantity + change;
  await tx.update(products).set({ stockQuantity: quantityAfter }).where(inArray(products.id, [product.id]));
  await tx.insert(stockAdjustments).values({
    productId: product.id,
    change,
    quantityBefore: product.stockQuantity,
    quantityAfter,
    reason,
    note,
    adminId: admin.id,
  });
  await writeAudit(tx, [
    {
      ...adminActor(admin),
      action: 'stock.adjusted',
      entityType: 'product',
      entityId: String(product.id),
      before: { stockQuantity: product.stockQuantity },
      after: { stockQuantity: quantityAfter, change, reason },
    },
  ]);
}

/** Adds packs, takes packs away, or sets the counted total, with a reason and an optional note. */
export async function adjustStock(input: unknown, context: AdminContext): Promise<AdjustStockResult> {
  const admin = await authorize(context, 'stock.adjust');
  const parsed = adjustSchema.safeParse(input);
  if (!parsed.success) return { status: 'not_found' };
  const { productId, mode, reason } = parsed.data;
  const fieldErrors: Partial<Record<'amount' | 'reason' | 'note', string>> = {};
  const amount = parseStock(parsed.data.amount);
  if (!parsed.data.amount.trim()) fieldErrors.amount = 'required';
  else if (amount === null) fieldErrors.amount = 'stock_invalid';
  if (!(STOCK_REASONS as readonly string[]).includes(reason)) fieldErrors.reason = 'required';
  const note = parsed.data.note.trim();
  if (note.length > 500) fieldErrors.note = 'too_long';
  if (reason === 'other' && !note) fieldErrors.note = 'required';
  if (Object.keys(fieldErrors).length > 0 || amount === null) return { status: 'invalid', fieldErrors };

  return getDb().transaction(async (tx): Promise<AdjustStockResult> => {
    const [product] = await tx
      .select({ id: products.id, stockQuantity: products.stockQuantity, deletedAt: products.deletedAt })
      .from(products)
      .where(inArray(products.id, [productId]))
      .for('update');
    if (!product || product.deletedAt) return { status: 'not_found' };
    if (product.stockQuantity === null) return { status: 'not_counted' };
    const result = stockChange(product.stockQuantity, mode as StockChangeMode, amount);
    if ('problem' in result) return { status: 'invalid', fieldErrors: { amount: result.problem } };
    await recordStockChange(
      tx,
      admin,
      { id: product.id, stockQuantity: product.stockQuantity },
      result.change,
      reason as StockReason,
      note || null,
    );
    return { status: 'done', quantityAfter: result.after };
  });
}

export type BulkRowInput = {
  id: string;
  /** The new price in ETB as typed, and the price the page showed (to notice changes made meanwhile). */
  price?: string;
  wasPrice?: string;
  /** The counted stock as typed, and the stock the page showed. */
  stock?: string;
  wasStock?: string;
};

export type BulkProblem =
  | 'amount_invalid'
  | 'old_price_not_above'
  | 'stock_invalid'
  | 'not_counted'
  /** Someone (or an order) changed it after the page was opened: nothing was saved. */
  | 'changed_meanwhile'
  | 'not_found';

export type BulkResult =
  | { status: 'saved'; changed: number }
  | { status: 'invalid'; errors: { id: number; field: 'price' | 'stock'; problem: BulkProblem }[] };

const MAX_BULK_ROWS = 200;

/**
 * Saves the price and stock table: every changed price and stock count in one
 * transaction, or nothing when any row is wrong. A row whose price or stock
 * changed since the page was opened is refused (an order may have taken
 * stock meanwhile). Staff may change stock; prices need catalog.manage.
 */
export async function bulkUpdateProducts(input: { rows: BulkRowInput[] }, context: AdminContext): Promise<BulkResult> {
  const admin = await authorize(context, 'stock.adjust');
  const rows = (Array.isArray(input?.rows) ? input.rows : []).slice(0, MAX_BULK_ROWS);
  const errors: { id: number; field: 'price' | 'stock'; problem: BulkProblem }[] = [];
  type Wanted = { id: number; price?: { now: number; was: number }; stock?: { now: number; was: number } };
  const wanted: Wanted[] = [];

  for (const row of rows) {
    const id = Number(row.id);
    if (!Number.isSafeInteger(id) || id <= 0) continue;
    const change: Wanted = { id };
    const priceText = row.price?.trim() ?? '';
    const wasPrice = row.wasPrice ? parseEtbInput(row.wasPrice) : null;
    if (priceText && wasPrice !== null) {
      const now = parseEtbInput(priceText);
      if (now === null || now <= 0) errors.push({ id, field: 'price', problem: 'amount_invalid' });
      else if (now !== wasPrice) change.price = { now, was: wasPrice };
    }
    const stockText = row.stock?.trim() ?? '';
    const wasStock = row.wasStock ? parseStock(row.wasStock) : null;
    if (stockText && wasStock !== null) {
      const now = parseStock(stockText);
      if (now === null) errors.push({ id, field: 'stock', problem: 'stock_invalid' });
      else if (now !== wasStock) change.stock = { now, was: wasStock };
    }
    if (change.price || change.stock) wanted.push(change);
  }
  if (wanted.some((row) => row.price)) await authorize(context, 'catalog.manage');
  if (errors.length > 0) return { status: 'invalid', errors };
  if (wanted.length === 0) return { status: 'saved', changed: 0 };

  return getDb().transaction(async (tx): Promise<BulkResult> => {
    // Locked in id order, like checkout, so two of these never wait on each other in a circle.
    const current = await tx
      .select({
        id: products.id,
        priceSantim: products.priceSantim,
        oldPriceSantim: products.oldPriceSantim,
        stockQuantity: products.stockQuantity,
        deletedAt: products.deletedAt,
      })
      .from(products)
      .where(inArray(products.id, wanted.map((row) => row.id)))
      .orderBy(asc(products.id))
      .for('update');
    const byId = new Map(current.map((row) => [row.id, row]));
    const found: BulkResult & { status: 'invalid' } = { status: 'invalid', errors: [] };
    for (const row of wanted) {
      const product = byId.get(row.id);
      if (!product || product.deletedAt) {
        found.errors.push({ id: row.id, field: row.price ? 'price' : 'stock', problem: 'not_found' });
        continue;
      }
      if (row.price) {
        if (product.priceSantim !== row.price.was) found.errors.push({ id: row.id, field: 'price', problem: 'changed_meanwhile' });
        else if (product.oldPriceSantim !== null && product.oldPriceSantim <= row.price.now) {
          found.errors.push({ id: row.id, field: 'price', problem: 'old_price_not_above' });
        }
      }
      if (row.stock) {
        if (product.stockQuantity === null) found.errors.push({ id: row.id, field: 'stock', problem: 'not_counted' });
        else if (product.stockQuantity !== row.stock.was) {
          found.errors.push({ id: row.id, field: 'stock', problem: 'changed_meanwhile' });
        }
      }
    }
    if (found.errors.length > 0) return found;

    const audit: AuditEntry[] = [];
    for (const row of wanted) {
      const product = byId.get(row.id)!;
      if (row.price) {
        await tx.update(products).set({ priceSantim: row.price.now }).where(inArray(products.id, [row.id]));
        audit.push({
          ...adminActor(admin),
          action: 'product.price_changed',
          entityType: 'product',
          entityId: String(row.id),
          before: { priceSantim: row.price.was },
          after: { priceSantim: row.price.now },
        });
      }
      if (row.stock && product.stockQuantity !== null) {
        await recordStockChange(
          tx,
          admin,
          { id: row.id, stockQuantity: product.stockQuantity },
          row.stock.now - product.stockQuantity,
          'count_correction',
          null,
        );
      }
    }
    await writeAudit(tx, audit);
    return { status: 'saved', changed: wanted.length };
  });
}

/** Whether this admin may change prices in the bulk table (staff: stock only). */
export function mayChangePrices(admin: Admin): boolean {
  return can(admin.role, 'catalog.manage');
}
