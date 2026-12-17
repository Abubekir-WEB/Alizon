import 'server-only';
import { and, asc, count, desc, eq, gte, ilike, inArray, like, lt, or, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { releaseOrders } from '@/db/order-release';
import { adminUsers, auditLog, bankTransferPayments, orderItems, orders, payments, paymentVerifications } from '@/db/schema';
import { addDays, type LocalDate, localDate, localEndMinute, localMinuteOfDay, localTimeToUtc } from '@/lib/addis-time';
import { parseEtbInput } from '@/lib/money';
import { normalizeOrderNumber } from '@/lib/order-number';
import {
  canCancelOrder,
  canChangeStatusFor,
  canMarkPaid,
  isOrderStatus,
  nextStatusesFor,
  type OrderPaymentMethod,
  type OrderStatus,
  PLACE_HOLDING_STATUSES,
} from '@/lib/order-status';
import type { PaymentStatus, ReviewReason } from '@/lib/payments';
import type { SizeUnit } from '@/lib/units';
import { writeAudit } from '../audit';
import { slotHasNoRoom } from '../delivery';
import { type Admin, type AdminContext, adminActor, authorize } from './auth';
import { can } from './permissions';
import { queueOrderNotifications, sendSoon } from '../notifications/outbox';

// Orders in the admin (Milestone 4): the list with filters and search, one
// order with its history, status changes, "Mark bank transfer as paid" and
// "Cancel order", and the day's deliveries for the rider. Every function
// checks the admin's role first (authorize()); every change locks the order's
// row, checks the allowed transitions (src/lib/order-status.ts) and writes the
// audit log in the same transaction. Results are plain, serializable objects.

const PAGE_SIZE = 20;

/** Orders still being worked on: the list's default. */
export const OPEN_STATUSES: readonly OrderStatus[] = [
  'pending_payment',
  'awaiting_delivery_payment',
  'paid',
  'packing',
  'out_for_delivery',
];

/**
 * Orders the rider takes out on their day (unpaid ones never leave the shop;
 * a cash order does, to be paid at the door).
 */
const DELIVERY_STATUSES: readonly OrderStatus[] = [
  'awaiting_delivery_payment',
  'paid',
  'packing',
  'out_for_delivery',
  'delivered',
];

export type OrderListFilter = {
  /** One status, 'open' (the default) or 'all'. */
  status: OrderStatus | 'open' | 'all';
  /** Delivery day (Addis Ababa), or null for any. */
  day: LocalDate | null;
  /** Order number, phone digits or part of the customer's name. */
  q: string;
  page: number;
};

export type AdminOrderDelivery = {
  /** English area name, as saved with the order. */
  zoneName: string;
  startsAt: string;
  endsAt: string;
  date: LocalDate;
  startMinute: number;
  endMinute: number;
};

export type AdminOrderRow = {
  number: string;
  status: OrderStatus;
  customerName: string;
  /** International form, +2519XXXXXXXX: admins call the customer. */
  customerPhone: string;
  totalSantim: number;
  paymentMethod: OrderPaymentMethod;
  /** ISO 8601. */
  placedAt: string;
  delivery: AdminOrderDelivery | null;
};

export type OrderList = { filter: OrderListFilter; orders: AdminOrderRow[]; total: number; pageCount: number };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function isLocalDate(value: string): value is LocalDate {
  if (!DATE_PATTERN.test(value)) return false;
  try {
    return localDate(localTimeToUtc(value, 12 * 60)) === value;
  } catch {
    return false;
  }
}

/** The list's filters from whatever the address said: anything odd becomes the default. */
export function parseOrderListFilter(input: { status?: unknown; day?: unknown; q?: unknown; page?: unknown }): OrderListFilter {
  const status = input.status === 'all' || isOrderStatus(input.status) ? input.status : 'open';
  const day = typeof input.day === 'string' && isLocalDate(input.day) ? input.day : null;
  const q = typeof input.q === 'string' ? input.q.trim().slice(0, 60) : '';
  const page = Math.min(Math.max(Number.parseInt(String(input.page ?? '1'), 10) || 1, 1), 1000);
  return { status, day, q, page };
}

/** `%` and `_` typed by the admin are letters, not wildcards. */
function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** What the search box matches: an order number, phone digits, or a name. */
function searchCondition(q: string): SQL | undefined {
  if (!q) return undefined;
  const number = normalizeOrderNumber(q);
  const digits = q.replace(/[\s\-+().]/g, '');
  const conditions: SQL[] = [ilike(orders.customerName, `%${escapeLike(q)}%`)];
  if (number) conditions.push(eq(orders.number, number));
  if (/^\d{4,}$/.test(digits)) {
    // "0911 23…", "251911…" and "911…" all find +251911…
    const local = digits.replace(/^(?:00)?251/, '').replace(/^0/, '');
    if (local) conditions.push(like(orders.customerPhone, `%${escapeLike(local)}%`));
  }
  return or(...conditions);
}

function deliveryOf(order: {
  deliveryZoneNameEn: string | null;
  deliveryStartsAt: Date | null;
  deliveryEndsAt: Date | null;
}): AdminOrderDelivery | null {
  if (!order.deliveryZoneNameEn || !order.deliveryStartsAt || !order.deliveryEndsAt) return null;
  return {
    zoneName: order.deliveryZoneNameEn,
    startsAt: order.deliveryStartsAt.toISOString(),
    endsAt: order.deliveryEndsAt.toISOString(),
    date: localDate(order.deliveryStartsAt),
    startMinute: localMinuteOfDay(order.deliveryStartsAt),
    endMinute: localEndMinute(order.deliveryStartsAt, order.deliveryEndsAt),
  };
}

const rowColumns = {
  number: orders.number,
  status: orders.status,
  customerName: orders.customerName,
  customerPhone: orders.customerPhone,
  totalSantim: orders.totalSantim,
  paymentMethod: orders.paymentMethod,
  createdAt: orders.createdAt,
  deliveryZoneNameEn: orders.deliveryZoneNameEn,
  deliveryStartsAt: orders.deliveryStartsAt,
  deliveryEndsAt: orders.deliveryEndsAt,
};

function toRow(row: {
  number: string;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  totalSantim: number;
  paymentMethod: OrderPaymentMethod;
  createdAt: Date;
  deliveryZoneNameEn: string | null;
  deliveryStartsAt: Date | null;
  deliveryEndsAt: Date | null;
}): AdminOrderRow {
  return {
    number: row.number,
    status: row.status,
    customerName: row.customerName,
    customerPhone: row.customerPhone,
    totalSantim: row.totalSantim,
    paymentMethod: row.paymentMethod,
    placedAt: row.createdAt.toISOString(),
    delivery: deliveryOf(row),
  };
}

/** The order list, newest first, PAGE_SIZE at a time. */
export async function listOrders(input: Parameters<typeof parseOrderListFilter>[0], context: AdminContext): Promise<OrderList> {
  await authorize(context, 'orders.view');
  const filter = parseOrderListFilter(input);
  const conditions: (SQL | undefined)[] = [
    filter.status === 'open'
      ? inArray(orders.status, [...OPEN_STATUSES])
      : filter.status === 'all'
        ? undefined
        : eq(orders.status, filter.status),
    searchCondition(filter.q),
  ];
  if (filter.day) {
    conditions.push(
      gte(orders.deliveryStartsAt, localTimeToUtc(filter.day, 0)),
      lt(orders.deliveryStartsAt, localTimeToUtc(addDays(filter.day, 1), 0)),
    );
  }
  const where = and(...conditions);
  const db = getDb();
  const [{ total }] = await db.select({ total: count() }).from(orders).where(where);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(filter.page, pageCount);
  const rows = await db
    .select(rowColumns)
    .from(orders)
    .where(where)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);
  return { filter: { ...filter, page }, orders: rows.map(toRow), total, pageCount };
}

