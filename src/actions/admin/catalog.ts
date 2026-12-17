'use server';

import { updateTag } from 'next/cache';
import type { Locale } from 'next-intl';
import {
  type SaveResult,
  saveCategory,
  saveProduct,
  setCategoryState,
  setProductState,
  type StateResult,
} from '@/server/admin/catalog';
import {
  type ImportPreview,
  type ImportResult,
  importProducts,
  MAX_CSV_LENGTH,
  previewProductImport,
} from '@/server/admin/product-import';
import { removeExtraPhoto, removeProductPhoto } from '@/server/admin/product-photos';
import { adjustStock, type BulkRowInput, bulkUpdateProducts } from '@/server/admin/stock';
import { CATALOG_TAG } from '@/server/catalog-cache';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The product, category, stock, price table and CSV forms: thin wrappers
// around src/server/admin/{catalog,stock,product-import,product-photos}.ts,
// which check the role, lock rows and audit each change. After a change the
// shop's cached catalog is refreshed at once (updateTag). Answers are the page
// again with codes in its address (post/redirect/get); the CSV import, which
// needs JavaScript, returns its preview instead.

/** Product form fields kept in the address after a refused save, so nothing typed is lost. */
const PRODUCT_TEXT_FIELDS = [
  'categoryId',
  'slug',
  'nameEn',
  'nameAm',
  'nameOm',
  'sizeAmount',
  'unit',
  'price',
  'oldPrice',
  'aliases',
  'sortOrder',
  'stock',
  'brand',
] as const;
const PRODUCT_LONG_FIELDS = ['descriptionEn', 'descriptionAm', 'descriptionOm'] as const;
const PRODUCT_CHECKBOXES = ['active', 'stockCounted', 'reviewedAm', 'reviewedOm', 'organic', 'local'] as const;
/** Longer addresses are refused by some proxies; descriptions are dropped first. */
const MAX_QUERY_LENGTH = 6000;

function typedValues(formData: FormData, fields: readonly string[], checkboxes: readonly string[], long: readonly string[]) {
  const values: Record<string, string> = {};
  for (const field of fields) values[`v_${field}`] = formText(formData, field).slice(0, 600);
  for (const box of checkboxes) values[`v_${box}`] = formText(formData, box) === 'on' ? 'on' : 'off';
  const withLong = { ...values };
  for (const field of long) withLong[`v_${field}`] = formText(formData, field).slice(0, 2000);
  return new URLSearchParams(withLong).toString().length <= MAX_QUERY_LENGTH ? withLong : values;
}

function productInput(formData: FormData) {
  return {
    id: formText(formData, 'id') || undefined,
    categoryId: formText(formData, 'categoryId'),
    slug: formText(formData, 'slug'),
    nameEn: formText(formData, 'nameEn'),
    nameAm: formText(formData, 'nameAm'),
    nameOm: formText(formData, 'nameOm'),
    descriptionEn: formText(formData, 'descriptionEn'),
    descriptionAm: formText(formData, 'descriptionAm'),
    descriptionOm: formText(formData, 'descriptionOm'),
    sizeAmount: formText(formData, 'sizeAmount'),
    unit: formText(formData, 'unit'),
    price: formText(formData, 'price'),
    oldPrice: formText(formData, 'oldPrice'),
    aliases: formText(formData, 'aliases'),
    sortOrder: formText(formData, 'sortOrder'),
    brand: formText(formData, 'brand'),
    isOrganic: formText(formData, 'organic') === 'on',
    isLocal: formText(formData, 'local') === 'on',
    isActive: formText(formData, 'active') === 'on',
    stockCounted: formText(formData, 'stockCounted') === 'on',
    stock: formText(formData, 'stock'),
    reviewedAm: formText(formData, 'reviewedAm') === 'on',
    reviewedOm: formText(formData, 'reviewedOm') === 'on',
  };
}

export async function saveProductAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'saveProductAction', (context) =>
    saveProduct(productInput(formData), context),
  );
  if (result.status === 'saved') {
    updateTag(CATALOG_TAG);
    adminRedirect(locale, `/admin/products/${result.id}`, { done: id ? 'saved' : 'created' });
  }
  const page = /^\d{1,10}$/.test(id) ? `/admin/products/${id}` : '/admin/products/new';
  if (result.status === 'not_found') adminRedirect(locale, '/admin/products', { problem: 'not_found' });
  adminRedirect(locale, page, {
    form: 'product',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData, PRODUCT_TEXT_FIELDS, PRODUCT_CHECKBOXES, PRODUCT_LONG_FIELDS),
  });
}

