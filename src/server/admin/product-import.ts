import 'server-only';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { categories, products, productTranslations } from '@/db/schema';
import { parseCsv, toCsv } from '@/lib/csv';
import { etbInputText } from '@/lib/money';
import { checkProductText, type ProductFieldName, parseStock, sizeForInput } from '@/lib/product-fields';
import { buildSearchText } from '@/lib/search-normalize';
import { type AuditEntry, writeAudit } from '../audit';
import { type AdminContext, adminActor, authorize } from './auth';

// Products from a CSV file (Milestone 4): the owner downloads the catalog,
// edits it in a spreadsheet and uploads it. The preview checks every row with
// the product form's rules and says what each row would do; saving checks
// again and saves all rows in one transaction, or none if any row is wrong.
// Rows are matched to products by slug. A row describes the whole product: an
// empty optional cell means "none" (no old price, no Amharic name...). Stock is
// only read for new products: on existing ones it changes with a reason
// (Stock form or the price and stock table), never by re-importing an old file.

export const CSV_COLUMNS = [
  'slug',
  'category',
  'name_en',
  'name_am',
  'name_om',
  'description_en',
  'description_am',
  'description_om',
  'size',
  'unit',
  'price',
  'old_price',
  'stock',
  'aliases',
  'active',
] as const;
type Column = (typeof CSV_COLUMNS)[number];
const REQUIRED_COLUMNS: readonly Column[] = ['category', 'name_en', 'size', 'unit', 'price'];

/** Characters of CSV text at most (Server Actions accept 1 MB). */
export const MAX_CSV_LENGTH = 900_000;
const MAX_ROWS = 1000;

const FIELD_COLUMN: Record<ProductFieldName, Column> = {
  slug: 'slug',
  nameEn: 'name_en',
  nameAm: 'name_am',
  nameOm: 'name_om',
  descriptionEn: 'description_en',
  descriptionAm: 'description_am',
  descriptionOm: 'description_om',
  size: 'size',
  unit: 'unit',
  price: 'price',
  oldPrice: 'old_price',
  aliases: 'aliases',
};

export type ImportProblem =
  | 'required'
  | 'too_long'
  | 'slug_invalid'
  | 'size_invalid'
  | 'unit_invalid'
  | 'amount_invalid'
  | 'old_price_not_above'
  | 'stock_invalid'
  | 'category_missing'
  | 'active_invalid'
  | 'slug_twice'
  | 'slug_deleted';

export type PreviewRow = {
  /** Line in the file (the header is line 1). */
  line: number;
  slug: string;
  name: string;
  kind: 'new' | 'update' | 'same' | 'error';
  problems: { column: Column; problem: ImportProblem }[];
  /** Columns whose value changes (updates only). */
  changes: Column[];
};

export type ImportPreview =
  | { status: 'ok'; rows: PreviewRow[]; counts: Record<PreviewRow['kind'], number> }
  | {
      status: 'bad_file';
      problem: 'empty' | 'too_large' | 'unclosed_quote' | 'too_many_rows' | 'missing_columns';
      columns?: string[];
    };

export type ImportResult = ImportPreview | { status: 'saved'; created: number; updated: number };

type ParsedRow = {
  line: number;
  preview: PreviewRow;
  values?: ReturnType<typeof checkProductText> & { ok: true };
  categoryId?: number;
  isActive?: boolean;
  stock?: number | null;
  existingId?: number;
};

function parseActive(text: string): boolean | null {
  const value = text.trim().toLowerCase();
  if (['', 'yes', 'y', 'true', '1', 'active'].includes(value)) return true;
  if (['no', 'n', 'false', '0', 'hidden'].includes(value)) return false;
  return null;
}

type Existing = {
  id: number;
  slug: string;
  categoryId: number;
  sizeValue: number;
  sizeUnit: string;
  priceSantim: number;
  oldPriceSantim: number | null;
  searchAliases: string;
  isActive: boolean;
  deletedAt: Date | null;
  stockQuantity: number | null;
  translations: Map<string, { name: string; description: string | null; needsReview: boolean }>;
};