export type OrderHistoryEntry = {
  at: string;
  action: string;
  actorType: 'customer' | 'admin' | 'system';
  /** The admin's name; null for the customer and the system. */
  actorName: string | null;
  /** The status after this change, when it changed one. */
  status: OrderStatus | null;
  /** A cancellation's reason. */
  reason: string | null;
};

export type AdminOrder = AdminOrderRow & {
  locale: 'am' | 'om' | 'en';
  /** "Usually buys": the products most bought with this order's phone in the last 6 months (paid and later). */
  usuallyBuys: { productId: number; name: string; quantity: number }[];
  deliveryAddress: string;
  deliveryLandmark: string;
  notes: string | null;
  items: {
    productId: number;
    /** English name, as saved with the order. */
    name: string;
    /** The name the customer saw (their language). */
    customerName: string;
    sizeValue: number;
    sizeUnit: SizeUnit;
    unitPriceSantim: number;
    quantity: number;
    lineTotalSantim: number;
    /** If it runs out: the customer wants something similar (true) or a refund (false). */
    replaceIfOut: boolean;
  }[];
  subtotalSantim: number;
  deliveryFeeSantim: number;
  /** When an unpaid order stops holding its place and stock (ISO 8601), or null. */
  expiresAt: string | null;
  payment: {
    amountSantim: number;
    bankReference: string;
    note: string | null;
    confirmedAt: string;
    confirmedBy: string;
  } | null;
  /** Cancelled after a confirmed payment: the customer is owed their money back. */
  refundDue: boolean;
  /** Every payment attempt of the order (Milestone 5), newest first, with Chapa's recent answers. */
  payments: AdminPayment[];
  history: OrderHistoryEntry[];
  /** What this admin may do to the order now. */
  actions: {
    nextStatuses: OrderStatus[];
    markPaid: boolean;
    cancel: boolean;
    /** Ask Chapa again about this order's online payment. */
    reverify: boolean;
    /** A cash order of a new customer that staff still have to phone. */
    confirmCod: boolean;
    /** A cash order out for delivery: "Delivered, cash collected". */
    collectCash: boolean;
  };
};