function stateAnswer(locale: Locale, pathname: string, result: StateResult | { status: 'failed' }): never {
  if (result.status === 'done') {
    updateTag(CATALOG_TAG);
    return adminRedirect(locale, pathname, { done: result.action });
  }
  return adminRedirect(locale, pathname, { form: 'state', problem: result.status });
}

export async function productStateAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'productStateAction', (context) =>
    setProductState({ id, action: formText(formData, 'action') }, context),
  );
  if (result.status === 'not_found') adminRedirect(locale, '/admin/products', { problem: 'not_found' });
  stateAnswer(locale, `/admin/products/${id}`, result);
}

export async function adjustStockAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'productId');
  const result = await attemptAdminWork(locale, 'adjustStockAction', (context) =>
    adjustStock(
      {
        productId: id,
        mode: formText(formData, 'mode'),
        amount: formText(formData, 'amount'),
        reason: formText(formData, 'reason'),
        note: formText(formData, 'note'),
      },
      context,
    ),
  );
  if (result.status === 'not_found') adminRedirect(locale, '/admin/products', { problem: 'not_found' });
  if (result.status === 'done') {
    updateTag(CATALOG_TAG);
    adminRedirect(locale, `/admin/products/${id}`, { done: 'stock' });
  }
  adminRedirect(locale, `/admin/products/${id}`, {
    form: 'stock',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData, ['mode', 'amount', 'reason', 'note'], [], []),
  });
}

export async function removePhotoAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'productId');
  const result = await attemptAdminWork(locale, 'removePhotoAction', (context) =>
    removeProductPhoto({ productId: id }, context),
  );
  if (result.status === 'done') {
    updateTag(CATALOG_TAG);
    adminRedirect(locale, `/admin/products/${id}`, { done: 'photo_removed' });
  }
  adminRedirect(locale, `/admin/products/${id}`, { form: 'photo', problem: result.status === 'failed' ? 'failed' : 'not_found' });
}

export async function removeExtraPhotoAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'productId');
  const result = await attemptAdminWork(locale, 'removeExtraPhotoAction', (context) =>
    removeExtraPhoto({ productId: id, photoId: formText(formData, 'photoId') }, context),
  );
  if (result.status === 'done') {
    updateTag(CATALOG_TAG);
    adminRedirect(locale, `/admin/products/${id}`, { done: 'photo_removed' });
  }
  adminRedirect(locale, `/admin/products/${id}`, { form: 'photo', problem: result.status === 'failed' ? 'failed' : 'not_found' });
}

const CATEGORY_TEXT_FIELDS = ['slug', 'nameEn', 'nameAm', 'nameOm', 'sortOrder'] as const;
const CATEGORY_CHECKBOXES = ['active', 'reviewedAm', 'reviewedOm'] as const;

export async function saveCategoryAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result: SaveResult | { status: 'failed' } = await attemptAdminWork(locale, 'saveCategoryAction', (context) =>
    saveCategory(
      {
        id: id || undefined,
        slug: formText(formData, 'slug'),
        nameEn: formText(formData, 'nameEn'),
        nameAm: formText(formData, 'nameAm'),
        nameOm: formText(formData, 'nameOm'),
        sortOrder: formText(formData, 'sortOrder'),
        isActive: formText(formData, 'active') === 'on',
        reviewedAm: formText(formData, 'reviewedAm') === 'on',
        reviewedOm: formText(formData, 'reviewedOm') === 'on',
      },
      context,
    ),
  );
  if (result.status === 'saved') {
    updateTag(CATALOG_TAG);
    adminRedirect(locale, '/admin/categories', { done: id ? 'saved' : 'created' });
  }
  adminRedirect(locale, '/admin/categories', {
    form: id ? `edit-${id}` : 'new',
    ...(result.status === 'invalid' ? fieldErrorQuery(result.fieldErrors) : { problem: result.status }),
    ...typedValues(formData, CATEGORY_TEXT_FIELDS, CATEGORY_CHECKBOXES, []),
  });
}

