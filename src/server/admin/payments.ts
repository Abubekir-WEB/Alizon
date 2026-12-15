import 'server-only';
import { and, asc, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { orders, payments, paymentSettings } from '@/db/schema';
import { parseEtbInput } from '@/lib/money';
import { normalizeOrderNumber } from '@/lib/order-number';
import type { OrderStatus } from '@/lib/order-status';
import type { ReviewReason } from '@/lib/payments';
import { writeAudit } from '../audit';
import { type ChapaApi } from '../payments/chapa';
import { type VerifyOutcome, verifyChapaPayment } from '../payments/apply';
import { loadPaymentSettings, type PaymentSettings } from '../payments/settings';
import { adminActor, type AdminContext, authorize } from './auth';
import { lockOrder, type OrderChangeResult } from './orders';
import { queueOrderNotifications } from '../notifications/outbox';

// Payments in the admin (Milestone 5): "Re-verify with Chapa", the cash on
// delivery steps (confirm by phone, "Delivered, cash collected"), the list of
// payments needing review and its resolution, and the payment settings. Every
// function checks the admin's role first (authorize()), locks the order the
// way the Chapa code does (order, then payment) and writes the audit log in
// the same transaction.

const numberInput = z.string().max(40).transform((value) => normalizeOrderNumber(value));

// --- Re-verify with Chapa --------------------------------------------------

export type ReverifyResult =
  | { status: 'done'; outcomes: VerifyOutcome['status'][] }
  | { status: 'not_found' }
  /** Not an online-payment order, or nothing to ask Chapa about. */
  | { status: 'not_allowed' };

/**
 * Asks Chapa again about every online payment attempt of an order (newest
 * first) and applies what it says, exactly as the webhook does. The audit log
 * records who asked; changes the answer causes are audited by the verify.
 */
export async function reverifyOrderPayment(
  input: { number: unknown },
  context: AdminContext & { chapa?: ChapaApi },
): Promise<ReverifyResult> {
  const admin = await authorize(context, 'orders.markPaid');
  const number = numberInput.safeParse(input.number);
  if (!number.success || !number.data) return { status: 'not_found' };
  const orderNumber = number.data;
  const db = getDb();
  const [order] = await db.select({ id: orders.id, method: orders.paymentMethod }).from(orders).where(eq(orders.number, number.data));
  if (!order) return { status: 'not_found' };
  if (order.method !== 'chapa') return { status: 'not_allowed' };
  const attempts = await db
    .select({ merchantReference: payments.merchantReference })
    .from(payments)
    .where(and(eq(payments.orderId, order.id), eq(payments.method, 'chapa')))
    .orderBy(desc(payments.id))
    .limit(10);
  const references = attempts.flatMap((attempt) => (attempt.merchantReference ? [attempt.merchantReference] : []));
  if (references.length === 0) return { status: 'not_allowed' };

  const now = context.now ?? new Date();
  const outcomes: VerifyOutcome['status'][] = [];
  for (const merchantReference of references) {
    const outcome = await verifyChapaPayment(
      { merchantReference },
      { source: 'admin', actor: adminActor(admin), chapa: context.chapa, now },
    );
    outcomes.push(outcome.status);
    if (outcome.status === 'paid') break;
  }
  await db.transaction(async (tx) => {
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'payment.reverified',
        entityType: 'order',
        entityId: orderNumber,
        before: null,
        after: { outcomes },
      },
    ]);
  });
  return { status: 'done', outcomes };
}

// --- Cash on delivery ------------------------------------------------------

/**
 * Staff phoned a new customer and confirmed their cash order: it may now be
 * packed, and it stops being on a deadline (expires_at cleared).
 */