export type AdminPayment = {
  id: number;
  method: OrderPaymentMethod;
  status: PaymentStatus;
  amountSantim: number;
  merchantReference: string | null;
  providerReference: string | null;
  providerStatus: string | null;
  reviewReason: ReviewReason | null;
  /** What Chapa last reported (santim, currency), when it was asked. */
  reported: { amountSantim: number | null; currency: string | null } | null;
  createdAt: string;
  paidAt: string | null;
  lastVerifiedAt: string | null;
  codNeedsConfirmation: boolean;
  codConfirmedAt: string | null;
  verifications: { at: string; source: string; providerStatus: string | null; outcome: string; detail: string | null }[];
};

function statusOf(value: unknown): OrderStatus | null {
  if (value && typeof value === 'object' && 'status' in value && isOrderStatus(value.status)) return value.status;
  return null;
}

function reasonOf(value: unknown): string | null {
  if (value && typeof value === 'object' && 'reason' in value && typeof value.reason === 'string') return value.reason;
  return null;
}

function allowedActions(
  admin: Admin,
  status: OrderStatus,
  paymentMethod: OrderPaymentMethod,
  attempts: Pick<AdminPayment, 'status' | 'codNeedsConfirmation' | 'codConfirmedAt'>[],
) {
  const markPaid = can(admin.role, 'orders.markPaid');
  const hasOpenAttempt = attempts.some((attempt) => attempt.status !== 'paid' && attempt.status !== 'resolved');
  return {
    nextStatuses: can(admin.role, 'orders.update') ? nextStatusesFor(status, paymentMethod) : [],
    markPaid: markPaid && paymentMethod === 'bank_transfer' && canMarkPaid(status),
    cancel: can(admin.role, 'orders.cancel') && canCancelOrder(status, paymentMethod),
    reverify: markPaid && paymentMethod === 'chapa' && hasOpenAttempt,
    confirmCod:
      markPaid &&
      paymentMethod === 'cash_on_delivery' &&
      status === 'awaiting_delivery_payment' &&
      attempts.some((attempt) => attempt.codNeedsConfirmation && !attempt.codConfirmedAt),
    collectCash: markPaid && paymentMethod === 'cash_on_delivery' && status === 'out_for_delivery',
  };
}