async function loadExisting(slugs: string[]): Promise<Map<string, Existing>> {
  if (slugs.length === 0) return new Map();
  const db = getDb();
  const rows = await db.select().from(products).where(inArray(products.slug, slugs));
  const translations = rows.length
    ? await db
        .select()
        .from(productTranslations)
        .where(
          inArray(
            productTranslations.productId,
            rows.map((row) => row.id),
          ),
        )
    : [];
  return new Map(
    rows.map((row) => [
      row.slug,
      {
        ...row,
        translations: new Map(
          translations
            .filter((t) => t.productId === row.id)
            .map((t) => [t.locale, { name: t.name, description: t.description, needsReview: t.needsReview }]),
        ),
      },
    ]),
  );
}

/** Reads and checks the whole file; the database is only read. */
async function checkFile(csv: string): Promise<{ preview: ImportPreview; rows: ParsedRow[]; existing: Map<string, Existing> }> {
  const none = { rows: [], existing: new Map<string, Existing>() };
  if (csv.length > MAX_CSV_LENGTH) return { preview: { status: 'bad_file', problem: 'too_large' }, ...none };
  const parsed = parseCsv(csv, MAX_ROWS + 1);
  if (!parsed.ok) return { preview: { status: 'bad_file', problem: parsed.problem }, ...none };
  const [header, ...lines] = parsed.rows;
  if (!header || lines.length === 0) return { preview: { status: 'bad_file', problem: 'empty' }, ...none };
  const names = header.map((name) => name.trim().toLowerCase());
  const missing = REQUIRED_COLUMNS.filter((column) => !names.includes(column));
  if (missing.length > 0) {
    return { preview: { status: 'bad_file', problem: 'missing_columns', columns: missing }, ...none };
  }
  const cell = (row: string[], column: Column) => {
    const index = names.indexOf(column);
    return index === -1 ? '' : (row[index] ?? '');
  };

  const db = getDb();
  const categoryRows = await db
    .select({ id: categories.id, slug: categories.slug })
    .from(categories)
    .where(isNull(categories.deletedAt));
  const categoryBySlug = new Map(categoryRows.map((row) => [row.slug, row.id]));

  const checked = lines.map((row, index) => {
    const text = {
      slug: cell(row, 'slug'),
      nameEn: cell(row, 'name_en'),
      nameAm: cell(row, 'name_am'),
      nameOm: cell(row, 'name_om'),
      descriptionEn: cell(row, 'description_en'),
      descriptionAm: cell(row, 'description_am'),
      descriptionOm: cell(row, 'description_om'),
      sizeAmount: cell(row, 'size'),
      unit: cell(row, 'unit'),
      price: cell(row, 'price'),
      oldPrice: cell(row, 'old_price'),
      aliases: cell(row, 'aliases'),
    };
    return { line: index + 2, row, result: checkProductText(text), nameEn: text.nameEn.trim() };
  });
  const slugs = checked.flatMap((c) => (c.result.ok ? [c.result.values.slug] : []));
  const existing = await loadExisting([...new Set(slugs)]);
  const seen = new Map<string, number>();
  for (const slug of slugs) seen.set(slug, (seen.get(slug) ?? 0) + 1);

  const rows: ParsedRow[] = checked.map(({ line, row, result, nameEn }) => {
    const problems: PreviewRow['problems'] = [];
    if (!result.ok) {
      for (const [field, problem] of Object.entries(result.fieldErrors)) {
        problems.push({ column: FIELD_COLUMN[field as ProductFieldName], problem });
      }
    }
    const categorySlug = cell(row, 'category').trim().toLowerCase();
    const categoryId = categoryBySlug.get(categorySlug);
    if (!categorySlug) problems.push({ column: 'category', problem: 'required' });
    else if (categoryId === undefined) problems.push({ column: 'category', problem: 'category_missing' });
    const isActive = parseActive(cell(row, 'active'));
    if (isActive === null) problems.push({ column: 'active', problem: 'active_invalid' });
    const slug = result.ok ? result.values.slug : cell(row, 'slug').trim();
    const before = result.ok ? existing.get(slug) : undefined;
    if (result.ok && (seen.get(slug) ?? 0) > 1) problems.push({ column: 'slug', problem: 'slug_twice' });
    if (before?.deletedAt) problems.push({ column: 'slug', problem: 'slug_deleted' });
    const stockText = cell(row, 'stock').trim();
    const stock = stockText ? parseStock(stockText) : null;
    if (!before && stockText && stock === null) problems.push({ column: 'stock', problem: 'stock_invalid' });

    const preview: PreviewRow = { line, slug, name: nameEn, kind: 'error', problems, changes: [] };
    if (problems.length > 0 || !result.ok || categoryId === undefined || isActive === null) {
      return { line, preview };
    }
    const values = result.values;
    if (before) {
      const changes: Column[] = [];
      const t = (locale: string) => before.translations.get(locale);
      if (before.categoryId !== categoryId) changes.push('category');
      if (t('en')?.name !== values.names.en) changes.push('name_en');
      if ((t('am')?.name ?? null) !== values.names.am) changes.push('name_am');
      if ((t('om')?.name ?? null) !== values.names.om) changes.push('name_om');
      if ((t('en')?.description ?? null) !== values.descriptions.en) changes.push('description_en');
      if ((t('am')?.description ?? null) !== (values.names.am ? values.descriptions.am : null)) changes.push('description_am');
      if ((t('om')?.description ?? null) !== (values.names.om ? values.descriptions.om : null)) changes.push('description_om');
      if (before.sizeValue !== values.sizeValue || before.sizeUnit !== values.sizeUnit) changes.push('size');
      if (before.priceSantim !== values.priceSantim) changes.push('price');
      if (before.oldPriceSantim !== values.oldPriceSantim) changes.push('old_price');
      if (before.searchAliases !== values.aliases) changes.push('aliases');
      if (before.isActive !== isActive) changes.push('active');
      preview.kind = changes.length > 0 ? 'update' : 'same';
      preview.changes = changes;
    } else preview.kind = 'new';
    return { line, preview, values: result, categoryId, isActive, stock, existingId: before?.id };
  });

  const counts = { new: 0, update: 0, same: 0, error: 0 };
  for (const row of rows) counts[row.preview.kind]++;
  return { preview: { status: 'ok', rows: rows.map((row) => row.preview), counts }, rows, existing };
}