export async function confirmCashOrder(input: { number: unknown }, context: AdminContext): Promise<OrderChangeResult> {
  const admin = await authorize(context, 'orders.markPaid');
  const number = numberInput.safeParse(input.number);
  if (!number.success || !number.data) return { status: 'not_found' };
  const orderNumber = number.data;
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, orderNumber);
    if (!order) return { status: 'not_found' } as const;
    if (order.paymentMethod !== 'cash_on_delivery' || order.status !== 'awaiting_delivery_payment') {
      return { status: 'not_allowed', orderStatus: order.status } as const;
    }
    const [cash] = await tx.select().from(payments).where(eq(payments.orderId, order.id)).for('update');
    if (!cash || !cash.codNeedsConfirmation || cash.codConfirmedAt) {
      return { status: 'not_allowed', orderStatus: order.status } as const;
    }
    await tx.update(payments).set({ codConfirmedBy: admin.id, codConfirmedAt: now }).where(eq(payments.id, cash.id));
    await tx.update(orders).set({ expiresAt: null, updatedAt: now }).where(eq(orders.id, order.id));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'payment.cod_confirmed',
        entityType: 'payment',
        entityId: String(cash.id),
        before: { confirmed: false, expiresAt: order.expiresAt?.toISOString() ?? null },
        after: { confirmed: true, order: order.number },
      },
    ]);
    return { status: 'done', orderStatus: order.status } as const;
  });
}

/**
 * "Delivered, cash collected": the rider handed the order over and took the
 * cash. The amount typed must be the order's total. The order becomes
 * delivered and its payment paid in one transaction, with who and when
 * (CLAUDE.md "Payments and order status", third way for money to be received).
 */
export async function markCashCollected(
  input: { number: unknown; amount: unknown },
  context: AdminContext,
): Promise<OrderChangeResult> {
  const admin = await authorize(context, 'orders.markPaid');
  const number = numberInput.safeParse(input.number);
  if (!number.success || !number.data) return { status: 'not_found' };
  const orderNumber = number.data;
  const text = typeof input.amount === 'string' ? input.amount : '';
  const amountSantim = parseEtbInput(text);
  if (!text.trim()) return { status: 'invalid', fieldErrors: { amount: 'required' } };
  if (amountSantim === null || amountSantim === 0) return { status: 'invalid', fieldErrors: { amount: 'amount_invalid' } };
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, orderNumber);
    if (!order) return { status: 'not_found' } as const;
    if (order.paymentMethod !== 'cash_on_delivery' || order.status !== 'out_for_delivery') {
      return { status: 'not_allowed', orderStatus: order.status } as const;
    }
    if (amountSantim !== order.totalSantim) return { status: 'amount_mismatch', totalSantim: order.totalSantim } as const;
    const [cash] = await tx.select().from(payments).where(eq(payments.orderId, order.id)).for('update');
    if (!cash || cash.status === 'paid') return { status: 'not_allowed', orderStatus: order.status } as const;
    await tx
      .update(payments)
      .set({ status: 'paid', paidAt: now, codCollectedBy: admin.id })
      .where(eq(payments.id, cash.id));
    await tx.update(orders).set({ status: 'delivered', updatedAt: now }).where(eq(orders.id, order.id));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'order.status_changed',
        entityType: 'order',
        entityId: order.number,
        before: { status: order.status },
        after: { status: 'delivered', method: 'cash_on_delivery', cashCollectedSantim: amountSantim },
      },
      {
        ...adminActor(admin),
        action: 'payment.paid',
        entityType: 'payment',
        entityId: String(cash.id),
        before: { status: cash.status },
        after: { status: 'paid', method: 'cash_on_delivery', amountSantim },
      },
    ]);
    await queueOrderNotifications(tx, { orderId: order.id, from: order.status, to: 'delivered' });
    return { status: 'done', orderStatus: 'delivered' } as const;
  });
}

// --- Payments needing review -----------------------------------------------

export type ReviewItem = {
  paymentId: number;
  orderNumber: string;
  orderStatus: OrderStatus;
  reason: ReviewReason;
  merchantReference: string | null;
  providerReference: string | null;
  /** What we asked for (the order's total), santim. */
  expectedSantim: number;
  /** What Chapa reported, when it was asked. */
  reportedSantim: number | null;
  reportedCurrency: string | null;
  customerPhone: string;
  /** ISO 8601. */
  flaggedAt: string;
};