/** The order's payment attempts for the admin page, with each one's last Chapa answers. */
async function loadAdminPayments(orderId: number): Promise<AdminPayment[]> {
  const db = getDb();
  const rows = await db.select().from(payments).where(eq(payments.orderId, orderId)).orderBy(desc(payments.id));
  if (rows.length === 0) return [];
  const checks = await db
    .select()
    .from(paymentVerifications)
    .where(inArray(paymentVerifications.paymentId, rows.map((row) => row.id)))
    .orderBy(desc(paymentVerifications.createdAt), desc(paymentVerifications.id))
    .limit(60);
  return rows.map((row) => {
    const stored = row.verification && typeof row.verification === 'object' ? (row.verification as Record<string, unknown>) : null;
    return {
      id: row.id,
      method: row.method,
      status: row.status,
      amountSantim: row.amountSantim,
      merchantReference: row.merchantReference,
      providerReference: row.providerReference,
      providerStatus: row.providerStatus,
      reviewReason: row.reviewReason,
      reported: stored
        ? {
            amountSantim: typeof stored.amountSantim === 'number' ? stored.amountSantim : null,
            currency: typeof stored.currency === 'string' ? stored.currency : null,
          }
        : null,
      createdAt: row.createdAt.toISOString(),
      paidAt: row.paidAt?.toISOString() ?? null,
      lastVerifiedAt: row.lastVerifiedAt?.toISOString() ?? null,
      codNeedsConfirmation: row.codNeedsConfirmation,
      codConfirmedAt: row.codConfirmedAt?.toISOString() ?? null,
      verifications: checks
        .filter((check) => check.paymentId === row.id)
        .slice(0, 8)
        .map((check) => ({
          at: check.createdAt.toISOString(),
          source: check.source,
          providerStatus: check.providerStatus,
          outcome: check.outcome,
          detail: check.detail,
        })),
    };
  });
}

/** One order with its items, payment and history, or null when there is no such order. */
export async function getAdminOrder(input: { number: unknown }, context: AdminContext): Promise<AdminOrder | null> {
  const admin = await authorize(context, 'orders.view');
  const number = normalizeOrderNumber(typeof input.number === 'string' ? input.number.slice(0, 40) : '');
  if (!number) return null;
  const db = getDb();
  const [order] = await db.select().from(orders).where(eq(orders.number, number)).limit(1);
  if (!order) return null;

  const [items, [payment], history, attempts, usuallyBuys] = await Promise.all([
    db
      .select({
        productId: orderItems.productId,
        name: orderItems.productNameEn,
        customerName: orderItems.productName,
        sizeValue: orderItems.sizeValue,
        sizeUnit: orderItems.sizeUnit,
        unitPriceSantim: orderItems.unitPriceSantim,
        quantity: orderItems.quantity,
        lineTotalSantim: orderItems.lineTotalSantim,
        replaceIfOut: orderItems.replaceIfOut,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id))
      .orderBy(asc(orderItems.productNameEn), asc(orderItems.productId)),
    db
      .select({
        amountSantim: bankTransferPayments.amountSantim,
        bankReference: bankTransferPayments.bankReference,
        note: bankTransferPayments.note,
        confirmedAt: bankTransferPayments.confirmedAt,
        confirmedBy: adminUsers.name,
      })
      .from(bankTransferPayments)
      .innerJoin(adminUsers, eq(adminUsers.id, bankTransferPayments.confirmedBy))
      .where(eq(bankTransferPayments.orderId, order.id)),
    db
      .select({
        at: auditLog.occurredAt,
        action: auditLog.action,
        actorType: auditLog.actorType,
        actorName: adminUsers.name,
        after: auditLog.after,
      })
      .from(auditLog)
      .leftJoin(
        adminUsers,
        and(eq(auditLog.actorType, 'admin'), sql`${auditLog.actorId} = ${adminUsers.id}::text`),
      )
      .where(and(eq(auditLog.entityType, 'order'), eq(auditLog.entityId, order.number)))
      .orderBy(asc(auditLog.occurredAt), asc(auditLog.id)),
    loadAdminPayments(order.id),
    loadUsuallyBuys(order.customerPhone, context.now ?? new Date()),
  ]);

  return {
    ...toRow(order),
    locale: order.locale,
    deliveryAddress: order.deliveryAddress,
    deliveryLandmark: order.deliveryLandmark,
    notes: order.notes,
    items,
    subtotalSantim: order.subtotalSantim,
    deliveryFeeSantim: order.deliveryFeeSantim,
    expiresAt: order.expiresAt?.toISOString() ?? null,
    payment: payment ? { ...payment, confirmedAt: payment.confirmedAt.toISOString() } : null,
    // Money was received (a bank transfer, or Chapa) and the order was cancelled; cash is never taken before delivery.
    refundDue:
      order.status === 'cancelled' &&
      (payment !== undefined || attempts.some((attempt) => attempt.status === 'paid' && attempt.method !== 'cash_on_delivery')),
    payments: attempts,
    history: history.map((entry) => ({
      at: entry.at.toISOString(),
      action: entry.action,
      actorType: entry.actorType,
      actorName: entry.actorName,
      status: entry.action === 'order.created' ? 'pending_payment' : statusOf(entry.after),
      reason: reasonOf(entry.after),
    })),
    actions: allowedActions(admin, order.status, order.paymentMethod, attempts),
    usuallyBuys,
  };
}