const csvInput = z.object({ csv: z.string() });

/** What importing this file would do, row by row. Changes nothing. */
export async function previewProductImport(input: unknown, context: AdminContext): Promise<ImportPreview> {
  await authorize(context, 'catalog.manage');
  const parsed = csvInput.safeParse(input);
  if (!parsed.success) return { status: 'bad_file', problem: 'empty' };
  return (await checkFile(parsed.data.csv)).preview;
}

/** Saves every row of the file in one transaction; when any row is wrong, saves nothing and returns the preview. */
export async function importProducts(input: unknown, context: AdminContext): Promise<ImportResult> {
  const admin = await authorize(context, 'catalog.manage');
  const parsed = csvInput.safeParse(input);
  if (!parsed.success) return { status: 'bad_file', problem: 'empty' };
  const { preview, rows, existing } = await checkFile(parsed.data.csv);
  if (preview.status !== 'ok' || preview.counts.error > 0) return preview;

  return getDb().transaction(async (tx) => {
    let created = 0;
    let updated = 0;
    const audit: AuditEntry[] = [];
    for (const row of rows) {
      if (!row.values || row.categoryId === undefined || row.isActive === undefined) continue;
      if (row.preview.kind === 'same') continue;
      const { values } = row.values;
      const auditRow = {
        slug: values.slug,
        categoryId: row.categoryId,
        sizeValue: values.sizeValue,
        sizeUnit: values.sizeUnit,
        priceSantim: values.priceSantim,
        oldPriceSantim: values.oldPriceSantim,
        searchAliases: values.aliases,
        isActive: row.isActive,
      };
      const productRow = {
        ...auditRow,
        searchText: buildSearchText([values.names.en, values.names.am, values.names.om, values.aliases]),
      };
      // The category must still exist (share-locked until this transaction ends).
      const [category] = await tx
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.id, row.categoryId), isNull(categories.deletedAt)))
        .for('share');
      if (!category) throw new Error(`Category ${row.categoryId} was deleted during the import`);

      let productId: number;
      const before = existing.get(values.slug);
      if (row.existingId === undefined || !before) {
        const [inserted] = await tx
          .insert(products)
          .values({ ...productRow, stockQuantity: row.stock ?? null })
          .returning({ id: products.id });
        productId = inserted.id;
        created++;
        audit.push({
          ...adminActor(admin),
          action: 'product.created',
          entityType: 'product',
          entityId: String(productId),
          before: null,
          after: { ...auditRow, stockQuantity: row.stock ?? null, names: values.names, source: 'csv' },
        });
      } else {
        productId = row.existingId;
        // The row was read before the transaction: lock it and keep its current stock.
        await tx.select({ id: products.id }).from(products).where(eq(products.id, productId)).for('update');
        await tx.update(products).set(productRow).where(eq(products.id, productId));
        updated++;
        audit.push({
          ...adminActor(admin),
          action: 'product.updated',
          entityType: 'product',
          entityId: String(productId),
          before: {
            categoryId: before.categoryId,
            sizeValue: before.sizeValue,
            sizeUnit: before.sizeUnit,
            priceSantim: before.priceSantim,
            oldPriceSantim: before.oldPriceSantim,
            isActive: before.isActive,
            names: Object.fromEntries([...before.translations].map(([locale, t]) => [locale, t.name])),
          },
          after: { ...auditRow, names: values.names, source: 'csv', changes: row.preview.changes },
        });
      }
      for (const locale of ['en', 'am', 'om'] as const) {
        const name = values.names[locale];
        if (!name) {
          await tx
            .delete(productTranslations)
            .where(and(eq(productTranslations.productId, productId), eq(productTranslations.locale, locale)));
          continue;
        }
        const description = values.descriptions[locale];
        const old = before?.translations.get(locale);
        // Text from a file was not checked by a native speaker, unless it is unchanged and was checked before.
        const needsReview =
          locale === 'en' ? false : !(old && old.name === name && old.description === description && !old.needsReview);
        await tx
          .insert(productTranslations)
          .values({ productId, locale, name, description, needsReview })
          .onConflictDoUpdate({
            target: [productTranslations.productId, productTranslations.locale],
            set: { name, description, needsReview, updatedAt: new Date() },
          });
      }
    }
    await writeAudit(tx, audit);
    return { status: 'saved', created, updated } as const;
  });
}