/** Payments Chapa confirmed that we did not apply on their own, oldest first. */
export async function listPaymentsNeedingReview(
  _input: Record<string, never>,
  context: AdminContext,
): Promise<ReviewItem[]> {
  await authorize(context, 'orders.view');
  const rows = await getDb()
    .select({
      paymentId: payments.id,
      orderNumber: orders.number,
      orderStatus: orders.status,
      reason: payments.reviewReason,
      merchantReference: payments.merchantReference,
      providerReference: payments.providerReference,
      expectedSantim: payments.amountSantim,
      verification: payments.verification,
      customerPhone: orders.customerPhone,
      flaggedAt: payments.updatedAt,
    })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(eq(payments.status, 'needs_review'))
    .orderBy(asc(payments.updatedAt), asc(payments.id))
    .limit(200);
  return rows.map((row) => {
    const stored = row.verification && typeof row.verification === 'object' ? (row.verification as Record<string, unknown>) : null;
    return {
      paymentId: row.paymentId,
      orderNumber: row.orderNumber,
      orderStatus: row.orderStatus,
      reason: row.reason ?? 'unexpected_status',
      merchantReference: row.merchantReference,
      providerReference: row.providerReference,
      expectedSantim: row.expectedSantim,
      reportedSantim: typeof stored?.amountSantim === 'number' ? stored.amountSantim : null,
      reportedCurrency: typeof stored?.currency === 'string' ? stored.currency : null,
      customerPhone: row.customerPhone,
      flaggedAt: row.flaggedAt.toISOString(),
    };
  });
}

export type ResolveResult =
  | { status: 'done' }
  | { status: 'not_found' }
  | { status: 'invalid'; problem: 'required' | 'too_short' | 'too_long' };

const NOTE_MIN = 3;
const NOTE_MAX = 500;

/**
 * Closes a payment needing review (owner only) with a note saying what was
 * done about it (for example "refunded in the Chapa dashboard"). It changes
 * no order: an order is only ever paid by a verified payment or an admin's
 * bank transfer or cash entry.
 */
export async function resolvePaymentReview(
  input: { paymentId: unknown; note: unknown },
  context: AdminContext,
): Promise<ResolveResult> {
  const admin = await authorize(context, 'payments.review');
  const id = z.coerce.number().int().positive().safeParse(input.paymentId);
  if (!id.success) return { status: 'not_found' };
  const note = (typeof input.note === 'string' ? input.note : '').trim().replace(/\s+/g, ' ');
  if (!note) return { status: 'invalid', problem: 'required' };
  if (note.length < NOTE_MIN) return { status: 'invalid', problem: 'too_short' };
  if (note.length > NOTE_MAX) return { status: 'invalid', problem: 'too_long' };
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const [link] = await tx.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, id.data));
    if (!link) return { status: 'not_found' } as const;
    await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, link.orderId)).for('update');
    const [payment] = await tx.select().from(payments).where(eq(payments.id, id.data)).for('update');
    if (!payment || payment.status !== 'needs_review') return { status: 'not_found' } as const;
    await tx
      .update(payments)
      .set({ status: 'resolved', reviewedBy: admin.id, reviewedAt: now, reviewNote: note })
      .where(eq(payments.id, payment.id));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'payment.review_resolved',
        entityType: 'payment',
        entityId: String(payment.id),
        before: { status: 'needs_review', reason: payment.reviewReason },
        after: { status: 'resolved', note },
      },
    ]);
    return { status: 'done' } as const;
  });
}

/** How many payments wait for review (the admin menu's and dashboard's count). */
export async function countPaymentsNeedingReview(context: AdminContext): Promise<number> {
  await authorize(context, 'orders.view');
  const rows = await getDb().select({ id: payments.id }).from(payments).where(eq(payments.status, 'needs_review')).limit(100);
  return rows.length;
}

// --- Settings --------------------------------------------------------------

export type SettingsField =
  | 'bankName'
  | 'bankAccountName'
  | 'bankAccountNumber'
  | 'bankNote'
  | 'codMax'
  | 'chapaWindow'
  | 'bankWindow'
  | 'codConfirmWindow';
export type SettingsProblem = 'required' | 'too_long' | 'too_short' | 'invalid' | 'partial_bank';

export type SettingsResult =
  | { status: 'done' }
  | { status: 'invalid'; fieldErrors: Partial<Record<SettingsField, SettingsProblem>> };

/** The settings form's current values (owner only). */
export async function getPaymentSettings(_input: Record<string, never>, context: AdminContext): Promise<PaymentSettings> {
  await authorize(context, 'payments.settings');
  return loadPaymentSettings();
}

const WINDOW_MIN = 10;
const WINDOW_MAX = 10_080;