const USUALLY_BUYS_DAYS = 183;
const USUALLY_BUYS_COUNT = 5;

/** The products most bought (packs) with this phone in the last 6 months, in paid and later orders. */
async function loadUsuallyBuys(phone: string, now: Date) {
  const since = new Date(now.getTime() - USUALLY_BUYS_DAYS * 24 * 60 * 60 * 1000);
  const packs = sql<number>`sum(${orderItems.quantity})::int`;
  return getDb()
    .select({ productId: orderItems.productId, name: sql<string>`max(${orderItems.productNameEn})`, quantity: packs })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(
      and(
        eq(orders.customerPhone, phone),
        inArray(orders.status, [...PLACE_HOLDING_STATUSES]),
        gte(orders.createdAt, since),
      ),
    )
    .groupBy(orderItems.productId)
    .orderBy(desc(packs), orderItems.productId)
    .limit(USUALLY_BUYS_COUNT);
}

/** Why a change was refused; `current` is the order's status now. */
export type OrderChangeResult =
  | { status: 'done'; orderStatus: OrderStatus }
  | { status: 'not_found' }
  /** Someone else changed the order since the page was opened, or the change isn't allowed from here. */
  | { status: 'not_allowed'; orderStatus: OrderStatus }
  | { status: 'invalid'; fieldErrors: Partial<Record<'amount' | 'reference' | 'note' | 'reason', OrderFieldProblem>> }
  | { status: 'amount_mismatch'; totalSantim: number }
  | { status: 'reference_used' }
  /** A new customer's cash order must be phoned and confirmed before it is packed. */
  | { status: 'cod_not_confirmed' }
  /** The order's payment time passed and its delivery time has no room left. */
  | { status: 'slot_full' };

export type OrderFieldProblem = 'required' | 'too_short' | 'too_long' | 'amount_invalid';

export const numberInput = z.string().max(40).transform((value) => normalizeOrderNumber(value));
const statusInput = z.string().refine(isOrderStatus);

export type LockedOrder = typeof orders.$inferSelect;

/**
 * Locks the order's row for the rest of the transaction and checks that it is
 * still in the status the admin saw (`from`), so a second tap or a second
 * admin can't apply a change twice.
 */
export async function lockOrder(
  tx: Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0],
  number: string,
): Promise<LockedOrder | undefined> {
  const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update');
  return order;
}

/** Moves an order on: packing, out for delivery, delivered (or back to packing). */
export async function changeOrderStatus(
  input: { number: unknown; from: unknown; to: unknown },
  context: AdminContext,
): Promise<OrderChangeResult> {
  const admin = await authorize(context, 'orders.update');
  const parsed = z.object({ number: numberInput, from: statusInput, to: statusInput }).safeParse(input);
  if (!parsed.success || !parsed.data.number) return { status: 'not_found' };
  const { number } = parsed.data;
  const from = parsed.data.from as OrderStatus;
  const to = parsed.data.to as OrderStatus;
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number);
    if (!order) return { status: 'not_found' } as const;
    if (order.status !== from || !canChangeStatusFor(order.status, to, order.paymentMethod)) {
      return { status: 'not_allowed', orderStatus: order.status } as const;
    }
    // A new customer's cash order is packed only after staff confirmed it by phone.
    if (order.paymentMethod === 'cash_on_delivery' && order.status === 'awaiting_delivery_payment') {
      const [cash] = await tx.select().from(payments).where(eq(payments.orderId, order.id)).for('update');
      if (cash?.codNeedsConfirmation && !cash.codConfirmedAt) return { status: 'cod_not_confirmed' } as const;
    }
    await tx.update(orders).set({ status: to, updatedAt: context.now ?? new Date() }).where(eq(orders.id, order.id));
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'order.status_changed',
        entityType: 'order',
        entityId: order.number,
        before: { status: order.status },
        after: { status: to },
      },
    ]);
    await queueOrderNotifications(tx, { orderId: order.id, from: order.status, to });
    return { status: 'done', orderStatus: to } as const;
  });
}

