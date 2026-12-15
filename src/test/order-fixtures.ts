import { randomInt } from 'node:crypto';
import { and, eq, inArray, like } from 'drizzle-orm';
import type { Db } from '@/db/client';
import {
  auditLog,
  bankTransferPayments,
  categories,
  categoryTranslations,
  deliverySlotTemplates,
  deliverySlotTemplateZones,
  deliverySlots,
  deliverySlotZones,
  deliveryZones,
  deliveryZoneTranslations,
  notifications,
  orderComments,
  orderItems,
  orders,
  orderTrackingLinks,
  paymentSettings,
  paymentVerifications,
  payments,
  products,
  productTranslations,
  stockAdjustments,
} from '@/db/schema';
import { buildSearchText } from '@/lib/search-normalize';

// Products of their own for the order tests (src/server/*.db.test.ts), in a
// category of their own, so the tests can change stock and prices without
// touching the sample catalog; delivery areas of their own too, with slots the
// tests make (createSlot). Slugs start with "m2-test-".

export const FIXTURE_PREFIX = 'm2-test-';

export const FIXTURE_PRODUCTS = {
  counted: { priceSantim: 12000, stockQuantity: 5, en: 'Test lentils', am: 'የሙከራ ምስር' },
  uncounted: { priceSantim: 4500, stockQuantity: null, en: 'Test onions', am: 'የሙከራ ሽንኩርት' },
  lastOne: { priceSantim: 30000, stockQuantity: 1, en: 'Test butter', am: 'የሙከራ ቅቤ' },
  soldOut: { priceSantim: 10000, stockQuantity: 0, en: 'Test coffee', am: 'የሙከራ ቡና' },
  retired: { priceSantim: 5000, stockQuantity: null, en: 'Test soap', am: 'የሙከራ ሳሙና', inactive: true },
} as const;

export type FixtureName = keyof typeof FIXTURE_PRODUCTS;
export type Fixtures = Record<FixtureName, number> & { categoryId: number };

/** Deletes fixture products, their orders and audit entries (also left over from an interrupted run). */
export async function removeOrderFixtures(db: Db): Promise<void> {
  const productRows = await db
    .select({ id: products.id })
    .from(products)
    .where(like(products.slug, `${FIXTURE_PREFIX}%`));
  const productIds = productRows.map((row) => row.id);
  if (productIds.length > 0) {
    const itemRows = await db
      .selectDistinct({ orderId: orderItems.orderId })
      .from(orderItems)
      .where(inArray(orderItems.productId, productIds));
    const orderIds = itemRows.map((row) => row.orderId);
    if (orderIds.length > 0) {
      const orderRows = await db.select({ number: orders.number }).from(orders).where(inArray(orders.id, orderIds));
      const numbers = orderRows.map((row) => row.number);
      await db.delete(auditLog).where(and(eq(auditLog.entityType, 'order'), inArray(auditLog.entityId, numbers)));
      const paymentRows = await db.select({ id: payments.id }).from(payments).where(inArray(payments.orderId, orderIds));
      const paymentIds = paymentRows.map((row) => row.id);
      if (paymentIds.length > 0) {
        await db.delete(auditLog).where(and(eq(auditLog.entityType, 'payment'), inArray(auditLog.entityId, paymentIds.map(String))));
        await db.delete(paymentVerifications).where(inArray(paymentVerifications.paymentId, paymentIds));
      }
      await db.delete(payments).where(inArray(payments.orderId, orderIds));
      await db.delete(bankTransferPayments).where(inArray(bankTransferPayments.orderId, orderIds));
      await deleteOrderMessages(db, orderIds);
      await db.delete(orders).where(inArray(orders.id, orderIds)); // items cascade
    }
    await db.delete(stockAdjustments).where(inArray(stockAdjustments.productId, productIds));
    await db
      .delete(auditLog)
      .where(and(eq(auditLog.entityType, 'product'), inArray(auditLog.entityId, productIds.map(String))));
    await db.delete(products).where(inArray(products.id, productIds)); // translations cascade
  }
  await db.delete(categories).where(like(categories.slug, `${FIXTURE_PREFIX}%`));
}

/** The bank account the order tests use (a test account, nothing real). */
export const TEST_BANK = {
  bankName: 'Test Bank',
  bankAccountName: 'Alizon Test Shop',
  bankAccountNumber: '1000123456789',
  bankNote: '',
} as const;