function minutes(value: unknown): number | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{1,5}$/.test(text)) return null;
  const number = Number(text);
  return number >= WINDOW_MIN && number <= WINDOW_MAX ? number : null;
}

/**
 * Saves the payment settings (owner only): the bank account shown to bank
 * transfer customers, cash on delivery's switch, largest order and
 * new-customer rule, and how long each kind of order holds its place. Bank
 * details are all set or all empty (empty switches bank transfer off). The
 * audit log keeps the before and after.
 */
export async function updatePaymentSettings(
  input: Record<string, unknown>,
  context: AdminContext,
): Promise<SettingsResult> {
  const admin = await authorize(context, 'payments.settings');
  const text = (name: string, max: number) => (typeof input[name] === 'string' ? (input[name] as string).trim().replace(/[ \t]+/g, ' ').slice(0, max + 1) : '');
  const fieldErrors: Partial<Record<SettingsField, SettingsProblem>> = {};

  const bankName = text('bankName', 80);
  const bankAccountName = text('bankAccountName', 80);
  const bankAccountNumber = text('bankAccountNumber', 40).replace(/\s/g, '');
  const bankNote = typeof input.bankNote === 'string' ? input.bankNote.trim().slice(0, 301) : '';
  if (bankName.length > 80) fieldErrors.bankName = 'too_long';
  if (bankAccountName.length > 80) fieldErrors.bankAccountName = 'too_long';
  if (bankAccountNumber.length > 40) fieldErrors.bankAccountNumber = 'too_long';
  else if (bankAccountNumber && !/^[0-9A-Za-z-]{4,40}$/.test(bankAccountNumber)) fieldErrors.bankAccountNumber = 'invalid';
  if (bankNote.length > 300) fieldErrors.bankNote = 'too_long';
  const bankParts = [bankName, bankAccountName, bankAccountNumber];
  if (bankParts.some(Boolean) && !bankParts.every(Boolean)) {
    for (const [field, value] of [
      ['bankName', bankName],
      ['bankAccountName', bankAccountName],
      ['bankAccountNumber', bankAccountNumber],
    ] as const) {
      if (!value) fieldErrors[field] ??= 'partial_bank';
    }
  }

  const codMaxText = typeof input.codMax === 'string' ? input.codMax : '';
  const codMax = parseEtbInput(codMaxText);
  if (!codMaxText.trim()) fieldErrors.codMax = 'required';
  else if (codMax === null || codMax === 0) fieldErrors.codMax = 'invalid';

  const chapaWindow = minutes(input.chapaWindow);
  const bankWindow = minutes(input.bankWindow);
  const codConfirmWindow = minutes(input.codConfirmWindow);
  if (chapaWindow === null) fieldErrors.chapaWindow = 'invalid';
  if (bankWindow === null) fieldErrors.bankWindow = 'invalid';
  if (codConfirmWindow === null) fieldErrors.codConfirmWindow = 'invalid';
  if (Object.keys(fieldErrors).length > 0 || codMax === null || chapaWindow === null || bankWindow === null || codConfirmWindow === null) {
    return { status: 'invalid', fieldErrors };
  }

  const next: PaymentSettings = {
    bankName,
    bankAccountName,
    bankAccountNumber,
    bankNote,
    codEnabled: input.codEnabled === 'on' || input.codEnabled === true,
    codMaxSantim: codMax,
    codNewCustomerConfirmation: input.codNewCustomerConfirmation === 'on' || input.codNewCustomerConfirmation === true,
    chapaWindowMinutes: chapaWindow,
    bankWindowMinutes: bankWindow,
    codConfirmWindowMinutes: codConfirmWindow,
  };
  const now = context.now ?? new Date();
  await getDb().transaction(async (tx) => {
    const before = await loadPaymentSettings(tx);
    await tx
      .insert(paymentSettings)
      .values({ id: 1, ...next, updatedBy: admin.id, updatedAt: now })
      .onConflictDoUpdate({ target: paymentSettings.id, set: { ...next, updatedBy: admin.id, updatedAt: now } });
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'payment_settings.updated',
        entityType: 'payment_settings',
        entityId: '1',
        before,
        after: next,
      },
    ]);
  });
  return { status: 'done' };
}
