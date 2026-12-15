import { createHmac, randomUUID } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashPassword } from '@/db/admin-accounts';
import { applyMigrations } from '@/db/apply-migrations';
import { closeDb, getDb } from '@/db/client';
import { expireOrders } from '@/db/order-release';
import {
  adminSessions,
  adminUsers,
  auditLog,
  deliverySlots,
  messageTemplates,
  notifications,
  orderComments,
  orders,
  orderTrackingLinks,
  paymentVerifications,
  paymentWebhookEvents,
  payments,
  rateLimits,
} from '@/db/schema';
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
  setTestPaymentSettings,
  type ZoneName,
} from '@/test/order-fixtures';
import { createSession } from '../admin/auth';
import { saveMessageTemplate } from '../admin/message-settings';
import { addOrderComment, getOrderMessages, markMessageSent, resendTrackingLink, retryMessage, revokeOrderTrackingLinks } from '../admin/order-messages';
import type { Channel } from '../notifications/channels';
import { sendDueNotifications } from '../notifications/send';
import { latestTrackingLinkId, openTrackingLink, trackingToken } from '../tracking-links';
import { cancelOrder, changeOrderStatus, markBankTransferPaid } from '../admin/orders';
import {
  confirmCashOrder,
  listPaymentsNeedingReview,
  markCashCollected,
  resolvePaymentReview,
  reverifyOrderPayment,
  updatePaymentSettings,
} from '../admin/payments';
import { getCart } from '../cart';
import { cartSnapshot, type PlaceOrderResult, placeOrder } from '../checkout';
import { withOrderGrant } from '../order-access';
import { getOrder } from '../orders';
import { verifyChapaPayment } from './apply';
import { type ChapaApi, ChapaError, type InitializeInput, type VerifyResult } from './chapa';
import { checkOrderPayment } from './check';
import { getPaymentOptions } from './options';
import { handleChapaReturn } from './return';
import { startChapaPayment } from './start';
import { verifyWaitingPayments } from './sweep';
import { handleChapaWebhook } from './webhook';

// Online, bank transfer and cash payments against the Neon "test" branch only
// (see catalog.db.test.ts), on fixture products and areas, with a stand-in for
// Chapa (FakeChapa): no network call is ever made. Skipped without the test
// database.
const testDatabaseUrl = process.env.DATABASE_URL ?? '';
const WEBHOOK_SECRET = 'webhook-secret-for-db-tests';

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
      email: `payments-${role}-${randomUUID()}@example.com`,
      name: `Payments ${role}`,
      role,
      passwordHash: await hashPassword('A long test password 123'),
      mustChangePassword: false,
    })
    .returning({ id: adminUsers.id });
  adminIds.push(user.id);
  return { id: user.id, session: await createSession(user.id, new Date()) };
}

/** A stand-in for Chapa: records what it was asked to start, answers verify as told. */
class FakeChapa implements ChapaApi {
  started: InitializeInput[] = [];
  verified: string[] = [];
  answers = new Map<string, VerifyResult>();
  failNextStart: Error | null = null;

  async initialize(input: InitializeInput) {
    if (this.failNextStart) {
      const error = this.failNextStart;
      this.failNextStart = null;
      throw error;
    }
    this.started.push(input);
    return {
      checkoutUrl: `https://checkout.chapa.co/checkout/payment/chapa-${input.merchantReference.toLowerCase()}`,
      createdAt: null,
      expiresAt: null,
    };
  }

  async verify(reference: string): Promise<VerifyResult> {
    this.verified.push(reference);
    return this.answers.get(reference) ?? this.answer(reference, 'PENDING');
  }

  /** What Chapa says about `reference` from now on; `over` changes single fields. */
  answer(
    reference: string,
    status: string,
    over: { amountSantim?: number | null; currency?: string | null; merchantReference?: string | null } = {},
  ): VerifyResult {
    const verified = {
      status,
      chapaReference: `chapa-${reference.toLowerCase()}`,
      merchantReference: over.merchantReference === undefined ? reference : over.merchantReference,
      amountSantim: over.amountSantim === undefined ? this.expected : over.amountSantim,
      currency: over.currency === undefined ? 'ETB' : over.currency,
    };
    const result: VerifyResult = {
      kind: 'found',
      httpStatus: 200,
      verified,
      stored: {
        ...verified,
        paymentMethod: 'telebirr',
        processorReference: null,
        serviceFeeSantim: null,
        createdAt: null,
        updatedAt: null,
      },
    };
    this.answers.set(reference, result);
    return result;
  }

  /** The amount Chapa reports unless a test says otherwise (the order total of the test's order). */
  expected = 0;
}

let chapa: FakeChapa;
/** Each call is later than the one before, past the three-second throttle of the customer's own taps. */
let clock = Date.now();
const tick = () => new Date((clock += 10_000));

type OrderRow = typeof orders.$inferSelect;

async function place(
  method: 'chapa' | 'bank_transfer' | 'cash_on_delivery',
  extra: { phone?: string; product?: keyof Omit<Fixtures, 'categoryId'>; quantity?: number; locale?: 'am' | 'om' | 'en' } = {},
): Promise<{ order: OrderRow; result: PlaceOrderResult }> {
  const cart = [{ productId: ids[extra.product ?? 'uncounted'], quantity: extra.quantity ?? 1 }];
  const locale = extra.locale ?? 'en';
  const seen = cartSnapshot(await getCart({}, { cart, locale, zoneId: zones.a }));
  const result = await placeOrder(
    {
      checkoutKey: randomUUID(),
      name: 'Almaz Tesfaye',
      phone: extra.phone ?? randomPhone(),
      address: 'Kebele 05, near the market',
      landmark: 'Green door',
      notes: '',
      zoneId: zones.a,
      slotId: slot,
      paymentMethod: method,
      seen,
    },
    { cart, locale, clientKey: randomUUID() },
  );
  if (result.status !== 'created') return { order: undefined as unknown as OrderRow, result };
  const [order] = await getDb().select().from(orders).where(eq(orders.number, result.orderNumber));
  return { order, result };
}

async function placeChapa() {
  const { order, result } = await place('chapa');
  if (!order) throw new Error(`Expected an order, got ${JSON.stringify(result)}`);
  chapa.expected = order.totalSantim;
  return order;
}

const access = (order: { number: string }) => withOrderGrant(undefined, order.number);

/** Starts the order's online payment and returns the attempt. */
async function startPayment(order: OrderRow) {
  const result = await startChapaPayment(
    { orderNumber: order.number },
    { orderAccess: access(order), clientKey: randomUUID(), chapa },
  );
  expect(result.status).toBe('redirect');
  const [attempt] = await getDb().select().from(payments).where(eq(payments.orderId, order.id)).orderBy(payments.id);
  return attempt;
}

const paymentsOf = (order: OrderRow) =>
  getDb().select().from(payments).where(eq(payments.orderId, order.id)).orderBy(payments.id);
async function statusOf(order: OrderRow) {
  const [row] = await getDb().select({ status: orders.status }).from(orders).where(eq(orders.id, order.id));
  return row.status;
}
async function auditActions(entityType: (typeof auditLog.$inferSelect)['entityType'], entityIds: (string | number)[]) {
  const rows = await getDb()
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(and(eq(auditLog.entityType, entityType), inArray(auditLog.entityId, entityIds.map(String))))
    .orderBy(auditLog.id);
  return rows.map((row) => row.action);
}

const messagesOf = (order: { id: number }) =>
  getDb().select().from(notifications).where(eq(notifications.orderId, order.id)).orderBy(notifications.id);

/** A channel that answers as told and counts what it was asked to send. */
function fakeChannel(id: string, answer: () => Awaited<ReturnType<Channel['send']>>) {
  const sent: string[] = [];
  const channel: Channel = {
    id,
    async send(message) {
      sent.push(message.text);
      return answer();
    },
  };
  return { channel, sent };
}