/**
 * Puts the payment settings (one row) into a known state for a test: the test
 * bank account on, cash on delivery off, default payment windows; `patch`
 * changes some of it. Tests that change settings call this again in afterAll.
 */
export async function setTestPaymentSettings(db: Db, patch: Partial<typeof paymentSettings.$inferInsert> = {}): Promise<void> {
  const values = {
    ...TEST_BANK,
    codEnabled: false,
    codMaxSantim: 500000,
    codNewCustomerConfirmation: true,
    chapaWindowMinutes: 60,
    bankWindowMinutes: 1440,
    codConfirmWindowMinutes: 1440,
    updatedBy: null,
    ...patch,
  };
  await db.insert(paymentSettings).values({ id: 1, ...values }).onConflictDoUpdate({ target: paymentSettings.id, set: values });
}

/** Creates the fixture category and products; returns their ids. */
export async function createOrderFixtures(db: Db): Promise<Fixtures> {
  await removeOrderFixtures(db);
  await setTestPaymentSettings(db);
  const [category] = await db
    .insert(categories)
    .values({ slug: `${FIXTURE_PREFIX}category`, sortOrder: 9999 })
    .returning({ id: categories.id });
  await db.insert(categoryTranslations).values([
    { categoryId: category.id, locale: 'en', name: 'Test category' },
    { categoryId: category.id, locale: 'am', name: 'የሙከራ ምድብ' },
  ]);

  const ids = { categoryId: category.id } as Fixtures;
  for (const [name, fixture] of Object.entries(FIXTURE_PRODUCTS) as [FixtureName, (typeof FIXTURE_PRODUCTS)[FixtureName]][]) {
    const [product] = await db
      .insert(products)
      .values({
        slug: `${FIXTURE_PREFIX}${name.toLowerCase()}`,
        categoryId: category.id,
        sizeValue: 1000,
        sizeUnit: 'g',
        priceSantim: fixture.priceSantim,
        stockQuantity: fixture.stockQuantity,
        isActive: !('inactive' in fixture),
      })
      .returning({ id: products.id });
    await db.insert(productTranslations).values([
      { productId: product.id, locale: 'en', name: fixture.en },
      { productId: product.id, locale: 'am', name: fixture.am },
    ]);
    ids[name] = product.id;
  }
  return ids;
}

