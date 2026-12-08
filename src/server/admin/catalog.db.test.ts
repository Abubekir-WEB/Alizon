import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { adminSessions, adminUsers, auditLog, categories, products, productTranslations, stockAdjustments } from '@/db/schema';
import { FIXTURE_PREFIX, createOrderFixtures, type Fixtures, removeOrderFixtures } from '@/test/order-fixtures';
import { getProduct } from '../catalog';
import type { ImageStorage } from '../images/storage';
import { createSession } from './auth';
import { type ProductInput, saveCategory, saveProduct, setCategoryState, setProductState } from './catalog';
import { exportProductsCsv, importProducts, previewProductImport } from './product-import';
import { uploadProductPhoto } from './product-photos';
import { adjustStock, bulkUpdateProducts } from './stock';

// Products, categories, stock, the price table, CSV import and photos in the
// admin, against the Neon "test" branch only (see src/server/catalog.db.test.ts).
// Products and categories made here have the fixture prefix, so
// removeOrderFixtures() deletes them. Skipped without the test database.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

let ids: Fixtures;
let owner: { id: number; session: string };
let staff: { id: number; session: string };
const adminIds: number[] = [];

async function createAdmin(role: 'owner' | 'staff') {
  const [user] = await getDb()
    .insert(adminUsers)
    .values({
      email: `catalog-${role}-${randomUUID()}@example.com`,
      name: `Catalog ${role}`,
      passwordHash: await hashPassword('not used in these tests'),
      role,
    })
    .returning({ id: adminUsers.id });
  adminIds.push(user.id);
  return { id: user.id, session: await createSession(user.id, new Date()) };
}

const slug = (name: string) => `${FIXTURE_PREFIX}${name}-${randomUUID().slice(0, 8)}`;

function productInput(overrides: Partial<ProductInput> = {}): ProductInput {
  return {
    categoryId: String(ids.categoryId),
    slug: slug('teff'),
    nameEn: 'Test white teff',
    nameAm: 'የሙከራ ነጭ ጤፍ',
    nameOm: '',
    descriptionEn: 'Clean, from Gojjam.',
    descriptionAm: '',
    descriptionOm: '',
    sizeAmount: '1.5',
    unit: 'kg',
    price: '1,250.50',
    oldPrice: '',
    aliases: 'tef',
    sortOrder: '0',
    isActive: true,
    stockCounted: true,
    stock: '10',
    reviewedAm: false,
    reviewedOm: false,
    ...overrides,
  };
}

async function createProduct(overrides: Partial<ProductInput> = {}) {
  const result = await saveProduct(productInput(overrides), { session: owner.session });
  if (result.status !== 'saved') throw new Error(`Expected a product, got ${JSON.stringify(result)}`);
  return result.id;
}

async function productRow(id: number) {
  const [row] = await getDb().select().from(products).where(eq(products.id, id));
  return row;
}

async function auditFor(entityType: string, id: number) {
  return getDb()
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entityType, entityType), eq(auditLog.entityId, String(id))))
    .orderBy(asc(auditLog.id));
}

/** Image storage in memory, standing in for R2. */
function memoryStorage() {
  const files = new Map<string, Uint8Array>();
  const storage: ImageStorage = {
    async put(key, body) {
      files.set(key, body);
    },
  };
  return { files, storage };
}

