import 'server-only';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { retryOnConnectionError } from '@/db/connection-error';
import { deliverySlots, orders, paymentVerifications, payments } from '@/db/schema';
import {
  isMerchantReference,
  type Judgement,
  judgeVerification,
  type PaymentStatus,
  type ReviewReason,
  type StoredVerification,
  type VerifiedPayment,
} from '@/lib/payments';
import { type AuditEntry, type Tx, writeAudit } from '../audit';
import { placesTakenSql } from '../delivery';
import { logError } from '../log-error';
import { type ChapaApi, ChapaError, chapaApi } from './chapa';

// Verifying a Chapa payment and, only when Chapa confirms it, applying it to
// the order (CLAUDE.md "Payments and order status"). Chapa is asked first
// (outside any transaction); then one transaction locks the order and the
// payment, judges the answer again with the data as it is now
// (judgeVerification) and saves. Two verifies at once (return page and
// webhook, a double tap) take turns on the locks: the second finds the
// payment paid and changes nothing. Nothing here reads the browser's redirect
// or a webhook's own fields to decide: only Chapa's verify answer counts.

export type VerifySource = 'return' | 'callback' | 'webhook' | 'admin' | 'sweep' | 'start';

export type VerifyActor = { actorType: 'admin'; actorId: string } | { actorType: 'system'; actorId: null };

export type VerifyOutcome =
  /** Paid now, or already. */
  | { status: 'paid'; orderNumber: string }
  | { status: 'pending'; orderNumber: string }
  | { status: 'failed'; orderNumber: string }
  /** Chapa says paid but we did not apply it: an admin looks at it. */
  | { status: 'review'; orderNumber: string; reason: ReviewReason }
  /** Chapa has no payment with this reference (yet). */
  | { status: 'not_found'; orderNumber: string }
  /** Chapa could not be reached or answered oddly; nothing changed. */
  | { status: 'error'; orderNumber: string }
  /** Asked again within a few seconds: the answer is what we know. */
  | { status: 'throttled'; orderNumber: string; payment: PaymentStatus }
  /** No payment with this reference is ours. */
  | { status: 'unknown_payment' };

export type VerifyContext = {
  source: VerifySource;
  /** Who asked, for the audit log; the system when Chapa's webhook, the return page or the sweep did. */
  actor?: VerifyActor;
  chapa?: ChapaApi;
  now?: Date;
};

const SYSTEM: VerifyActor = { actorType: 'system', actorId: null };

/** Asking Chapa about one payment at most this often for the customer's own taps (return, callback). */
const THROTTLE_MS = 3_000;
const THROTTLED_SOURCES: readonly VerifySource[] = ['return', 'callback'];