/** The catalog as CSV (every product that is not deleted), to edit and import again. */
export async function exportProductsCsv(_input: Record<string, never>, context: AdminContext): Promise<string> {
  await authorize(context, 'catalog.manage');
  const db = getDb();
  const rows = await db
    .select({
      id: products.id,
      slug: products.slug,
      categorySlug: categories.slug,
      sizeValue: products.sizeValue,
      sizeUnit: products.sizeUnit,
      priceSantim: products.priceSantim,
      oldPriceSantim: products.oldPriceSantim,
      stockQuantity: products.stockQuantity,
      searchAliases: products.searchAliases,
      isActive: products.isActive,
    })
    .from(products)
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(isNull(products.deletedAt))
    .orderBy(asc(categories.sortOrder), asc(products.sortOrder), asc(products.id));
  const translations = await db.select().from(productTranslations);
  const text = new Map(translations.map((t) => [`${t.productId}:${t.locale}`, t]));
  const lines = rows.map((row) => {
    const size = sizeForInput(row.sizeValue, row.sizeUnit);
    const t = (locale: string) => text.get(`${row.id}:${locale}`);
    const values: Record<Column, string> = {
      slug: row.slug,
      category: row.categorySlug,
      name_en: t('en')?.name ?? '',
      name_am: t('am')?.name ?? '',
      name_om: t('om')?.name ?? '',
      description_en: t('en')?.description ?? '',
      description_am: t('am')?.description ?? '',
      description_om: t('om')?.description ?? '',
      size: size.amount,
      unit: size.unit,
      price: etbInputText(row.priceSantim),
      old_price: row.oldPriceSantim === null ? '' : etbInputText(row.oldPriceSantim),
      stock: row.stockQuantity === null ? '' : String(row.stockQuantity),
      aliases: row.searchAliases,
      active: row.isActive ? 'yes' : 'no',
    };
    return CSV_COLUMNS.map((column) => values[column]);
  });
  return toCsv([[...CSV_COLUMNS], ...lines]);
}