describe.skipIf(!testDatabaseUrl)('catalog in the admin (test database)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
    owner = await createAdmin('owner');
    staff = await createAdmin('staff');
  }, 180_000);

  afterAll(async () => {
    const db = getDb();
    await removeOrderFixtures(db);
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, adminIds));
    await db.delete(auditLog).where(inArray(auditLog.actorId, adminIds.map(String)));
    await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
    await closeDb();
  }, 120_000);

  it('refuses every change without a session, and owner-only changes for staff', async () => {
    const before = await productRow(ids.counted);
    const anonymous = { session: undefined };
    const asStaff = { session: staff.session };
    for (const context of [anonymous, asStaff]) {
      const problem = context === anonymous ? 'unauthenticated' : 'forbidden';
      await expect(saveProduct(productInput(), context)).rejects.toMatchObject({ problem });
      await expect(setProductState({ id: ids.counted, action: 'hide' }, context)).rejects.toMatchObject({ problem });
      await expect(saveCategory({ slug: slug('c'), nameEn: 'X', nameAm: '', nameOm: '', sortOrder: '', isActive: true, reviewedAm: false, reviewedOm: false }, context)).rejects.toMatchObject({ problem });
      await expect(setCategoryState({ id: ids.categoryId, action: 'hide' }, context)).rejects.toMatchObject({ problem });
      await expect(previewProductImport({ csv: 'a' }, context)).rejects.toMatchObject({ problem });
      await expect(importProducts({ csv: 'a' }, context)).rejects.toMatchObject({ problem });
      await expect(exportProductsCsv({}, context)).rejects.toMatchObject({ problem });
      await expect(uploadProductPhoto({ productId: ids.counted, bytes: new Uint8Array(1) }, context)).rejects.toMatchObject({ problem });
      // A price change in the table needs the owner; stock alone does not (below).
      const priceRow = { id: String(ids.counted), price: '1', wasPrice: '120.00' };
      await expect(bulkUpdateProducts({ rows: [priceRow] }, context)).rejects.toMatchObject({ problem });
    }
    await expect(adjustStock({ productId: ids.counted, mode: 'add', amount: '1', reason: 'returned', note: '' }, anonymous)).rejects.toMatchObject({
      problem: 'unauthenticated',
    });
    expect(await productRow(ids.counted)).toEqual(before);
  });

  describe('products', () => {
    it('creates a product: integer santim, pack size in grams, translations, search text and an audit entry', async () => {
      const id = await createProduct({ reviewedAm: true, aliases: 'Shinkurt' });
      const product = await productRow(id);
      expect(product).toMatchObject({
        categoryId: ids.categoryId,
        sizeValue: 1500,
        sizeUnit: 'g',
        priceSantim: 125050,
        oldPriceSantim: null,
        stockQuantity: 10,
        isActive: true,
        deletedAt: null,
      });
      // Search text is normalized like a shopper's query: doubled letters collapse (teff -> tef).
      expect(product.searchText).toContain('white tef');
      expect(product.searchText).toContain('shinkurt');
      const translations = await getDb()
        .select()
        .from(productTranslations)
        .where(eq(productTranslations.productId, id))
        .orderBy(asc(productTranslations.locale));
      expect(translations.map((t) => [t.locale, t.name, t.needsReview])).toEqual([
        ['am', 'የሙከራ ነጭ ጤፍ', false],
        ['en', 'Test white teff', false],
      ]);
      const [entry] = await auditFor('product', id);
      expect(entry).toMatchObject({ action: 'product.created', actorType: 'admin', actorId: String(owner.id), before: null });
      expect(entry.after).toMatchObject({ priceSantim: 125050, stockQuantity: 10 });
    });

    it('refuses a slug that is taken (also by a deleted product) and a category that is deleted', async () => {
      const taken = slug('taken');
      const id = await createProduct({ slug: taken });
      expect(await saveProduct(productInput({ slug: taken }), { session: owner.session })).toEqual({
        status: 'invalid',
        fieldErrors: { slug: 'slug_taken' },
      });
      await setProductState({ id, action: 'delete' }, { session: owner.session });
      expect(await saveProduct(productInput({ slug: taken }), { session: owner.session })).toMatchObject({
        fieldErrors: { slug: 'slug_taken' },
      });
      expect(await saveProduct(productInput({ categoryId: '2147483647' }), { session: owner.session })).toEqual({
        status: 'invalid',
        fieldErrors: { category: 'category_missing' },
      });
    });

    it('changes a product and records before and after; stock is not changed by the form', async () => {
      const id = await createProduct();
      const result = await saveProduct(
        productInput({ id: String(id), price: '99', oldPrice: '120', nameAm: '', stock: '500', slug: (await productRow(id)).slug }),
        { session: owner.session },
      );
      expect(result).toEqual({ status: 'saved', id });
      expect(await productRow(id)).toMatchObject({ priceSantim: 9900, oldPriceSantim: 12000, stockQuantity: 10 });
      const locales = await getDb()
        .select({ locale: productTranslations.locale })
        .from(productTranslations)
        .where(eq(productTranslations.productId, id));
      expect(locales.map((row) => row.locale)).toEqual(['en']);
      const entries = await auditFor('product', id);
      expect(entries.at(-1)).toMatchObject({ action: 'product.updated' });
      expect(entries.at(-1)?.before).toMatchObject({ priceSantim: 125050, names: { en: 'Test white teff', am: 'የሙከራ ነጭ ጤፍ' } });
      expect(entries.at(-1)?.after).toMatchObject({ priceSantim: 9900, oldPriceSantim: 12000 });
    });

    it('hides, deletes and restores: the shop stops showing a deleted product; a deleted one is never shown', async () => {
      const id = await createProduct();
      const { slug: productSlug } = await productRow(id);
      expect(await getProduct({ slug: productSlug }, { locale: 'en' })).not.toBeNull();
      expect(await setProductState({ id, action: 'delete' }, { session: owner.session })).toEqual({ status: 'done', action: 'delete' });
      expect(await productRow(id)).toMatchObject({ isActive: false });
      expect((await productRow(id)).deletedAt).not.toBeNull();
      expect(await getProduct({ slug: productSlug }, { locale: 'en' })).toBeNull();
      expect(await setProductState({ id, action: 'show' }, { session: owner.session })).toEqual({ status: 'not_allowed' });
      expect(await setProductState({ id, action: 'restore' }, { session: owner.session })).toEqual({ status: 'done', action: 'restore' });
      expect(await productRow(id)).toMatchObject({ isActive: false, deletedAt: null });
      expect((await auditFor('product', id)).map((entry) => entry.action)).toEqual([
        'product.created',
        'product.deleted',
        'product.restored',
      ]);
    });
  });

  describe('stock', () => {
    it('lets staff change stock with a reason, records exact before and after, and never goes below 0', async () => {
      const id = await createProduct({ stock: '4' });
      const asStaff = { session: staff.session };
      expect(await adjustStock({ productId: id, mode: 'remove', amount: '5', reason: 'damaged', note: '' }, asStaff)).toEqual({
        status: 'invalid',
        fieldErrors: { amount: 'below_zero' },
      });
      expect(await adjustStock({ productId: id, mode: 'add', amount: '2', reason: 'other', note: '' }, asStaff)).toEqual({
        status: 'invalid',
        fieldErrors: { note: 'required' },
      });
      expect(await adjustStock({ productId: id, mode: 'set', amount: '9', reason: 'count_correction', note: 'Shelf count' }, asStaff)).toEqual({
        status: 'done',
        quantityAfter: 9,
      });
      expect((await productRow(id)).stockQuantity).toBe(9);
      const [row] = await getDb().select().from(stockAdjustments).where(eq(stockAdjustments.productId, id));
      expect(row).toMatchObject({ change: 5, quantityBefore: 4, quantityAfter: 9, reason: 'count_correction', note: 'Shelf count', adminId: staff.id });
      expect((await auditFor('product', id)).at(-1)).toMatchObject({
        action: 'stock.adjusted',
        actorId: String(staff.id),
        before: { stockQuantity: 4 },
        after: { stockQuantity: 9, change: 5, reason: 'count_correction' },
      });
    });

    it('applies two changes at once one after the other (row lock), and refuses uncounted products', async () => {
      const id = await createProduct({ stock: '0' });
      const add = () => adjustStock({ productId: id, mode: 'add', amount: '5', reason: 'delivery_received', note: '' }, { session: staff.session });
      const results = await Promise.all([add(), add()]);
      expect(results.map((r) => r.status)).toEqual(['done', 'done']);
      expect((await productRow(id)).stockQuantity).toBe(10);
      const rows = await getDb()
        .select({ before: stockAdjustments.quantityBefore, after: stockAdjustments.quantityAfter })
        .from(stockAdjustments)
        .where(eq(stockAdjustments.productId, id))
        .orderBy(asc(stockAdjustments.id));
      expect(rows).toEqual([
        { before: 0, after: 5 },
        { before: 5, after: 10 },
      ]);
      expect(await adjustStock({ productId: ids.uncounted, mode: 'add', amount: '1', reason: 'returned', note: '' }, { session: staff.session })).toEqual({
        status: 'not_counted',
      });
    });
  });

  describe('price and stock table', () => {
    it('saves nothing when one row changed meanwhile, then saves every row in one go', async () => {
      const a = await createProduct({ price: '100', stock: '3' });
      const b = await createProduct({ price: '200', stock: '7' });
      const rows = [
        { id: String(a), price: '110', wasPrice: '100.00', stock: '4', wasStock: '3' },
        // The page showed 6, but the stock is 7 now (an order, someone else).
        { id: String(b), price: '210', wasPrice: '200.00', stock: '8', wasStock: '6' },
      ];
      expect(await bulkUpdateProducts({ rows }, { session: owner.session })).toEqual({
        status: 'invalid',
        errors: [{ id: b, field: 'stock', problem: 'changed_meanwhile' }],
      });
      expect(await productRow(a)).toMatchObject({ priceSantim: 10000, stockQuantity: 3 });

      rows[1].wasStock = '7';
      expect(await bulkUpdateProducts({ rows }, { session: owner.session })).toEqual({ status: 'saved', changed: 2 });
      expect(await productRow(a)).toMatchObject({ priceSantim: 11000, stockQuantity: 4 });
      expect(await productRow(b)).toMatchObject({ priceSantim: 21000, stockQuantity: 8 });
      expect((await auditFor('product', b)).slice(-2).map((entry) => entry.action).sort()).toEqual(['product.price_changed', 'stock.adjusted']);
      const [adjustment] = await getDb()
        .select()
        .from(stockAdjustments)
        .where(eq(stockAdjustments.productId, b))
        .orderBy(desc(stockAdjustments.id));
      expect(adjustment).toMatchObject({ change: 1, reason: 'count_correction', adminId: owner.id });
    });

    it('lets staff save stock counts, and refuses bad numbers', async () => {
      const id = await createProduct({ stock: '2' });
      expect(await bulkUpdateProducts({ rows: [{ id: String(id), stock: '5', wasStock: '2' }] }, { session: staff.session })).toEqual({
        status: 'saved',
        changed: 1,
      });
      expect(await bulkUpdateProducts({ rows: [{ id: String(id), stock: '-1', wasStock: '5' }] }, { session: staff.session })).toEqual({
        status: 'invalid',
        errors: [{ id, field: 'stock', problem: 'stock_invalid' }],
      });
      expect((await productRow(id)).stockQuantity).toBe(5);
    });
  });

  describe('categories', () => {
    it('creates one, refuses to delete it while it has products, deletes it when empty', async () => {
      const categorySlug = slug('cat');
      const created = await saveCategory(
        { slug: categorySlug, nameEn: 'Test spices', nameAm: 'ቅመም', nameOm: '', sortOrder: '5', isActive: true, reviewedAm: false, reviewedOm: false },
        { session: owner.session },
      );
      expect(created.status).toBe('saved');
      const categoryId = created.status === 'saved' ? created.id : 0;
      const productId = await createProduct({ categoryId: String(categoryId) });
      expect(await setCategoryState({ id: categoryId, action: 'delete' }, { session: owner.session })).toEqual({ status: 'in_use' });
      await setProductState({ id: productId, action: 'delete' }, { session: owner.session });
      expect(await setCategoryState({ id: categoryId, action: 'delete' }, { session: owner.session })).toEqual({ status: 'done', action: 'delete' });
      const [category] = await getDb().select().from(categories).where(eq(categories.id, categoryId));
      expect(category.deletedAt).not.toBeNull();
      expect(await saveProduct(productInput({ categoryId: String(categoryId) }), { session: owner.session })).toEqual({
        status: 'invalid',
        fieldErrors: { category: 'category_missing' },
      });
      expect((await auditFor('category', categoryId)).map((entry) => entry.action)).toEqual(['category.created', 'category.deleted']);
    });
  });

  describe('CSV import', () => {
    const header = 'slug,category,name_en,name_am,size,unit,price,old_price,stock,active';
    let categorySlug: string;
    beforeAll(async () => {
      categorySlug = (await getDb().select({ slug: categories.slug }).from(categories).where(eq(categories.id, ids.categoryId)))[0].slug;
    });

    it('previews each row, and saves nothing while any row is wrong', async () => {
      const existing = await productRow(ids.counted);
      const newSlug = slug('csv-new');
      const csv = [
        header,
        `${newSlug},${categorySlug},Test CSV rice,,1,kg,85.50,,12,yes`,
        `${existing.slug},${categorySlug},Test lentils,የሙከራ ምስር,1,kg,125,,999,yes`,
        `${slug('bad')},no-such-category,Bad row,,1.5,g,abc,,,maybe`,
      ].join('\n');
      const preview = await previewProductImport({ csv }, { session: owner.session });
      expect(preview.status).toBe('ok');
      if (preview.status !== 'ok') return;
      expect(preview.counts).toEqual({ new: 1, update: 1, same: 0, error: 1 });
      expect(preview.rows[1].changes).toEqual(['price']);
      expect(preview.rows[2].problems.map((p) => [p.column, p.problem])).toEqual([
        ['size', 'size_invalid'],
        ['price', 'amount_invalid'],
        ['category', 'category_missing'],
        ['active', 'active_invalid'],
      ]);
      expect((await importProducts({ csv }, { session: owner.session })).status).toBe('ok');
      expect(await getDb().select().from(products).where(eq(products.slug, newSlug))).toEqual([]);
      expect((await productRow(ids.counted)).priceSantim).toBe(existing.priceSantim);
    });

    it('saves all rows at once; stock is read for new products only', async () => {
      const existing = await productRow(ids.lastOne);
      const newSlug = slug('csv-new');
      const csv = [
        header,
        `${newSlug},${categorySlug},Test CSV rice,"ሩዝ, ነጭ",1,kg,85.50,,12,yes`,
        `${existing.slug},${categorySlug},Test butter,የሙከራ ቅቤ,1,kg,310,350,999,no`,
      ].join('\r\n');
      expect(await importProducts({ csv }, { session: owner.session })).toEqual({ status: 'saved', created: 1, updated: 1 });
      const [created] = await getDb().select().from(products).where(eq(products.slug, newSlug));
      expect(created).toMatchObject({ priceSantim: 8550, sizeValue: 1000, sizeUnit: 'g', stockQuantity: 12, isActive: true });
      expect(await productRow(ids.lastOne)).toMatchObject({
        priceSantim: 31000,
        oldPriceSantim: 35000,
        isActive: false,
        stockQuantity: existing.stockQuantity,
      });
      const [am] = await getDb()
        .select()
        .from(productTranslations)
        .where(and(eq(productTranslations.productId, created.id), eq(productTranslations.locale, 'am')));
      expect(am).toMatchObject({ name: 'ሩዝ, ነጭ', needsReview: true });
      expect((await auditFor('product', created.id))[0]).toMatchObject({ action: 'product.created', actorId: String(owner.id) });

      const exported = await exportProductsCsv({}, { session: owner.session });
      expect(exported).toContain(`${newSlug},${categorySlug},Test CSV rice,"ሩዝ, ነጭ"`);
      expect(exported).toContain('85.50');
    });
  });

  describe('photos', () => {
    it('stores two WebP sizes under a new key, points the product at them and audits it', async () => {
      const id = await createProduct();
      const photo = await sharp({ create: { width: 1200, height: 900, channels: 3, background: { r: 200, g: 150, b: 50 } } })
        .jpeg()
        .toBuffer();
      const { files, storage } = memoryStorage();
      const result = await uploadProductPhoto({ productId: id, bytes: new Uint8Array(photo) }, { session: owner.session, storage });
      expect(result.status).toBe('done');
      const imageKey = result.status === 'done' ? result.imageKey : null;
      expect(imageKey).toMatch(/^products\/[0-9a-f]{32}$/);
      expect([...files.keys()].sort()).toEqual([`${imageKey}-320.webp`, `${imageKey}-960.webp`]);
      expect((await productRow(id)).imageKey).toBe(imageKey);
      expect((await auditFor('product', id)).at(-1)).toMatchObject({
        action: 'product.photo_changed',
        before: { imageKey: null },
        after: { imageKey },
      });
    });

    it('refuses a file that is not a photo and stores nothing', async () => {
      const id = await createProduct();
      const { files, storage } = memoryStorage();
      const bytes = new TextEncoder().encode('<html>not a photo</html>');
      expect(await uploadProductPhoto({ productId: id, bytes }, { session: owner.session, storage })).toEqual({
        status: 'invalid',
        problem: 'image_type',
      });
      expect(files.size).toBe(0);
      expect((await productRow(id)).imageKey).toBeNull();
    });
  });
});