function pickStored(stored: StoredVerification): StoredVerification {
  return {
    status: stored.status,
    chapaReference: stored.chapaReference,
    merchantReference: stored.merchantReference,
    amountSantim: stored.amountSantim,
    currency: stored.currency,
    paymentMethod: stored.paymentMethod,
    processorReference: stored.processorReference,
    serviceFeeSantim: stored.serviceFeeSantim,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}

async function slotIsFull(tx: Tx, slotId: number, now: Date): Promise<boolean> {
  // The slot row is locked first (as checkout does), so the count sees every order saved before.
  const [slot] = await tx
    .select({ capacity: deliverySlots.capacity })
    .from(deliverySlots)
    .where(eq(deliverySlots.id, slotId))
    .for('update');
  const taken = await tx.execute<{ places_taken: number }>(sql`SELECT ${placesTakenSql(slotId, now)} AS places_taken`);
  return !slot || Number(taken.rows[0]?.places_taken ?? 0) >= slot.capacity;
}

async function recordFailure(paymentId: number, source: VerifySource, error: unknown, now: Date): Promise<void> {
  const chapaError = error instanceof ChapaError ? error : null;
  await getDb().insert(paymentVerifications).values({
    paymentId,
    source,
    httpStatus: chapaError?.httpStatus ?? null,
    providerStatus: null,
    outcome: 'error',
    detail: chapaError ? [chapaError.kind, chapaError.code].filter(Boolean).join(' ') : 'unexpected',
    createdAt: now,
  });
  await getDb().update(payments).set({ lastVerifiedAt: now }).where(eq(payments.id, paymentId));
}

/**
 * Asks Chapa about the payment attempt with this merchant reference and
 * applies the answer. Safe to call any number of times and from several
 * places at once (return page, callback, webhook, admin button, sweep job).
 */
export async function verifyChapaPayment(
  input: { merchantReference: unknown },
  context: VerifyContext,
): Promise<VerifyOutcome> {
  const reference = input.merchantReference;
  if (!isMerchantReference(reference)) return { status: 'unknown_payment' };
  const now = context.now ?? new Date();
  const chapa = context.chapa ?? chapaApi;
  const actor = context.actor ?? SYSTEM;
  const db = getDb();

  const [known] = await retryOnConnectionError(
    () =>
      db
        .select({
          id: payments.id,
          status: payments.status,
          method: payments.method,
          lastVerifiedAt: payments.lastVerifiedAt,
          orderNumber: orders.number,
        })
        .from(payments)
        .innerJoin(orders, eq(orders.id, payments.orderId))
        .where(eq(payments.merchantReference, reference))
        .limit(1),
    (error) => logError('verifyChapaPayment, trying once more', error),
  );
  if (!known || known.method !== 'chapa') return { status: 'unknown_payment' };
  const orderNumber = known.orderNumber;
  if (known.status === 'paid' || known.status === 'resolved') return { status: 'paid', orderNumber };
  if (
    THROTTLED_SOURCES.includes(context.source) &&
    known.lastVerifiedAt &&
    now.getTime() - known.lastVerifiedAt.getTime() < THROTTLE_MS
  ) {
    return { status: 'throttled', orderNumber, payment: known.status };
  }

  let answer: Awaited<ReturnType<ChapaApi['verify']>>;
  try {
    answer = await chapa.verify(reference);
  } catch (error) {
    logError('verifyChapaPayment, Chapa', error);
    await recordFailure(known.id, context.source, error, now);
    return { status: 'error', orderNumber };
  }

  if (answer.kind === 'not_found') {
    await db.insert(paymentVerifications).values({
      paymentId: known.id,
      source: context.source,
      httpStatus: answer.httpStatus,
      providerStatus: null,
      outcome: 'pending',
      detail: 'not_found',
      createdAt: now,
    });
    await db.update(payments).set({ lastVerifiedAt: now }).where(eq(payments.id, known.id));
    return { status: 'not_found', orderNumber };
  }

  return retryOnConnectionError(
    () => applyVerified({ paymentId: known.id, source: context.source, actor, answer, now }),
    (error) => logError('applyVerified, trying once more', error),
  );
}

async function applyVerified(input: {
  paymentId: number;
  source: VerifySource;
  actor: VerifyActor;
  answer: Extract<Awaited<ReturnType<ChapaApi['verify']>>, { kind: 'found' }>;
  now: Date;
}): Promise<VerifyOutcome> {
  const { paymentId, source, actor, answer, now } = input;
  const verified: VerifiedPayment = answer.verified;
  const stored = pickStored(answer.stored);

  return getDb().transaction(async (tx) => {
    // Order first, then its payment: every function that changes both locks them in this order.
    const [link] = await tx.select({ orderId: payments.orderId }).from(payments).where(eq(payments.id, paymentId));
    const [order] = await tx.select().from(orders).where(eq(orders.id, link.orderId)).for('update');
    const [payment] = await tx.select().from(payments).where(eq(payments.id, paymentId)).for('update');

    const history = async (outcome: string, detail: string | null = null) => {
      await tx.insert(paymentVerifications).values({
        paymentId,
        source,
        httpStatus: answer.httpStatus,
        providerStatus: verified.status,
        outcome,
        detail,
        createdAt: now,
      });
    };

    if (payment.status === 'paid' || payment.status === 'resolved') {
      await history('already_paid');
      return { status: 'paid', orderNumber: order.number } as const;
    }

    // Only a waiting order past its payment time needs the slot check.
    const needsSlotCheck =
      order.status === 'pending_payment' &&
      order.deliverySlotId !== null &&
      order.expiresAt !== null &&
      order.expiresAt.getTime() <= now.getTime();
    const slotFull = needsSlotCheck && order.deliverySlotId !== null ? await slotIsFull(tx, order.deliverySlotId, now) : false;

    const judgement: Judgement = judgeVerification({
      payment: {
        status: payment.status,
        merchantReference: payment.merchantReference,
        providerReference: payment.providerReference,
        amountSantim: payment.amountSantim,
      },
      order: { status: order.status, totalSantim: order.totalSantim, expiresAt: order.expiresAt, slotFull },
      verified,
      now,
    });

    const common = {
      providerStatus: verified.status,
      verification: stored,
      lastVerifiedAt: now,
      providerReference: payment.providerReference ?? verified.chapaReference,
    };
    const audit: AuditEntry[] = [];
    const paymentAudit = (action: string, before: unknown, after: unknown): AuditEntry => ({
      ...actor,
      action,
      entityType: 'payment',
      entityId: String(paymentId),
      before,
      after,
    });

    switch (judgement.outcome) {
      case 'already_paid':
        await history('already_paid');
        return { status: 'paid', orderNumber: order.number } as const;

      case 'paid': {
        await tx
          .update(payments)
          .set({ ...common, status: 'paid', paidAt: now, reviewReason: null })
          .where(eq(payments.id, paymentId));
        await tx.update(orders).set({ status: 'paid', updatedAt: now }).where(eq(orders.id, order.id));
        audit.push(
          {
            ...actor,
            action: 'order.paid',
            entityType: 'order',
            entityId: order.number,
            before: { status: order.status },
            after: {
              status: 'paid',
              method: 'chapa',
              amountSantim: payment.amountSantim,
              merchantReference: payment.merchantReference,
              verifiedBy: source,
            },
          },
          paymentAudit('payment.paid', { status: payment.status }, { status: 'paid', amountSantim: payment.amountSantim }),
        );
        await history('paid');
        await writeAudit(tx, audit);
        return { status: 'paid', orderNumber: order.number } as const;
      }

      case 'pending': {
        const status: PaymentStatus = payment.status === 'created' || payment.status === 'failed' ? 'pending' : payment.status;
        await tx.update(payments).set({ ...common, status }).where(eq(payments.id, paymentId));
        await history('pending');
        return { status: 'pending', orderNumber: order.number } as const;
      }

      case 'failed': {
        // A review item stays one; a closed attempt only caches what Chapa last said.
        const status: PaymentStatus = payment.status === 'needs_review' ? 'needs_review' : judgement.status;
        await tx.update(payments).set({ ...common, status }).where(eq(payments.id, paymentId));
        if (status !== payment.status) {
          audit.push(paymentAudit(`payment.${status}`, { status: payment.status }, { status, providerStatus: verified.status }));
        }
        await history('failed', verified.status);
        await writeAudit(tx, audit);
        return { status: 'failed', orderNumber: order.number } as const;
      }

      case 'review': {
        const changed = payment.status !== 'needs_review' || payment.reviewReason !== judgement.reason;
        await tx
          .update(payments)
          .set({ ...common, status: 'needs_review', reviewReason: judgement.reason })
          .where(eq(payments.id, paymentId));
        if (changed) {
          audit.push(
            paymentAudit(
              'payment.needs_review',
              { status: payment.status },
              {
                status: 'needs_review',
                reason: judgement.reason,
                expectedSantim: payment.amountSantim,
                reportedSantim: verified.amountSantim,
                orderStatus: order.status,
              },
            ),
          );
        }
        await history('review', judgement.reason);
        await writeAudit(tx, audit);
        return { status: 'review', orderNumber: order.number, reason: judgement.reason } as const;
      }
    }
  });
}