/** A bank reference as stored: no spaces, capitals ("ft 24 123abc" -> "FT24123ABC"). */
export function normalizeBankReference(text: string): string {
  return text.replace(/\s/g, '').toUpperCase();
}

const NOTE_MAX = 500;

/**
 * "Mark bank transfer as paid" (CLAUDE.md "Payments and order status"): an
 * admin saw the money arrive. The amount must be the order's total and the
 * bank's reference can pay only one order. The payment row (who, when,
 * reference, amount) and the status change are saved together, once: the
 * order's row is locked and must still wait for payment, and the payment's
 * primary key is the order. An order past its payment time (not expired yet)
 * is accepted only while its delivery time still has room.
 */
export async function markBankTransferPaid(
  input: { number: unknown; amount: unknown; reference: unknown; note: unknown },
  context: AdminContext,
): Promise<OrderChangeResult> {
  const admin = await authorize(context, 'orders.markPaid');
  const parsed = z
    .object({
      number: numberInput,
      amount: z.string().max(40),
      reference: z.string().max(200),
      note: z.string().max(2000),
    })
    .safeParse(input);
  if (!parsed.success || !parsed.data.number) return { status: 'not_found' };
  const { number } = parsed.data;
  const amountSantim = parseEtbInput(parsed.data.amount);
  const reference = normalizeBankReference(parsed.data.reference);
  const note = parsed.data.note.trim();
  const fieldErrors: Extract<OrderChangeResult, { status: 'invalid' }>['fieldErrors'] = {};
  if (!parsed.data.amount.trim()) fieldErrors.amount = 'required';
  else if (amountSantim === null || amountSantim === 0) fieldErrors.amount = 'amount_invalid';
  if (!reference) fieldErrors.reference = 'required';
  else if (reference.length < 3) fieldErrors.reference = 'too_short';
  else if (reference.length > 64) fieldErrors.reference = 'too_long';
  if (note.length > NOTE_MAX) fieldErrors.note = 'too_long';
  if (Object.keys(fieldErrors).length > 0 || amountSantim === null) return { status: 'invalid', fieldErrors };

  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number);
    if (!order) return { status: 'not_found' } as const;
    if (order.paymentMethod !== 'bank_transfer' || !canMarkPaid(order.status)) {
      return { status: 'not_allowed', orderStatus: order.status } as const;
    }
    if (amountSantim !== order.totalSantim) return { status: 'amount_mismatch', totalSantim: order.totalSantim } as const;
    const [used] = await tx
      .select({ orderId: bankTransferPayments.orderId })
      .from(bankTransferPayments)
      .where(eq(bankTransferPayments.bankReference, reference))
      .limit(1);
    if (used) return { status: 'reference_used' } as const;

    // Past its payment time, the order no longer holds its delivery place
    // (holdsSlotPlace): take one again, if there is room, the way checkout does.
    if (
      order.deliverySlotId !== null &&
      order.expiresAt !== null &&
      order.expiresAt.getTime() <= now.getTime() &&
      (await slotHasNoRoom(tx, order.deliverySlotId, now))
    ) {
      return { status: 'slot_full' } as const;
    }

    await tx.insert(bankTransferPayments).values({
      orderId: order.id,
      amountSantim,
      bankReference: reference,
      note: note || null,
      confirmedBy: admin.id,
      confirmedAt: now,
    });
    await tx.update(orders).set({ status: 'paid', updatedAt: now }).where(eq(orders.id, order.id));
    await queueOrderNotifications(tx, { orderId: order.id, from: order.status, to: 'paid' });
    // The order's payment row (Milestone 5) ends here too.
    const [bankPayment] = await tx
      .update(payments)
      .set({ status: 'paid', paidAt: now })
      .where(and(eq(payments.orderId, order.id), eq(payments.method, 'bank_transfer')))
      .returning({ id: payments.id });
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'order.paid',
        entityType: 'order',
        entityId: order.number,
        before: { status: order.status },
        after: { status: 'paid', method: 'bank_transfer', amountSantim, bankReference: reference },
      },
      ...(bankPayment
        ? [
            {
              ...adminActor(admin),
              action: 'payment.paid',
              entityType: 'payment',
              entityId: String(bankPayment.id),
              before: { status: 'pending' },
              after: { status: 'paid', amountSantim, bankReference: reference },
            },
          ]
        : []),
    ]);
    return { status: 'done', orderStatus: 'paid' } as const;
  });
}