const sign = (body: string, secret = WEBHOOK_SECRET) => createHmac('sha256', secret).update(body).digest('hex');
const webhookBody = (reference: string, over: Record<string, unknown> = {}) =>
  JSON.stringify({
    webhook_type: 'payment',
    event: 'payment.success',
    status: 'success',
    mode: 'test',
    merchant_reference: reference,
    chapa_reference: `chapa-${reference.toLowerCase()}`,
    amount: '1.00',
    ...over,
  });
const webhook = (body: string, signature: string | null = sign(body)) =>
  handleChapaWebhook({ rawBody: new TextEncoder().encode(body), signature }, { chapa, webhookSecret: WEBHOOK_SECRET, mode: 'test' });

describe.skipIf(!testDatabaseUrl)('payments (test database)', { timeout: 120_000 }, () => {
  beforeAll(async () => {
    vi.stubEnv('APP_SECRET', 'test-only-secret-for-vitest-0123456789abcdef');
    vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1000');
    vi.stubEnv('ORDER_PAYMENT_WINDOW_MINUTES', '');
    vi.stubEnv('CHAPA_MODE', 'test');
    vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-db-tests');
    vi.stubEnv('CHAPA_WEBHOOK_SECRET', WEBHOOK_SECRET);
    vi.stubEnv('CHAPA_API_BASE', '');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://alizon.example');
    await applyMigrations(testDatabaseUrl);
    // Left over from an interrupted run: the same body would count as a repeated delivery.
    await getDb().delete(paymentWebhookEvents);
    ids = await createOrderFixtures(getDb());
    zones = await createDeliveryFixtures(getDb());
    slot = await createSlot(getDb(), { startsAt: later({ days: 2 }), capacity: 1000, zoneIds: [zones.a] });
    owner = await createAdmin('owner');
    staff = await createAdmin('staff');
  }, 180_000);

  beforeEach(() => {
    chapa = new FakeChapa();
  });

  afterAll(async () => {
    const db = getDb();
    await db.delete(paymentWebhookEvents);
    await removeOrderFixtures(db);
    await removeDeliveryFixtures(db);
    // Settings first: the row may name the owner who saved it.
    await setTestPaymentSettings(db);
    await db.delete(messageTemplates);
    await db.delete(adminSessions).where(inArray(adminSessions.adminId, adminIds));
    await db.delete(auditLog).where(inArray(auditLog.actorId, adminIds.map(String)));
    await db.delete(adminUsers).where(inArray(adminUsers.id, adminIds));
    await db.delete(rateLimits);
    await closeDb();
    vi.unstubAllEnvs();
  }, 120_000);

  describe('choosing how to pay', () => {
    it('offers the methods the settings allow for the total, and refuses any other', async () => {
      const db = getDb();
      expect((await getPaymentOptions({ totalSantim: 50000 }, { db })).methods).toEqual(['chapa', 'bank_transfer']);

      await setTestPaymentSettings(db, { codEnabled: true, codMaxSantim: 100000 });
      expect((await getPaymentOptions({ totalSantim: 100000 }, { db })).methods).toEqual(['chapa', 'bank_transfer', 'cash_on_delivery']);
      expect((await getPaymentOptions({ totalSantim: 100001 }, { db })).methods).toEqual(['chapa', 'bank_transfer']);
      // Chapa takes no payment under 1 birr.
      expect((await getPaymentOptions({ totalSantim: 99 }, { db })).methods).not.toContain('chapa');

      await setTestPaymentSettings(db, { bankName: '', bankAccountName: '', bankAccountNumber: '' });
      const refused = await place('bank_transfer');
      expect(refused.result.status).toBe('payment_unavailable');

      await setTestPaymentSettings(db);
      const cash = await place('cash_on_delivery');
      expect(cash.result.status).toBe('payment_unavailable');
      const unknown = await place('bitcoin' as 'chapa');
      expect(unknown.result.status).toBe('payment_unavailable');
    });

    it('hides Chapa while no key is set', async () => {
      vi.stubEnv('CHAPA_SECRET_KEY', '');
      try {
        expect((await getPaymentOptions({ totalSantim: 50000 })).methods).toEqual(['bank_transfer']);
        expect((await place('chapa')).result.status).toBe('payment_unavailable');
      } finally {
        vi.stubEnv('CHAPA_SECRET_KEY', 'CHASECK_TEST-db-tests');
      }
    });
  });

  describe('starting an online payment', () => {
    it('places a waiting order with no payment yet, and asks Chapa for the server-computed total only when the customer pays', async () => {
      const order = await placeChapa();
      expect(order).toMatchObject({ status: 'pending_payment', paymentMethod: 'chapa' });
      expect(order.expiresAt).not.toBeNull();
      expect(await paymentsOf(order)).toEqual([]);

      const attempt = await startPayment(order);
      expect(attempt).toMatchObject({
        method: 'chapa',
        status: 'pending',
        amountSantim: order.totalSantim,
        currency: 'ETB',
      });
      expect(attempt.merchantReference).toMatch(/^AZ[A-Z2-9]{14}$/);
      expect(attempt.idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
      // Chapa's own reference comes from its verify answer, not from the checkout address.
      expect(attempt.providerReference).toBeNull();
      expect(chapa.started).toHaveLength(1);
      expect(chapa.started[0]).toMatchObject({
        amountSantim: order.totalSantim,
        merchantReference: attempt.merchantReference,
        returnUrl: `https://alizon.example/api/payments/chapa/return/${attempt.merchantReference}`,
        callbackUrl: `https://alizon.example/api/payments/chapa/callback/${attempt.merchantReference}`,
      });
      expect(await auditActions('payment', [attempt.id])).toEqual(['payment.created', 'payment.started']);
    });

    it('lets only the browser that placed the order start its payment', async () => {
      const order = await placeChapa();
      for (const orderAccess of [undefined, withOrderGrant(undefined, '999999')]) {
        const result = await startChapaPayment({ orderNumber: order.number }, { orderAccess, clientKey: randomUUID(), chapa });
        expect(result).toEqual({ status: 'not_found' });
      }
      expect(chapa.started).toHaveLength(0);
      expect(await paymentsOf(order)).toEqual([]);
    });

    it('reuses the open checkout when asked again, and asks Chapa about it first', async () => {
      const order = await placeChapa();
      const first = await startPayment(order);
      const again = await startChapaPayment(
        { orderNumber: order.number },
        { orderAccess: access(order), clientKey: randomUUID(), chapa, now: tick() },
      );
      expect(again).toEqual({ status: 'redirect', url: first.checkoutUrl });
      expect(chapa.started).toHaveLength(1);
      expect(chapa.verified).toContain(first.merchantReference);
      expect(await paymentsOf(order)).toHaveLength(1);
    });

    it('sends the same Idempotency-Key again when the answer was lost', async () => {
      const order = await placeChapa();
      chapa.failNextStart = new ChapaError('timeout');
      const lost = await startChapaPayment({ orderNumber: order.number }, { orderAccess: access(order), clientKey: randomUUID(), chapa });
      expect(lost).toEqual({ status: 'unavailable' });
      const [created] = await paymentsOf(order);
      expect(created.status).toBe('created');

      const retried = await startPayment(order);
      expect(retried.id).toBe(created.id);
      expect(chapa.started[0].idempotencyKey).toBe(created.idempotencyKey);
      expect(chapa.started[0].merchantReference).toBe(created.merchantReference);
    });

    it('closes an attempt Chapa refused, and a new try gets a new reference and key', async () => {
      const order = await placeChapa();
      chapa.failNextStart = new ChapaError('http', 400, 'INVALID_REQUEST');
      expect(
        await startChapaPayment({ orderNumber: order.number }, { orderAccess: access(order), clientKey: randomUUID(), chapa }),
      ).toEqual({ status: 'unavailable' });
      const [refused] = await paymentsOf(order);
      expect(refused.status).toBe('initiation_failed');

      const second = (await startPayment(order).then(() => paymentsOf(order)))[1];
      expect(second.merchantReference).not.toBe(refused.merchantReference);
      expect(second.idempotencyKey).not.toBe(refused.idempotencyKey);
      expect(await statusOf(order)).toBe('pending_payment');
    });

    it('starts a new attempt, not a reuse, once Chapa says the last one failed', async () => {
      const order = await placeChapa();
      const first = await startPayment(order);
      chapa.answer(first.merchantReference as string, 'FAILED');
      const result = await startChapaPayment(
        { orderNumber: order.number },
        { orderAccess: access(order), clientKey: randomUUID(), chapa, now: tick() },
      );
      expect(result.status).toBe('redirect');
      const all = await paymentsOf(order);
      expect(all.map((attempt) => attempt.status)).toEqual(['failed', 'pending']);
      expect(all[1].merchantReference).not.toBe(first.merchantReference);
      expect(chapa.started).toHaveLength(2);
    });

    it('starts nothing for an order that is not waiting, is past its time, or has a payment under review', async () => {
      const db = getDb();
      const run = (order: OrderRow, now = new Date()) =>
        startChapaPayment({ orderNumber: order.number }, { orderAccess: access(order), clientKey: randomUUID(), chapa, now });

      const paid = await placeChapa();
      await db.update(orders).set({ status: 'paid' }).where(eq(orders.id, paid.id));
      expect(await run(paid)).toEqual({ status: 'not_allowed' });

      const late = await placeChapa();
      expect(await run(late, new Date(late.expiresAt!.getTime() + 1000))).toEqual({ status: 'too_late' });

      const review = await placeChapa();
      const attempt = await startPayment(review);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS', { amountSantim: review.totalSantim - 1 });
      await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'webhook', chapa, now: tick() });
      expect(await run(review)).toEqual({ status: 'under_review' });

      const bank = (await place('bank_transfer')).order;
      expect(await run(bank)).toEqual({ status: 'not_found' });
      expect(chapa.started.length).toBe(1); // only the `review` order started a payment
    });

    it('counts the starts per order and refuses the flood', async () => {
      vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1');
      try {
        const order = await placeChapa();
        await startPayment(order);
        let limited = false;
        // Twice the limit: the count starts again if the loop crosses into a new 10-minute window.
        for (let i = 0; i < 24 && !limited; i++) {
          const result = await startChapaPayment(
            { orderNumber: order.number },
            { orderAccess: access(order), clientKey: randomUUID(), chapa, now: tick() },
          );
          limited = result.status === 'rate_limited';
        }
        expect(limited).toBe(true);
      } finally {
        vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1000');
        await getDb().delete(rateLimits);
      }
    });
  });

  describe('the return page and the callback', () => {
    it('leave the order unpaid when Chapa has not confirmed the payment', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      // The customer comes back from Chapa: only Chapa's answer counts, and it says pending.
      const target = await handleChapaReturn({ reference: attempt.merchantReference }, { chapa, now: tick() });
      expect(target).toEqual({ orderNumber: order.number, locale: 'en', code: 'pending' });
      expect(await statusOf(order)).toBe('pending_payment');
      expect((await paymentsOf(order))[0].status).toBe('pending');
    });

    it('never mark anything paid from a made-up reference', async () => {
      const order = await placeChapa();
      await startPayment(order);
      for (const reference of ['AZ0000000000000X', 'not a reference', '', null, 42]) {
        expect(await handleChapaReturn({ reference }, { chapa, now: tick() })).toBeNull();
      }
      expect(await statusOf(order)).toBe('pending_payment');
    });

    it('pay the order when Chapa confirms status, amount, currency and reference', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const target = await handleChapaReturn({ reference: attempt.merchantReference }, { chapa, now: tick() });
      expect(target?.code).toBe('paid');
      expect(await statusOf(order)).toBe('paid');
      const [saved] = await paymentsOf(order);
      expect(saved).toMatchObject({ status: 'paid', providerStatus: 'SUCCESS' });
      expect(saved.paidAt).not.toBeNull();
      expect(saved.verification).toMatchObject({ status: 'SUCCESS', amountSantim: order.totalSantim, currency: 'ETB' });
      expect(await auditActions('order', [order.number])).toEqual(['order.created', 'order.paid']);
      expect(await auditActions('payment', [saved.id])).toEqual(['payment.created', 'payment.started', 'payment.paid']);

      // The order page now shows it as paid, from our database.
      const view = await getOrder({ number: order.number }, { orderAccess: access(order) });
      expect(view).toMatchObject({ status: 'paid', payment: { method: 'chapa', state: 'paid' } });
    });

    it('check the payment again when the customer taps "Check my payment"', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const result = await checkOrderPayment(
        { orderNumber: order.number },
        { orderAccess: access(order), clientKey: randomUUID(), chapa, now: tick() },
      );
      expect(result).toEqual({ status: 'done', code: 'paid' });
      expect(await statusOf(order)).toBe('paid');
      expect(
        await checkOrderPayment({ orderNumber: order.number }, { orderAccess: undefined, clientKey: randomUUID(), chapa }),
      ).toEqual({ status: 'not_found' });
    });

    it('answers a quick second tap from what is known, without asking Chapa again', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      const now = tick();
      await handleChapaReturn({ reference: attempt.merchantReference }, { chapa, now });
      const asked = chapa.verified.length;
      const again = await handleChapaReturn(
        { reference: attempt.merchantReference },
        { chapa, now: new Date(now.getTime() + 1000), source: 'callback' },
      );
      expect(again?.code).toBe('pending');
      expect(chapa.verified.length).toBe(asked);
    });
  });

  describe('what Chapa confirms must match the order', () => {
    it.each([
      ['a different amount', { amountSantim: 1 }, 'amount_mismatch'],
      ['more than the total', { amountSantim: 99999999 }, 'amount_mismatch'],
      ['no amount', { amountSantim: null }, 'amount_mismatch'],
      ['another currency', { currency: 'USD' }, 'currency_mismatch'],
      ['another reference', { merchantReference: 'AZOTHERREFERENCE9' }, 'reference_mismatch'],
    ] as const)('sends %s to review and leaves the order unpaid', async (_name, over, reason) => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS', over);
      const outcome = await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'webhook', chapa, now: tick() });
      expect(outcome).toMatchObject({ status: 'review', reason });
      expect(await statusOf(order)).toBe('pending_payment');
      const [saved] = await paymentsOf(order);
      expect(saved).toMatchObject({ status: 'needs_review', reviewReason: reason });
      expect(await auditActions('order', [order.number])).toEqual(['order.created']);
      expect(await auditActions('payment', [saved.id])).toContain('payment.needs_review');
    });

    it('does not pay a payment Chapa says is pending, failed or cancelled', async () => {
      for (const [word, payment] of [
        ['PENDING', 'pending'],
        ['FAILED', 'failed'],
        ['CANCELLED', 'cancelled'],
        ['INCOMPLETE', 'failed'],
      ] as const) {
        const order = await placeChapa();
        const attempt = await startPayment(order);
        chapa.answer(attempt.merchantReference as string, word);
        await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'webhook', chapa, now: tick() });
        expect(await statusOf(order), word).toBe('pending_payment');
        expect((await paymentsOf(order))[0].status, word).toBe(payment);
      }
    });

    it('sends the money of a cancelled or expired order to review', async () => {
      const cancelled = await placeChapa();
      const first = await startPayment(cancelled);
      expect(
        await cancelOrder({ number: cancelled.number, from: 'pending_payment', reason: 'Customer asked' }, { session: owner.session }),
      ).toMatchObject({ status: 'done' });
      chapa.answer(first.merchantReference as string, 'SUCCESS');
      expect(
        await verifyChapaPayment({ merchantReference: first.merchantReference }, { source: 'webhook', chapa, now: tick() }),
      ).toMatchObject({ status: 'review', reason: 'order_cancelled' });
      expect(await statusOf(cancelled)).toBe('cancelled');

      const expired = await placeChapa();
      const second = await startPayment(expired);
      await expireOrders(getDb(), { now: new Date(expired.expiresAt!.getTime() + 1000) });
      expect(await statusOf(expired)).toBe('expired');
      expect((await paymentsOf(expired))[0].status).toBe('expired');
      chapa.answer(second.merchantReference as string, 'SUCCESS');
      expect(
        await verifyChapaPayment({ merchantReference: second.merchantReference }, { source: 'webhook', chapa, now: tick() }),
      ).toMatchObject({ status: 'review', reason: 'order_expired' });
      expect(await statusOf(expired)).toBe('expired');
    });

    it('takes a payment that arrives after the payment time while the delivery time has room', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      await getDb().update(orders).set({ expiresAt: new Date(Date.now() - 60_000) }).where(eq(orders.id, order.id));
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      expect(
        await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'sweep', chapa, now: tick() }),
      ).toMatchObject({ status: 'paid' });
      expect(await statusOf(order)).toBe('paid');
    });

    it('sends a payment that arrives after the delivery time started to review, even with places free', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      const [row] = await getDb().select({ slotId: orders.deliverySlotId }).from(orders).where(eq(orders.id, order.id));
      const past = new Date(Date.now() - 60_000);
      await getDb().update(orders).set({ expiresAt: past }).where(eq(orders.id, order.id));
      const [{ startsAt }] = await getDb().select({ startsAt: deliverySlots.startsAt }).from(deliverySlots).where(eq(deliverySlots.id, row.slotId!));
      await getDb().update(deliverySlots).set({ startsAt: past }).where(eq(deliverySlots.id, row.slotId!));
      try {
        chapa.answer(attempt.merchantReference as string, 'SUCCESS');
        expect(
          await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'sweep', chapa, now: tick() }),
        ).toMatchObject({ status: 'review', reason: 'slot_full' });
        expect(await statusOf(order)).toBe('pending_payment');
      } finally {
        // The slot is shared by every test in this file.
        await getDb().update(deliverySlots).set({ startsAt }).where(eq(deliverySlots.id, row.slotId!));
      }
    });

    it('sends a second payment for an order already paid another way to review', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      await getDb().update(orders).set({ status: 'paid' }).where(eq(orders.id, order.id));
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      expect(
        await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'webhook', chapa, now: tick() }),
      ).toMatchObject({ status: 'review', reason: 'duplicate_payment' });
      expect(await auditActions('order', [order.number])).toEqual(['order.created']);
    });

    it('sends an unknown status word to review', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'FULLY_REFUNDED');
      expect(
        await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'webhook', chapa, now: tick() }),
      ).toMatchObject({ status: 'review', reason: 'unexpected_status' });
      expect(await statusOf(order)).toBe('pending_payment');
    });

    it('changes nothing when Chapa cannot be reached or does not know the payment yet', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      const reference = attempt.merchantReference as string;
      vi.spyOn(chapa, 'verify').mockRejectedValueOnce(new ChapaError('network'));
      expect(await verifyChapaPayment({ merchantReference: reference }, { source: 'webhook', chapa, now: tick() })).toMatchObject({ status: 'error' });
      chapa.answers.set(reference, { kind: 'not_found', httpStatus: 404 });
      expect(await verifyChapaPayment({ merchantReference: reference }, { source: 'webhook', chapa, now: tick() })).toMatchObject({ status: 'not_found' });
      expect(await statusOf(order)).toBe('pending_payment');
      expect((await paymentsOf(order))[0].status).toBe('pending');
      const history = await getDb().select().from(paymentVerifications).where(eq(paymentVerifications.paymentId, attempt.id));
      expect(history.map((row) => row.outcome)).toEqual(['error', 'pending']);
    });
  });

  describe('paying once only', () => {
    it('applies one payment of two verifies at the same moment', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const reference = attempt.merchantReference as string;
      const results = await Promise.all([
        verifyChapaPayment({ merchantReference: reference }, { source: 'webhook', chapa, now: tick() }),
        verifyChapaPayment({ merchantReference: reference }, { source: 'admin', chapa, now: tick() }),
      ]);
      expect(results.every((result) => result.status === 'paid')).toBe(true);
      expect(await statusOf(order)).toBe('paid');
      const actions = await auditActions('order', [order.number]);
      expect(actions.filter((action) => action === 'order.paid')).toHaveLength(1);
      const [saved] = await paymentsOf(order);
      expect(await auditActions('payment', [saved.id])).toEqual(
        expect.arrayContaining(['payment.paid']),
      );
      expect((await auditActions('payment', [saved.id])).filter((action) => action === 'payment.paid')).toHaveLength(1);
    });

    it('does nothing the second time, whatever Chapa says then', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      const reference = attempt.merchantReference as string;
      chapa.answer(reference, 'SUCCESS');
      await verifyChapaPayment({ merchantReference: reference }, { source: 'webhook', chapa, now: tick() });
      const asked = chapa.verified.length;
      chapa.answer(reference, 'FAILED');
      expect(await verifyChapaPayment({ merchantReference: reference }, { source: 'admin', chapa, now: tick() })).toMatchObject({ status: 'paid' });
      expect(chapa.verified.length).toBe(asked);
      expect(await statusOf(order)).toBe('paid');
      expect((await paymentsOf(order))[0].status).toBe('paid');
    });

    it('lets the database refuse a second paid payment for one order', async () => {
      const order = await placeChapa();
      const first = await startPayment(order);
      await getDb().update(payments).set({ status: 'paid' }).where(eq(payments.id, first.id));
      await expect(
        getDb().insert(payments).values({
          orderId: order.id,
          method: 'chapa',
          status: 'paid',
          amountSantim: order.totalSantim,
          merchantReference: `AZ${randomUUID().replace(/-/g, '').slice(0, 14).toUpperCase()}`,
        }),
      ).rejects.toThrow();
    });
  });

  describe('the webhook', () => {
    it('refuses a missing or wrong signature and writes nothing', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const body = webhookBody(attempt.merchantReference as string);
      const before = await getDb().select().from(paymentWebhookEvents);
      for (const signature of [null, '', 'abc', sign(body, 'another secret'), sign(`${body} `)]) {
        const result = await webhook(body, signature);
        expect(result).toMatchObject({ httpStatus: 401, outcome: 'bad_signature' });
        expect(result.followUp).toBeUndefined();
      }
      expect(await getDb().select().from(paymentWebhookEvents)).toHaveLength(before.length);
      expect(await statusOf(order)).toBe('pending_payment');
      expect(chapa.verified).toEqual([]);
    });

    it('answers 503 and does nothing while no secret is set', async () => {
      const body = webhookBody('AZ4K7PLM3XQ9WC2D');
      const result = await handleChapaWebhook(
        { rawBody: new TextEncoder().encode(body), signature: sign(body) },
        { chapa, webhookSecret: null },
      );
      expect(result.httpStatus).toBe(503);
    });

    it('verifies with Chapa after a valid signature and then pays', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const result = await webhook(webhookBody(attempt.merchantReference as string));
      expect(result).toMatchObject({ httpStatus: 200, outcome: 'accepted' });
      // The answer is sent first; the order is paid by the follow-up that asks Chapa.
      expect(await statusOf(order)).toBe('pending_payment');
      await result.followUp?.();
      expect(await statusOf(order)).toBe('paid');
      const [event] = await getDb()
        .select()
        .from(paymentWebhookEvents)
        .where(eq(paymentWebhookEvents.merchantReference, attempt.merchantReference as string));
      expect(event).toMatchObject({ outcome: 'paid', mode: 'test', event: 'payment.success' });
    });

    it('does not trust what the body says: Chapa’s own answer decides', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'PENDING');
      const result = await webhook(webhookBody(attempt.merchantReference as string, { status: 'success', amount: '99999' }));
      await result.followUp?.();
      expect(await statusOf(order)).toBe('pending_payment');
    });

    it('answers 200 to a repeated delivery without doing anything again', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const body = webhookBody(attempt.merchantReference as string);
      await (await webhook(body)).followUp?.();
      const asked = chapa.verified.length;
      const again = await webhook(body);
      expect(again).toMatchObject({ httpStatus: 200, outcome: 'duplicate' });
      expect(again.followUp).toBeUndefined();
      expect(chapa.verified.length).toBe(asked);
      // A different delivery for the same, already paid, order is also harmless.
      const other = await webhook(webhookBody(attempt.merchantReference as string, { event: 'payment.success', extra: 1 }));
      await other.followUp?.();
      expect((await auditActions('order', [order.number])).filter((action) => action === 'order.paid')).toHaveLength(1);
    });

    it('checks again when the same delivery comes back after its check with Chapa failed', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      const reference = attempt.merchantReference as string;
      const body = webhookBody(reference);
      // A payment just made can be "not found" at Chapa for a moment.
      chapa.answers.set(reference, { kind: 'not_found', httpStatus: 404 });
      await (await webhook(body)).followUp?.();
      expect(await statusOf(order)).toBe('pending_payment');
      chapa.answer(reference, 'SUCCESS');
      const again = await webhook(body);
      expect(again).toMatchObject({ httpStatus: 200, outcome: 'accepted' });
      await again.followUp?.();
      expect(await statusOf(order)).toBe('paid');
      // Once answered, the same delivery is a plain duplicate.
      expect(await webhook(body)).toMatchObject({ outcome: 'duplicate' });
    });

    it('ignores another mode, other events and references that are not ours', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const reference = attempt.merchantReference as string;
      const cases: [string, string, string][] = [
        ['live mode', webhookBody(reference, { mode: 'live' }), 'ignored_mode'],
        ['a payout event', webhookBody(reference, { webhook_type: 'payout', event: 'payout.success' }), 'ignored_event'],
        ['a refund event', webhookBody(reference, { webhook_type: 'refund', event: 'refund.success' }), 'ignored_event'],
        ['a bad reference', webhookBody('not-a-reference!'), 'ignored_reference'],
        ['unreadable text', 'this is not json', 'ignored_unreadable'],
      ];
      for (const [name, body, outcome] of cases) {
        const result = await webhook(body);
        expect(result, name).toMatchObject({ httpStatus: 200, outcome });
        expect(result.followUp, name).toBeUndefined();
      }
      expect(await statusOf(order)).toBe('pending_payment');
      // A reference that looks right but is nobody's changes nothing either.
      const stranger = await webhook(webhookBody('AZ99999999999999'));
      await stranger.followUp?.();
      expect(await statusOf(order)).toBe('pending_payment');
    });

    it('sends money that arrives for a cancelled order to review, not to paid', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      await cancelOrder({ number: order.number, from: 'pending_payment', reason: 'Customer asked' }, { session: staff.session });
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const result = await webhook(webhookBody(attempt.merchantReference as string));
      await result.followUp?.();
      expect(await statusOf(order)).toBe('cancelled');
      expect((await paymentsOf(order))[0]).toMatchObject({ status: 'needs_review', reviewReason: 'order_cancelled' });
      const waiting = await listPaymentsNeedingReview({}, { session: staff.session });
      expect(waiting.map((item) => item.orderNumber)).toContain(order.number);
    });
  });

  describe('a webhook for an order that expired', () => {
    it('sends the money to review, never to paid', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      await expireOrders(getDb(), { now: new Date(order.expiresAt!.getTime() + 1000) });
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const result = await webhook(webhookBody(attempt.merchantReference as string));
      await result.followUp?.();
      expect(await statusOf(order)).toBe('expired');
      expect((await paymentsOf(order))[0]).toMatchObject({ status: 'needs_review', reviewReason: 'order_expired' });
      // Staff hear about it once, however often Chapa repeats the webhook.
      const again = await webhook(webhookBody(attempt.merchantReference as string, { chapa_reference: 'chapa-repeat' }));
      await again.followUp?.();
      expect((await messagesOf(order)).filter((row) => row.event === 'payment_needs_review')).toHaveLength(1);
    });
  });

  describe('the sweep', () => {
    it('finds a payment whose webhook and return visit were both lost', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      // Not yet: the customer may still be on Chapa's page.
      expect(await verifyWaitingPayments({}, { chapa, now: new Date() })).toMatchObject({ paid: 0 });
      expect(await statusOf(order)).toBe('pending_payment');
      const result = await verifyWaitingPayments({}, { chapa, now: new Date(Date.now() + 5 * 60_000) });
      expect(result.paid).toBeGreaterThanOrEqual(1);
      expect(await statusOf(order)).toBe('paid');
    });

    it('still finds a payment whose order the expiry job closed first, and sends it to review', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      const later = new Date(order.expiresAt!.getTime() + 1000);
      await expireOrders(getDb(), { now: later });
      expect((await paymentsOf(order))[0].status).toBe('expired');
      // The customer had paid; Chapa's webhook and the return visit were both lost.
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const result = await verifyWaitingPayments({}, { chapa, now: new Date(later.getTime() + 5 * 60_000) });
      expect(result.review).toBeGreaterThanOrEqual(1);
      expect((await paymentsOf(order))[0]).toMatchObject({ status: 'needs_review', reviewReason: 'order_expired' });
      expect(await statusOf(order)).toBe('expired');
    });
  });

  describe('Re-verify with Chapa (admin)', () => {
    it('is refused without a session and for an order that is not an online one', async () => {
      const order = await placeChapa();
      await startPayment(order);
      await expect(reverifyOrderPayment({ number: order.number }, { session: undefined, chapa })).rejects.toMatchObject({
        problem: 'unauthenticated',
      });
      const bank = (await place('bank_transfer')).order;
      expect(await reverifyOrderPayment({ number: bank.number }, { session: staff.session, chapa })).toEqual({ status: 'not_allowed' });
      expect(await reverifyOrderPayment({ number: '000000' }, { session: staff.session, chapa })).toEqual({ status: 'not_found' });
    });

    it('asks Chapa about the order’s payments and applies the answer, audited with who asked', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS');
      const result = await reverifyOrderPayment({ number: order.number }, { session: staff.session, chapa });
      expect(result).toEqual({ status: 'done', outcomes: ['paid'] });
      expect(await statusOf(order)).toBe('paid');
      const [paidEntry] = await getDb()
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.entityType, 'order'), eq(auditLog.entityId, order.number), eq(auditLog.action, 'order.paid')));
      expect(paidEntry).toMatchObject({ actorType: 'admin', actorId: String(staff.id) });
      expect(await auditActions('order', [order.number])).toContain('payment.reverified');
    });
  });

  describe('payments needing review', () => {
    it('are closed by the owner with a note, never by staff, and change no order', async () => {
      const order = await placeChapa();
      const attempt = await startPayment(order);
      chapa.answer(attempt.merchantReference as string, 'SUCCESS', { amountSantim: order.totalSantim + 100 });
      await verifyChapaPayment({ merchantReference: attempt.merchantReference }, { source: 'webhook', chapa, now: tick() });

      const items = await listPaymentsNeedingReview({}, { session: staff.session });
      const item = items.find((entry) => entry.orderNumber === order.number);
      expect(item).toMatchObject({
        reason: 'amount_mismatch',
        expectedSantim: order.totalSantim,
        reportedSantim: order.totalSantim + 100,
      });
      await expect(listPaymentsNeedingReview({}, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });

      await expect(resolvePaymentReview({ paymentId: attempt.id, note: 'Refunded in Chapa' }, { session: staff.session })).rejects.toMatchObject({
        problem: 'forbidden',
      });
      expect(await resolvePaymentReview({ paymentId: attempt.id, note: ' ' }, { session: owner.session })).toEqual({ status: 'invalid', problem: 'required' });
      expect(await resolvePaymentReview({ paymentId: attempt.id, note: 'ab' }, { session: owner.session })).toEqual({ status: 'invalid', problem: 'too_short' });
      expect((await paymentsOf(order))[0].status).toBe('needs_review');

      expect(await resolvePaymentReview({ paymentId: attempt.id, note: 'Refunded in the Chapa dashboard' }, { session: owner.session })).toEqual({ status: 'done' });
      expect((await paymentsOf(order))[0]).toMatchObject({ status: 'resolved', reviewedBy: owner.id, reviewNote: 'Refunded in the Chapa dashboard' });
      expect(await statusOf(order)).toBe('pending_payment');
      expect(await auditActions('payment', [attempt.id])).toContain('payment.review_resolved');
      // Closed once: a second try finds nothing to close.
      expect(await resolvePaymentReview({ paymentId: attempt.id, note: 'Again please' }, { session: owner.session })).toEqual({ status: 'not_found' });
    });
  });

  describe('bank transfer', () => {
    it('keeps a payment row from the order on, which an admin turns into paid with the bank reference', async () => {
      const { order } = await place('bank_transfer');
      expect(order).toMatchObject({ status: 'pending_payment', paymentMethod: 'bank_transfer' });
      const [waiting] = await paymentsOf(order);
      expect(waiting).toMatchObject({ method: 'bank_transfer', status: 'pending', amountSantim: order.totalSantim });

      const view = await getOrder({ number: order.number }, { orderAccess: access(order) });
      expect(view?.payment).toMatchObject({
        method: 'bank_transfer',
        paid: false,
        bank: { name: 'Test Bank', accountNumber: '1000123456789' },
      });

      await expect(markBankTransferPaid({ number: order.number, amount: formatEtb(order.totalSantim), reference: 'FT123456', note: '' }, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });
      expect(await statusOf(order)).toBe('pending_payment');
      const result = await markBankTransferPaid(
        { number: order.number, amount: formatEtb(order.totalSantim), reference: `FT${randomUUID().slice(0, 8)}`, note: '' },
        { session: staff.session },
      );
      expect(result).toMatchObject({ status: 'done' });
      expect((await paymentsOf(order))[0]).toMatchObject({ status: 'paid' });
      expect(await statusOf(order)).toBe('paid');
      expect(await auditActions('payment', [waiting.id])).toContain('payment.paid');
    });

    it('stops showing the bank account once the time to pay is over, before the expiry job runs', async () => {
      const { order } = await place('bank_transfer');
      const late = new Date(order.expiresAt!.getTime() + 1000);
      const view = await getOrder({ number: order.number }, { orderAccess: access(order), now: late });
      expect(view).toMatchObject({ status: 'pending_payment', canPay: false, minutesToPay: null });
      expect(view?.payment).toMatchObject({ method: 'bank_transfer', bank: null });
    });
  });

  describe('cash on delivery', () => {
    const staffContext = () => ({ session: staff.session });

    it('places an order that waits for delivery, with a deadline for the confirming call, and holds its delivery place', async () => {
      await setTestPaymentSettings(getDb(), { codEnabled: true, codMaxSantim: 100000000 });
      const { order } = await place('cash_on_delivery');
      expect(order).toMatchObject({ status: 'awaiting_delivery_payment', paymentMethod: 'cash_on_delivery' });
      expect(order.expiresAt).not.toBeNull();
      const [cash] = await paymentsOf(order);
      expect(cash).toMatchObject({
        method: 'cash_on_delivery',
        status: 'pending',
        amountSantim: order.totalSantim,
        codNeedsConfirmation: true,
        merchantReference: null,
      });
      expect(await auditActions('payment', [cash.id])).toEqual(['payment.created']);
    });

    it('is never packed before a new customer is phoned, then runs to delivered with the cash recorded', async () => {
      await setTestPaymentSettings(getDb(), { codEnabled: true, codMaxSantim: 100000000 });
      const { order } = await place('cash_on_delivery');

      // Staff may not pack it yet.
      expect(await changeOrderStatus({ number: order.number, from: 'awaiting_delivery_payment', to: 'packing' }, staffContext())).toMatchObject({
        status: 'cod_not_confirmed',
      });
      expect(await statusOf(order)).toBe('awaiting_delivery_payment');
      await expect(confirmCashOrder({ number: order.number }, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });

      expect(await confirmCashOrder({ number: order.number }, staffContext())).toMatchObject({ status: 'done' });
      const [confirmed] = await paymentsOf(order);
      expect(confirmed).toMatchObject({ codConfirmedBy: staff.id });
      const [afterConfirm] = await getDb().select().from(orders).where(eq(orders.id, order.id));
      expect(afterConfirm.expiresAt).toBeNull();

      expect(await changeOrderStatus({ number: order.number, from: 'awaiting_delivery_payment', to: 'packing' }, staffContext())).toMatchObject({ status: 'done' });
      expect(await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, staffContext())).toMatchObject({ status: 'done' });
      // A plain "delivered" is not offered for cash orders.
      expect(await changeOrderStatus({ number: order.number, from: 'out_for_delivery', to: 'delivered' }, staffContext())).toMatchObject({ status: 'not_allowed' });
      expect(await statusOf(order)).toBe('out_for_delivery');

      // The exact total only.
      expect(await markCashCollected({ number: order.number, amount: formatEtb(order.totalSantim - 100) }, staffContext())).toMatchObject({
        status: 'amount_mismatch',
        totalSantim: order.totalSantim,
      });
      expect(await markCashCollected({ number: order.number, amount: '' }, staffContext())).toMatchObject({ status: 'invalid' });
      expect(await statusOf(order)).toBe('out_for_delivery');
      expect(await markCashCollected({ number: order.number, amount: formatEtb(order.totalSantim) }, staffContext())).toMatchObject({ status: 'done' });

      expect(await statusOf(order)).toBe('delivered');
      const [paid] = await paymentsOf(order);
      expect(paid).toMatchObject({ status: 'paid', codCollectedBy: staff.id });
      expect(paid.paidAt).not.toBeNull();
      // Delivered and collected once only.
      expect(await markCashCollected({ number: order.number, amount: formatEtb(order.totalSantim) }, staffContext())).toMatchObject({ status: 'not_allowed' });
      expect(await auditActions('payment', [paid.id])).toEqual(['payment.created', 'payment.cod_confirmed', 'payment.paid']);
      expect(await auditActions('order', [order.number])).toEqual([
        'order.created',
        'order.status_changed',
        'order.status_changed',
        'order.status_changed',
      ]);
    });

    it('does not phone again a customer who already had an order delivered, and never becomes paid on its own', async () => {
      await setTestPaymentSettings(getDb(), { codEnabled: true, codMaxSantim: 100000000 });
      const phone = randomPhone();
      const first = (await place('cash_on_delivery', { phone })).order;
      await getDb().update(orders).set({ status: 'delivered' }).where(eq(orders.id, first.id));
      const { order } = await place('cash_on_delivery', { phone });
      const [cash] = await paymentsOf(order);
      expect(cash.codNeedsConfirmation).toBe(false);
      expect(await changeOrderStatus({ number: order.number, from: 'awaiting_delivery_payment', to: 'packing' }, staffContext())).toMatchObject({ status: 'done' });
      expect(await statusOf(order)).toBe('packing');
      expect(cash.status).toBe('pending');
    });

    it('can be cancelled while out for delivery, and gives its place back', async () => {
      await setTestPaymentSettings(getDb(), { codEnabled: true, codMaxSantim: 100000000, codNewCustomerConfirmation: false });
      const { order } = await place('cash_on_delivery');
      await changeOrderStatus({ number: order.number, from: 'awaiting_delivery_payment', to: 'packing' }, staffContext());
      await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, staffContext());
      expect(await cancelOrder({ number: order.number, from: 'out_for_delivery', reason: 'Refused at the door' }, staffContext())).toMatchObject({ status: 'done' });
      expect(await statusOf(order)).toBe('cancelled');
      expect((await paymentsOf(order))[0].status).toBe('cancelled');
    });

    it('refuses cash for a bank or online order, and refuses collecting cash from a non-cash order', async () => {
      const { order } = await place('bank_transfer');
      expect(await confirmCashOrder({ number: order.number }, staffContext())).toMatchObject({ status: 'not_allowed' });
      expect(await markCashCollected({ number: order.number, amount: formatEtb(order.totalSantim) }, staffContext())).toMatchObject({ status: 'not_allowed' });
    });

    it('refuses an order above the largest cash amount', async () => {
      await setTestPaymentSettings(getDb(), { codEnabled: true, codMaxSantim: 1000 });
      const refused = await place('cash_on_delivery');
      expect(refused.result.status).toBe('payment_unavailable');
    });

    it('expires an unconfirmed cash order like a waiting one', async () => {
      await setTestPaymentSettings(getDb(), { codEnabled: true, codMaxSantim: 100000000 });
      const { order } = await place('cash_on_delivery');
      const numbers = await expireOrders(getDb(), { now: new Date(order.expiresAt!.getTime() + 1000) });
      expect(numbers).toContain(order.number);
      expect(await statusOf(order)).toBe('expired');
      expect((await paymentsOf(order))[0].status).toBe('expired');
    });
  });

  describe('payment settings', () => {
    it('are changed by the owner only, with a before and after in the audit log', async () => {
      const input = {
        bankName: 'Awash Bank',
        bankAccountName: 'Alizon Grocery',
        bankAccountNumber: '0123 4567 89',
        bankNote: '',
        codEnabled: 'on',
        codMax: '2,500',
        codNewCustomerConfirmation: 'on',
        chapaWindow: '45',
        bankWindow: '720',
        codConfirmWindow: '600',
      };
      await expect(updatePaymentSettings(input, { session: staff.session })).rejects.toMatchObject({ problem: 'forbidden' });
      await expect(updatePaymentSettings(input, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });
      expect(await updatePaymentSettings(input, { session: owner.session })).toEqual({ status: 'done' });

      const options = await getPaymentOptions({ totalSantim: 100000 });
      expect(options.bank).toMatchObject({ name: 'Awash Bank', accountNumber: '0123456789' });
      expect(options.cod).toMatchObject({ maxSantim: 250000, newCustomerConfirmation: true });
      const entries = await getDb()
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.entityType, 'payment_settings'), eq(auditLog.actorId, String(owner.id))));
      expect(entries).toHaveLength(1);
      expect(entries[0].before).toMatchObject({ bankName: 'Test Bank' });
      expect(entries[0].after).toMatchObject({ bankName: 'Awash Bank', codMaxSantim: 250000, chapaWindowMinutes: 45 });
    });

    it('refuse half a bank account, a bad amount and a window out of range, and save nothing', async () => {
      await setTestPaymentSettings(getDb());
      const base = {
        bankName: 'Awash Bank',
        bankAccountName: 'Alizon Grocery',
        bankAccountNumber: '0123456789',
        bankNote: '',
        codEnabled: '',
        codMax: '5000',
        codNewCustomerConfirmation: 'on',
        chapaWindow: '60',
        bankWindow: '1440',
        codConfirmWindow: '1440',
      };
      const result = await updatePaymentSettings(
        { ...base, bankAccountName: '', codMax: 'lots', chapaWindow: '5', bankWindow: '20000', codConfirmWindow: 'x' },
        { session: owner.session },
      );
      expect(result).toEqual({
        status: 'invalid',
        fieldErrors: {
          bankAccountName: 'partial_bank',
          codMax: 'invalid',
          chapaWindow: 'invalid',
          bankWindow: 'invalid',
          codConfirmWindow: 'invalid',
        },
      });
      expect((await getPaymentOptions({ totalSantim: 100000 })).bank).toMatchObject({ name: 'Test Bank' });
    });

    it('turn bank transfer off when all three bank fields are empty', async () => {
      const off = {
        bankName: '',
        bankAccountName: '',
        bankAccountNumber: '',
        bankNote: '',
        codEnabled: '',
        codMax: '5000',
        codNewCustomerConfirmation: 'on',
        chapaWindow: '60',
        bankWindow: '1440',
        codConfirmWindow: '1440',
      };
      expect(await updatePaymentSettings(off, { session: owner.session })).toEqual({ status: 'done' });
      expect((await getPaymentOptions({ totalSantim: 100000 })).methods).toEqual(['chapa']);
      await setTestPaymentSettings(getDb());
    });
  });

  describe('messages and tracking links', () => {
    it('queues the customer message in the customer’s language and the staff alert in English', async () => {
      const { order } = await place('bank_transfer', { locale: 'om' });
      const rows = await messagesOf(order);
      expect(rows.map((row) => [row.event, row.audience, row.locale, row.channel, row.status])).toEqual([
        ['order_placed', 'customer', 'om', 'telegram-link', 'ready'],
        ['order_placed', 'staff', 'en', 'telegram-bot', 'pending'],
      ]);
      // Saved values carry no name, phone or address.
      expect(JSON.stringify(rows[0].payload)).not.toMatch(/Almaz|Kebele|\+251/);

      const view = await getOrderMessages({ number: order.number }, { session: staff.session });
      const ready = view!.messages.find((row) => row.audience === 'customer')!;
      expect(ready.manual!.text).toContain('ajajni keessan');
      expect(ready.manual!.text).toContain(`/om/t/${trackingToken((await latestTrackingLinkId(getDb(), order.id))!)}`);
    });

    it('queues one message per status change, never twice for the same change', async () => {
      const { order } = await place('bank_transfer');
      await markBankTransferPaid(
        { number: order.number, amount: formatEtb(order.totalSantim), reference: 'FT-MSG-1', note: '' },
        { session: staff.session },
      );
      await changeOrderStatus({ number: order.number, from: 'paid', to: 'packing' }, { session: staff.session });
      await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, { session: staff.session });
      // A second click with the old status changes nothing and queues nothing.
      await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, { session: staff.session });
      await changeOrderStatus({ number: order.number, from: 'out_for_delivery', to: 'delivered' }, { session: staff.session });
      const customer = (await messagesOf(order)).filter((row) => row.audience === 'customer').map((row) => row.event);
      expect(customer).toEqual(['order_placed', 'bank_transfer_confirmed', 'out_for_delivery', 'delivered']);

      const view = await getOrder({ number: order.number }, { orderAccess: access(order) });
      expect(view!.timeline.map((step) => step.status)).toEqual([
        'pending_payment',
        'paid',
        'packing',
        'out_for_delivery',
        'delivered',
      ]);
    });

    it('tells the customer about a cancelled order, and shows it in the timeline', async () => {
      const { order } = await place('bank_transfer');
      await cancelOrder({ number: order.number, from: 'pending_payment', reason: 'Customer asked' }, { session: staff.session });
      expect((await messagesOf(order)).map((row) => row.event)).toContain('cancelled');
      const view = await getOrder({ number: order.number }, { orderAccess: access(order) });
      expect(view!.timeline.map((step) => step.status)).toEqual(['pending_payment', 'cancelled']);
    });

    it('retries a failing channel with waits, and never touches the order', async () => {
      const { order } = await place('bank_transfer');
      const failing = fakeChannel('telegram-bot', () => ({ ok: false, retry: true, code: 'http_502' }));
      const start = new Date(Date.now() + 60_000);
      let summary = await sendDueNotifications({ orderId: order.id }, { now: start, channels: { 'telegram-bot': failing.channel } });
      expect(summary).toEqual({ sent: 0, retrying: 1, failed: 0 });
      let [staffRow] = (await messagesOf(order)).filter((row) => row.audience === 'staff');
      expect(staffRow).toMatchObject({ status: 'pending', attempts: 1, lastError: 'http_502' });
      expect(staffRow.nextAttemptAt.getTime()).toBe(start.getTime() + 60_000);
      expect(await statusOf(order)).toBe('pending_payment');

      // Not due yet: nothing is sent.
      summary = await sendDueNotifications({ orderId: order.id }, { now: new Date(start.getTime() + 30_000), channels: { 'telegram-bot': failing.channel } });
      expect(summary).toEqual({ sent: 0, retrying: 0, failed: 0 });

      // Five more failures, then it gives up.
      let now = start;
      for (let attempt = 2; attempt <= 6; attempt++) {
        now = new Date(now.getTime() + 60 * 60_000);
        await sendDueNotifications({ orderId: order.id }, { now, channels: { 'telegram-bot': failing.channel } });
      }
      [staffRow] = (await messagesOf(order)).filter((row) => row.audience === 'staff');
      expect(staffRow).toMatchObject({ status: 'failed', attempts: 6 });
      expect(failing.sent).toHaveLength(6);

      // Staff try it again by hand: audited, and this time it goes.
      expect(await retryMessage({ number: order.number, id: staffRow.id }, { session: staff.session })).toEqual({ status: 'done' });
      expect(await auditActions('notification', [staffRow.id])).toEqual(['notification.retried']);
      const working = fakeChannel('telegram-bot', () => ({ ok: true }));
      summary = await sendDueNotifications({ orderId: order.id }, { now: new Date(now.getTime() + 60_000), channels: { 'telegram-bot': working.channel } });
      expect(summary.sent).toBe(1);
      // Sent once: running the job again sends nothing.
      await sendDueNotifications({ orderId: order.id }, { now: new Date(now.getTime() + 120 * 60_000), channels: { 'telegram-bot': working.channel } });
      expect(working.sent).toHaveLength(1);
      expect(working.sent[0]).toContain(order.number.slice(0, 4));
    });

    it('takes back a message stuck in sending after ten minutes', async () => {
      const { order } = await place('bank_transfer');
      const [staffRow] = (await messagesOf(order)).filter((row) => row.audience === 'staff');
      const claimedAt = new Date();
      await getDb().update(notifications).set({ status: 'sending', claimedAt, attempts: 1 }).where(eq(notifications.id, staffRow.id));
      const working = fakeChannel('telegram-bot', () => ({ ok: true }));
      await sendDueNotifications({ orderId: order.id }, { now: new Date(claimedAt.getTime() + 5 * 60_000), channels: { 'telegram-bot': working.channel } });
      expect(working.sent).toHaveLength(0);
      await sendDueNotifications({ orderId: order.id }, { now: new Date(claimedAt.getTime() + 11 * 60_000), channels: { 'telegram-bot': working.channel } });
      expect(working.sent).toHaveLength(1);
    });

    it('lets staff mark a hand-sent message, add comments, and replace or stop links', async () => {
      const { order } = await place('bank_transfer');
      const [customerRow] = (await messagesOf(order)).filter((row) => row.audience === 'customer');
      expect(await markMessageSent({ number: order.number, id: customerRow.id }, { session: staff.session })).toEqual({ status: 'done' });
      expect((await messagesOf(order)).find((row) => row.id === customerRow.id)).toMatchObject({ status: 'sent', sentBy: staff.id });

      expect(await addOrderComment({ number: order.number, body: '  ' }, { session: staff.session })).toMatchObject({ status: 'invalid' });
      expect(await addOrderComment({ number: order.number, body: 'Called, will pay tonight' }, { session: staff.session })).toEqual({ status: 'done' });
      await expect(addOrderComment({ number: order.number, body: 'x' }, { session: undefined })).rejects.toMatchObject({ problem: 'unauthenticated' });
      const comments = await getDb().select().from(orderComments).where(eq(orderComments.orderId, order.id));
      expect(comments.map((row) => row.body)).toEqual(['Called, will pay tonight']);

      const first = (await latestTrackingLinkId(getDb(), order.id))!;
      const clientKey = randomUUID();
      expect(await openTrackingLink({ token: trackingToken(first) }, { clientKey })).toEqual({ status: 'found', orderNumber: order.number });
      expect(await resendTrackingLink({ number: order.number }, { session: staff.session })).toEqual({ status: 'done' });
      const second = (await latestTrackingLinkId(getDb(), order.id))!;
      expect(await openTrackingLink({ token: trackingToken(first) }, { clientKey })).toEqual({ status: 'not_found' });
      expect(await openTrackingLink({ token: trackingToken(second) }, { clientKey })).toMatchObject({ status: 'found' });
      expect((await messagesOf(order)).filter((row) => row.event === 'tracking_link')).toHaveLength(1);

      expect(await revokeOrderTrackingLinks({ number: order.number }, { session: staff.session })).toEqual({ status: 'done' });
      expect(await openTrackingLink({ token: trackingToken(second) }, { clientKey })).toEqual({ status: 'not_found' });
      expect(await latestTrackingLinkId(getDb(), order.id)).toBeNull();
      expect(await auditActions('notification', [customerRow.id])).toEqual(['notification.sent_by_hand']);
      expect(await auditActions('order_comment', comments.map((row) => row.id))).toEqual(['order_comment.added']);
      expect(await auditActions('tracking_link', [second, order.number])).toEqual(['tracking_link.resent', 'tracking_link.revoked']);
      await getDb().delete(orderTrackingLinks).where(eq(orderTrackingLinks.orderId, order.id));
    });

    it('refuses made-up links, and too many tries from one address', async () => {
      expect(await openTrackingLink({ token: 'not-a-token' }, { clientKey: randomUUID() })).toEqual({ status: 'not_found' });
      vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1');
      try {
        const clientKey = randomUUID();
        for (let i = 0; i < 30; i++) await openTrackingLink({ token: `${i}.x` }, { clientKey });
        expect(await openTrackingLink({ token: 'x' }, { clientKey })).toMatchObject({ status: 'rate_limited' });
      } finally {
        vi.stubEnv('RATE_LIMIT_MULTIPLIER', '1000');
      }
    });

    it('lets only the owner change message wording', async () => {
      const input = { event: 'delivered', locale: 'om', body: 'Galatoomaa {order_number}' };
      await expect(saveMessageTemplate(input, { session: staff.session })).rejects.toMatchObject({ problem: 'forbidden' });
      expect(await saveMessageTemplate({ ...input, body: 'Hi {name}' }, { session: owner.session })).toMatchObject({
        status: 'invalid',
        problem: 'unknown_placeholder',
        name: 'name',
      });
      expect(await saveMessageTemplate(input, { session: owner.session })).toEqual({ status: 'done' });
      const { order } = await place('bank_transfer', { locale: 'om' });
      await markBankTransferPaid(
        { number: order.number, amount: formatEtb(order.totalSantim), reference: 'FT-MSG-2', note: '' },
        { session: staff.session },
      );
      await changeOrderStatus({ number: order.number, from: 'paid', to: 'packing' }, { session: staff.session });
      await changeOrderStatus({ number: order.number, from: 'packing', to: 'out_for_delivery' }, { session: staff.session });
      await changeOrderStatus({ number: order.number, from: 'out_for_delivery', to: 'delivered' }, { session: staff.session });
      const view = await getOrderMessages({ number: order.number }, { session: staff.session });
      const delivered = view!.messages.find((row) => row.event === 'delivered')!;
      expect(delivered.manual!.text).toMatch(/^Galatoomaa [0-9A-Z]{4}-[0-9A-Z]{4}$/);
      await getDb().delete(messageTemplates);
    });
  });
});
