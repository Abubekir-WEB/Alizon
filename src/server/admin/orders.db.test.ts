import { randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { adminSessions, adminUsers, auditLog, bankTransferPayments, orders, products, rateLimits } from '@/db/schema';
import { localDate } from '@/lib/addis-time';
import { formatEtb } from '@/lib/money';
import {
  createDeliveryFixtures,
  createOrderFixtures,
  createSlot,
  type Fixtures,
  later,
  randomPhone,
  removeDeliveryFixtures,
  removeOrderFixtures,
  type ZoneName,
} from '@/test/order-fixtures';
import { getCart } from '../cart';
import { cartSnapshot, placeOrder } from '../checkout';
import { createSession } from './auth';
import {
  cancelOrder,
  changeOrderStatus,
  getAdminOrder,
  listDeliveries,
  listOrders,
  markBankTransferPaid,
  normalizeBankReference,
} from './orders';

// Orders in the admin against the Neon "test" branch only (see
// catalog.db.test.ts), on fixture products and areas. Skipped without it.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';

let ids: Fixtures;
let zones: Record<ZoneName, number>;
let slot: number;
let owner: { id: number; session: string };
let staff: { id: number; session: string };
const adminIds: number[] = [];

async function createAdmin(role: 'owner' | 'staff') {
  const [user] = await getDb()
    .insert(adminUsers)
    .values({
      email: `orders-${role}-${randomUUID()}@example.com`,
      name: `Orders ${role}`,
      passwordHash: await hashPassword('not used in these tests'),
      role,
    })
    .returning({ id: adminUsers.id });
  adminIds.push(user.id);
  return { id: user.id, session: await createSession(user.id, new Date()) };
}

/** Places a real order (checkout) for `quantity` packs of a fixture product. */
async function placeTestOrder(product: keyof Omit<Fixtures, 'categoryId'>, quantity = 1, slotId = slot) {
  const cart = [{ productId: ids[product], quantity }];
  const seen = cartSnapshot(await getCart({}, { cart, locale: 'en', zoneId: zones.a }));
  const result = await placeOrder(
    {
      checkoutKey: randomUUID(),
      name: 'Almaz Tesfaye',
      phone: randomPhone(),
      address: 'Kebele 05, near the market',
      landmark: 'Green door',
      notes: '',
      zoneId: zones.a,
      slotId,
      paymentMethod: 'bank_transfer',
      seen,
    },
    { cart, locale: 'en', clientKey: randomUUID() },
  );
  if (result.status !== 'created') throw new Error(`Expected an order, got ${JSON.stringify(result)}`);
  const [order] = await getDb().select().from(orders).where(eq(orders.number, result.orderNumber));
  return order;
}

const paidInput = (order: { number: string; totalSantim: number }, reference = `FT${randomUUID().slice(0, 10)}`) => ({
  number: order.number,
  amount: formatEtb(order.totalSantim),
  reference,
  note: '',
});

async function statusOf(number: string) {
  const [order] = await getDb().select({ status: orders.status }).from(orders).where(eq(orders.number, number));
  return order.status;
}

async function stockOf(product: keyof Omit<Fixtures, 'categoryId'>) {
  const [row] = await getDb().select({ stock: products.stockQuantity }).from(products).where(eq(products.id, ids[product]));
  return row.stock;
}

describe.skipIf(!testDatabaseUrl)('orders in the admin (test database)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1000');
    vi.stubEnv('ORDER_PAYMENT_WINDOW_MINUTES', '');
    await applyMigrations(testDatabaseUrl);
    ids = await createOrderFixtures(getDb());
    zones = await createDeliveryFixtures(getDb());
    slot = await createSlot(getDb(), { startsAt: later({ days: 2 }), capacity: 1000, zoneIds: [zones.a] });
    owner = await createAdmin('owner');
    staff = await createAdmin('staff');
  }, 180_000);

  afterAll(async () => {
    const db = getDb();
    await removeOrderFixtures(db);
    await removeDeliveryFixtures(db);
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, adminIds));
    await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
    await db.delete(rateLimits);
    await closeDb();
    vi.unstubAllEnvs();
  }, 120_000);

  it('refuses everything without a valid session', async () => {
    const order = await placeTestOrder('uncounted');
    await expect(markBankTransferPaid(paidInput(order), { session: undefined })).rejects.toMatchObject({
      problem: 'unauthenticated',
    });
    await expect(cancelOrder({ number: order.number, from: 'pending_payment', reason: 'test' }, { session: 'x' })).rejects.toMatchObject({
      problem: 'unauthenticated',
    });
    await expect(listOrders({}, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });
    expect(await statusOf(order.number)).toBe('pending_payment');
  });

  describe('marking a bank transfer as paid', () => {
    it('records who, when, the reference and the amount, and audits it', async () => {
      const order = await placeTestOrder('uncounted', 2);
      const reference = `ft 24 ${randomUUID().slice(0, 6)}`;
      const result = await markBankTransferPaid({ ...paidInput(order), reference, note: 'CBE, seen in the app' }, { session: staff.session });
      expect(result).toEqual({ status: 'done', orderStatus: 'paid' });
      expect(await statusOf(order.number)).toBe('paid');

      const [payment] = await getDb().select().from(bankTransferPayments).where(eq(bankTransferPayments.orderId, order.id));
      expect(payment).toMatchObject({
        amountSantim: order.totalSantim,
        bankReference: normalizeBankReference(reference),
        note: 'CBE, seen in the app',
        confirmedBy: staff.id,
      });
      const [entry] = await getDb()
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.entityType, 'order'), eq(auditLog.entityId, order.number), eq(auditLog.action, 'order.paid')));
      expect(entry).toMatchObject({
        actorType: 'admin',
        actorId: String(staff.id),
        before: { status: 'pending_payment' },
        after: { status: 'paid', method: 'bank_transfer', amountSantim: order.totalSantim, bankReference: payment.bankReference },
      });
      // No personal data in the audit log.
      expect(JSON.stringify(entry)).not.toContain(order.customerPhone);
      expect(JSON.stringify(entry)).not.toContain(order.customerName);

      const view = await getAdminOrder({ number: order.number }, { session: owner.session });
      expect(view?.payment).toMatchObject({ bankReference: payment.bankReference, confirmedBy: 'Orders staff' });
      expect(view?.actions.markPaid).toBe(false);
    });

    it('refuses an amount that is not the order total', async () => {
      const order = await placeTestOrder('uncounted');
      const short = await markBankTransferPaid(
        { ...paidInput(order), amount: formatEtb(order.totalSantim - 100) },
        { session: owner.session },
      );
      expect(short).toEqual({ status: 'amount_mismatch', totalSantim: order.totalSantim });
      expect(await markBankTransferPaid({ ...paidInput(order), amount: 'a lot' }, { session: owner.session })).toEqual({
        status: 'invalid',
        fieldErrors: { amount: 'amount_invalid' },
      });
      expect(await markBankTransferPaid({ ...paidInput(order), reference: ' ' }, { session: owner.session })).toEqual({
        status: 'invalid',
        fieldErrors: { reference: 'required' },
      });
      expect(await statusOf(order.number)).toBe('pending_payment');
      expect(await getDb().select().from(bankTransferPayments).where(eq(bankTransferPayments.orderId, order.id))).toEqual([]);
    });

    it('applies once when two admins confirm the same order at the same time', async () => {
      const order = await placeTestOrder('uncounted');
      const results = await Promise.all([
        markBankTransferPaid(paidInput(order), { session: owner.session }),
        markBankTransferPaid(paidInput(order), { session: staff.session }),
      ]);
      expect(results.map((result) => result.status).sort()).toEqual(['done', 'not_allowed']);
      expect(await getDb().select().from(bankTransferPayments).where(eq(bankTransferPayments.orderId, order.id))).toHaveLength(1);
      const paidEntries = await getDb()
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.entityId, order.number), eq(auditLog.action, 'order.paid')));
      expect(paidEntries).toHaveLength(1);
      // A second tap later changes nothing either.
      expect(await markBankTransferPaid(paidInput(order), { session: owner.session })).toEqual({
        status: 'not_allowed',
        orderStatus: 'paid',
      });
    });

    it('refuses a bank reference that already paid another order', async () => {
      const first = await placeTestOrder('uncounted');
      const second = await placeTestOrder('uncounted');
      const reference = `REF${randomUUID().slice(0, 8)}`;
      expect((await markBankTransferPaid(paidInput(first, reference), { session: owner.session })).status).toBe('done');
      expect(await markBankTransferPaid(paidInput(second, reference.toLowerCase()), { session: owner.session })).toEqual({
        status: 'reference_used',
      });
      expect(await statusOf(second.number)).toBe('pending_payment');
    });

    it('takes a late payment only while the delivery time still has room', async () => {
      const small = await createSlot(getDb(), { startsAt: later({ days: 3 }), capacity: 1, zoneIds: [zones.a] });
      const late = await placeTestOrder('uncounted', 1, small);
      // Its payment time passed: its place is free, and another order takes it.
      await getDb().update(orders).set({ expiresAt: later({ minutes: -5 }) }).where(eq(orders.id, late.id));
      const other = await placeTestOrder('uncounted', 1, small);
      expect(await markBankTransferPaid(paidInput(late), { session: owner.session })).toEqual({ status: 'slot_full' });
      expect(await statusOf(late.number)).toBe('pending_payment');

      await cancelOrder({ number: other.number, from: 'pending_payment', reason: 'Customer changed their mind' }, { session: owner.session });
      expect((await markBankTransferPaid(paidInput(late), { session: owner.session })).status).toBe('done');
    });
  });

  describe('moving an order on', () => {
    it('goes paid, packing, out for delivery, delivered, one step at a time', async () => {
      const order = await placeTestOrder('uncounted');
      const session = { session: staff.session };
      expect(await changeOrderStatus({ number: order.number, from: 'pending_payment', to: 'packing' }, session)).toEqual({
        status: 'not_allowed',
        orderStatus: 'pending_payment',
      });
      await markBankTransferPaid(paidInput(order), session);
      expect(await changeOrderStatus({ number: order.number, from: 'paid', to: 'delivered' }, session)).toMatchObject({
        status: 'not_allowed',
      });
      // "paid" is only ever set by its own form.
      expect(await changeOrderStatus({ number: order.number, from: 'paid', to: 'paid' }, session)).toMatchObject({
        status: 'not_allowed',
      });
      for (const [from, to] of [
        ['paid', 'packing'],
        ['packing', 'out_for_delivery'],
        ['out_for_delivery', 'packing'],
        ['packing', 'out_for_delivery'],
        ['out_for_delivery', 'delivered'],
      ] as const) {
        expect(await changeOrderStatus({ number: order.number, from, to }, session), `${from} to ${to}`).toEqual({
          status: 'done',
          orderStatus: to,
        });
      }
      // A stale page (it still showed "packing") changes nothing.
      expect(await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, session)).toEqual({
        status: 'not_allowed',
        orderStatus: 'delivered',
      });
      const view = await getAdminOrder({ number: order.number }, { session: owner.session });
      expect(view?.history.map((entry) => entry.status)).toEqual([
        'pending_payment',
        'paid',
        'packing',
        'out_for_delivery',
        'packing',
        'out_for_delivery',
        'delivered',
      ]);
      expect(view?.history.slice(1).every((entry) => entry.actorName === 'Orders staff')).toBe(true);
      expect(view?.actions).toEqual({ nextStatuses: [], collectCash: false, confirmCod: false, reverify: false, markPaid: false, cancel: false });
    });
  });

  describe('cancelling an order', () => {
    it('gives back the stock once, frees the place, and shows the refund a paid order is owed', async () => {
      const before = await stockOf('counted');
      const order = await placeTestOrder('counted', 2);
      expect(await stockOf('counted')).toBe((before ?? 0) - 2);
      await markBankTransferPaid(paidInput(order), { session: owner.session });

      expect(await cancelOrder({ number: order.number, from: 'paid', reason: ' ' }, { session: staff.session })).toEqual({
        status: 'invalid',
        fieldErrors: { reason: 'required' },
      });
      expect(
        await cancelOrder({ number: order.number, from: 'paid', reason: 'Out of stock at the supplier' }, { session: staff.session }),
      ).toEqual({ status: 'done', orderStatus: 'cancelled' });
      expect(await stockOf('counted')).toBe(before);
      // Twice changes nothing: the stock comes back once.
      expect(
        await cancelOrder({ number: order.number, from: 'paid', reason: 'Out of stock at the supplier' }, { session: staff.session }),
      ).toEqual({ status: 'not_allowed', orderStatus: 'cancelled' });
      expect(await stockOf('counted')).toBe(before);

      const view = await getAdminOrder({ number: order.number }, { session: owner.session });
      expect(view?.refundDue).toBe(true);
      expect(view?.history.at(-1)).toMatchObject({ action: 'order.cancelled', reason: 'Out of stock at the supplier', actorName: 'Orders staff' });
    });

    it('refuses an order that has left the shop', async () => {
      const order = await placeTestOrder('uncounted');
      const session = { session: owner.session };
      await markBankTransferPaid(paidInput(order), session);
      await changeOrderStatus({ number: order.number, from: 'paid', to: 'packing' }, session);
      await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, session);
      expect(await cancelOrder({ number: order.number, from: 'out_for_delivery', reason: 'Too late' }, session)).toEqual({
        status: 'not_allowed',
        orderStatus: 'out_for_delivery',
      });
    });
  });

  describe('finding orders', () => {
    it('finds an order by number, phone or name, and filters by status and day', async () => {
      const order = await placeTestOrder('uncounted');
      const session = { session: staff.session };
      const local = `0${order.customerPhone.slice(4)}`;
      for (const q of [order.number.toLowerCase(), `${order.number.slice(0, 4)}-${order.number.slice(4)}`, local, order.customerPhone]) {
        const list = await listOrders({ q, status: 'all' }, session);
        expect(list.orders.map((row) => row.number), q).toContain(order.number);
      }
      expect((await listOrders({ q: 'Almaz', status: 'pending_payment' }, session)).orders.map((row) => row.number)).toContain(
        order.number,
      );
      expect((await listOrders({ q: order.number, status: 'delivered' }, session)).orders).toEqual([]);
      const day = localDate(order.deliveryStartsAt as Date);
      expect((await listOrders({ q: order.number, day }, session)).orders).toHaveLength(1);
      // A wildcard typed in the search is a letter, not "anything".
      expect((await listOrders({ q: '%', status: 'all' }, session)).orders).toEqual([]);
    });

    it("lists the day's paid orders for the rider, without unpaid ones", async () => {
      const paid = await placeTestOrder('uncounted');
      const unpaid = await placeTestOrder('uncounted');
      await markBankTransferPaid(paidInput(paid), { session: owner.session });
      const run = await listDeliveries({ day: localDate(paid.deliveryStartsAt as Date) }, { session: staff.session });
      const numbers = run.orders.map((order) => order.number);
      expect(numbers).toContain(paid.number);
      expect(numbers).not.toContain(unpaid.number);
      expect(run.orders.find((order) => order.number === paid.number)).toMatchObject({
        itemCount: 1,
        deliveryLandmark: 'Green door',
      });
    });
  });
});