const REASON_MIN = 3;

/**
 * Cancels an order that hasn't left the shop, with a reason: the packs it
 * took go back into stock and its delivery place is free, in the same
 * transaction (releaseOrders). A paid order then shows that a refund is due.
 */
export async function cancelOrder(
  input: { number: unknown; from: unknown; reason: unknown },
  context: AdminContext,
): Promise<OrderChangeResult> {
  const admin = await authorize(context, 'orders.cancel');
  const parsed = z.object({ number: numberInput, from: statusInput, reason: z.string().max(2000) }).safeParse(input);
  if (!parsed.success || !parsed.data.number) return { status: 'not_found' };
  const reason = parsed.data.reason.trim().replace(/\s+/g, ' ');
  if (!reason) return { status: 'invalid', fieldErrors: { reason: 'required' } };
  if (reason.length < REASON_MIN) return { status: 'invalid', fieldErrors: { reason: 'too_short' } };
  if (reason.length > NOTE_MAX) return { status: 'invalid', fieldErrors: { reason: 'too_long' } };
  const { number } = parsed.data;
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number);
    if (!order) return { status: 'not_found' } as const;
    if (order.status !== parsed.data.from || !canCancelOrder(order.status, order.paymentMethod)) {
      return { status: 'not_allowed', orderStatus: order.status } as const;
    }
    await releaseOrders(
      tx,
      [
        {
          id: order.id,
          number: order.number,
          status: order.status as 'pending_payment' | 'awaiting_delivery_payment' | 'paid' | 'packing' | 'out_for_delivery',
        },
      ],
      { to: 'cancelled', actor: adminActor(admin), reason },
    );
    sendSoon(order.id);
    return { status: 'done', orderStatus: 'cancelled' } as const;
  });
}

export type DeliveryRun = {
  day: LocalDate;
  orders: (AdminOrderRow & { deliveryAddress: string; deliveryLandmark: string; notes: string | null; itemCount: number })[];
};

/**
 * The rider's list for one Addis Ababa day: paid orders (also packed, on
 * their way and delivered) by delivery time, then area. Unpaid orders stay off it.
 */
export async function listDeliveries(input: { day?: unknown }, context: AdminContext): Promise<DeliveryRun> {
  await authorize(context, 'orders.view');
  const now = context.now ?? new Date();
  const day = typeof input.day === 'string' && isLocalDate(input.day) ? input.day : localDate(now);
  const db = getDb();
  const rows = await db
    .select({
      ...rowColumns,
      id: orders.id,
      deliveryAddress: orders.deliveryAddress,
      deliveryLandmark: orders.deliveryLandmark,
      notes: orders.notes,
    })
    .from(orders)
    .where(
      and(
        inArray(orders.status, [...DELIVERY_STATUSES]),
        gte(orders.deliveryStartsAt, localTimeToUtc(day, 0)),
        lt(orders.deliveryStartsAt, localTimeToUtc(addDays(day, 1), 0)),
      ),
    )
    .orderBy(asc(orders.deliveryStartsAt), asc(orders.deliveryZoneNameEn), asc(orders.createdAt));
  const counts =
    rows.length === 0
      ? []
      : await db
          .select({ orderId: orderItems.orderId, packs: sql<number>`sum(${orderItems.quantity})::int` })
          .from(orderItems)
          .where(inArray(orderItems.orderId, rows.map((row) => row.id)))
          .groupBy(orderItems.orderId);
  const packsById = new Map(counts.map((row) => [row.orderId, row.packs]));
  return {
    day,
    orders: rows.map((row) => ({
      ...toRow(row),
      deliveryAddress: row.deliveryAddress,
      deliveryLandmark: row.deliveryLandmark,
      notes: row.notes,
      itemCount: packsById.get(row.id) ?? 0,
    })),
  };
}