/** A random Ethiopian mobile number, so tests don't share the per-phone rate limit. */
export function randomPhone(): string {
  return `+2519${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;
}

export const FIXTURE_ZONES = {
  /** No minimum order, and the fee the order tests expect. */
  a: {
    feeSantim: 5000,
    minimumOrderSantim: 0,
    en: 'Test area A',
    am: 'የሙከራ አካባቢ አንድ',
    neighborhoods: 'Test Kebele One, Shared Kebele',
  },
  /** A minimum order of ETB 500. */
  b: {
    feeSantim: 8000,
    minimumOrderSantim: 50000,
    en: 'Test area B',
    am: 'የሙከራ አካባቢ ሁለት',
    neighborhoods: 'Test Kebele Two, Shared Kebele',
  },
  /** No longer served. */
  closed: {
    feeSantim: 1000,
    minimumOrderSantim: 0,
    en: 'Test area C',
    am: 'የሙከራ አካባቢ ሶስት',
    neighborhoods: 'Test Kebele Three',
    inactive: true,
  },
} as const;

export type ZoneName = keyof typeof FIXTURE_ZONES;

/** Deletes the fixture areas with their slots, templates and orders (also left over from an interrupted run). */
export async function removeDeliveryFixtures(db: Db): Promise<void> {
  const zoneRows = await db
    .select({ id: deliveryZones.id })
    .from(deliveryZones)
    .where(like(deliveryZones.slug, `${FIXTURE_PREFIX}%`));
  const zoneIds = zoneRows.map((row) => row.id);
  if (zoneIds.length === 0) return;
  const slotRows = await db
    .selectDistinct({ slotId: deliverySlotZones.slotId })
    .from(deliverySlotZones)
    .where(inArray(deliverySlotZones.zoneId, zoneIds));
  const slotIds = slotRows.map((row) => row.slotId);
  const templateRows = await db
    .selectDistinct({ templateId: deliverySlotTemplateZones.templateId })
    .from(deliverySlotTemplateZones)
    .where(inArray(deliverySlotTemplateZones.zoneId, zoneIds));
  const templateIds = templateRows.map((row) => row.templateId);

  const orderRows = await db
    .select({ id: orders.id, number: orders.number })
    .from(orders)
    .where(inArray(orders.deliveryZoneId, zoneIds));
  if (orderRows.length > 0) {
    await db.delete(auditLog).where(
      and(
        eq(auditLog.entityType, 'order'),
        inArray(
          auditLog.entityId,
          orderRows.map((row) => row.number),
        ),
      ),
    );
    const orderIds = orderRows.map((row) => row.id);
    await db.delete(bankTransferPayments).where(inArray(bankTransferPayments.orderId, orderIds));
    await deleteOrderMessages(db, orderIds);
    await db.delete(orders).where(inArray(orders.id, orderIds));
  }
  if (slotIds.length > 0) await db.delete(deliverySlots).where(inArray(deliverySlots.id, slotIds));
  if (templateIds.length > 0) {
    await db.delete(deliverySlots).where(inArray(deliverySlots.templateId, templateIds));
    await db.delete(deliverySlotTemplates).where(inArray(deliverySlotTemplates.id, templateIds));
  }
  await db.delete(deliveryZones).where(inArray(deliveryZones.id, zoneIds)); // translations cascade
}

/** Creates the fixture delivery areas; returns their ids. */
export async function createDeliveryFixtures(db: Db): Promise<Record<ZoneName, number>> {
  await removeDeliveryFixtures(db);
  const ids = {} as Record<ZoneName, number>;
  let sortOrder = 9000;
  for (const [name, zone] of Object.entries(FIXTURE_ZONES) as [ZoneName, (typeof FIXTURE_ZONES)[ZoneName]][]) {
    const [row] = await db
      .insert(deliveryZones)
      .values({
        slug: `${FIXTURE_PREFIX}zone-${name}`,
        feeSantim: zone.feeSantim,
        minimumOrderSantim: zone.minimumOrderSantim,
        searchText: buildSearchText([zone.en, zone.am, zone.neighborhoods]),
        sortOrder: sortOrder++,
        isActive: !('inactive' in zone),
      })
      .returning({ id: deliveryZones.id });
    await db.insert(deliveryZoneTranslations).values([
      { zoneId: row.id, locale: 'en', name: zone.en, neighborhoods: zone.neighborhoods, needsReview: false },
      { zoneId: row.id, locale: 'am', name: zone.am, neighborhoods: '' },
    ]);
    ids[name] = row.id;
  }
  return ids;
}

const MINUTE = 60_000;

/** A delivery slot for the fixture areas `zoneIds`, from `startsAt` for `minutes` (2 hours). */
export async function createSlot(
  db: Db,
  {
    startsAt,
    minutes = 120,
    capacity = 10,
    cutoffMinutes = 120,
    isActive = true,
    zoneIds,
  }: { startsAt: Date; minutes?: number; capacity?: number; cutoffMinutes?: number; isActive?: boolean; zoneIds: number[] },
): Promise<number> {
  const [slot] = await db
    .insert(deliverySlots)
    .values({
      startsAt,
      endsAt: new Date(startsAt.getTime() + minutes * MINUTE),
      capacity,
      cutoffMinutes,
      isActive,
    })
    .returning({ id: deliverySlots.id });
  await db.insert(deliverySlotZones).values(zoneIds.map((zoneId) => ({ slotId: slot.id, zoneId })));
  return slot.id;
}

/** `days` days and `minutes` minutes from `from` (now). */
export function later({ days = 0, minutes = 0 }: { days?: number; minutes?: number }, from = new Date()): Date {
  return new Date(from.getTime() + (days * 24 * 60 + minutes) * MINUTE);
}

/** An order's messages, tracking links and comments (Milestone 6), which keep it from being deleted. */
async function deleteOrderMessages(db: Db, orderIds: number[]): Promise<void> {
  if (orderIds.length === 0) return;
  await db.delete(notifications).where(inArray(notifications.orderId, orderIds));
  await db.delete(orderTrackingLinks).where(inArray(orderTrackingLinks.orderId, orderIds));
  await db.delete(orderComments).where(inArray(orderComments.orderId, orderIds));
}