export async function categoryStateAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const id = formText(formData, 'id');
  const result = await attemptAdminWork(locale, 'categoryStateAction', (context) =>
    setCategoryState({ id, action: formText(formData, 'action') }, context),
  );
  if (result.status === 'done') {
    updateTag(CATALOG_TAG);
    adminRedirect(locale, '/admin/categories', { done: result.action });
  }
  adminRedirect(locale, '/admin/categories', { form: `edit-${id}`, problem: result.status });
}

/**
 * The price and stock table. Inputs are named price_<id> and stock_<id>, with
 * the values the page showed in was_price_<id> and was_stock_<id>.
 */
export async function bulkSaveAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const rows = new Map<string, BulkRowInput>();
  for (const [name, value] of formData.entries()) {
    const match = /^(was_)?(price|stock)_(\d{1,10})$/.exec(name);
    if (!match || typeof value !== 'string') continue;
    const row = rows.get(match[3]) ?? { id: match[3] };
    const key = match[1] ? (match[2] === 'price' ? 'wasPrice' : 'wasStock') : (match[2] as 'price' | 'stock');
    row[key] = value;
    rows.set(match[3], row);
  }
  const back: Record<string, string> = {};
  const category = formText(formData, 'category');
  if (/^\d{1,10}$/.test(category)) back.category = category;
  const result = await attemptAdminWork(locale, 'bulkSaveAction', (context) =>
    bulkUpdateProducts({ rows: [...rows.values()] }, context),
  );
  if (result.status === 'saved') {
    if (result.changed > 0) updateTag(CATALOG_TAG);
    adminRedirect(locale, '/admin/products/bulk', { ...back, done: 'saved', changed: String(result.changed) });
  }
  if (result.status === 'failed') adminRedirect(locale, '/admin/products/bulk', { ...back, problem: 'failed' });
  // Nothing was saved: show every typed change again, with each row's problem.
  const query: Record<string, string> = { ...back, problem: 'rows' };
  for (const row of rows.values()) {
    if (row.price !== undefined && row.price !== row.wasPrice) query[`p_${row.id}`] = row.price.slice(0, 20);
    if (row.stock !== undefined && row.stock !== row.wasStock) query[`s_${row.id}`] = row.stock.slice(0, 20);
  }
  for (const error of result.errors) query[`e_${error.field}_${error.id}`] = error.problem;
  adminRedirect(locale, '/admin/products/bulk', query);
}

export type ImportState =
  | { step: 'start' }
  | { step: 'preview'; csv: string; preview: ImportPreview }
  | { step: 'saved'; created: number; updated: number }
  | { step: 'failed' };

/**
 * The CSV import page's form (needs JavaScript). `intent=preview` with a
 * file: what the file would do, changing nothing. `intent=import` with the
 * previewed text: saves every row, or nothing (then a fresh preview says why).
 */
export async function csvImportAction(_state: ImportState, formData: FormData): Promise<ImportState> {
  const locale = formLocale(formData);
  if (formText(formData, 'intent') === 'import') {
    const csv = formText(formData, 'csv');
    const result: ImportResult | { status: 'failed' } = await attemptAdminWork(locale, 'csvImportAction', (context) =>
      importProducts({ csv }, context),
    );
    if (result.status === 'failed') return { step: 'failed' };
    if (result.status === 'saved') {
      updateTag(CATALOG_TAG);
      return { step: 'saved', created: result.created, updated: result.updated };
    }
    return { step: 'preview', csv: result.status === 'ok' ? csv : '', preview: result };
  }
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { step: 'preview', csv: '', preview: { status: 'bad_file', problem: 'empty' } };
  if (file.size > MAX_CSV_LENGTH * 4) return { step: 'preview', csv: '', preview: { status: 'bad_file', problem: 'too_large' } };
  const csv = await file.text();
  const preview = await attemptAdminWork(locale, 'csvImportAction', (context) => previewProductImport({ csv }, context));
  if (preview.status === 'failed') return { step: 'failed' };
  return { step: 'preview', csv: preview.status === 'ok' ? csv : '', preview };
}
