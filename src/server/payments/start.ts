import 'server-only';
import { randomUUID } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { isUniqueViolation, retryOnConnectionError } from '@/db/connection-error';
import { orders, payments } from '@/db/schema';
import { normalizeOrderNumber } from '@/lib/order-number';
import { chapaReferenceFromCheckoutUrl, LIVE_STATUSES, newMerchantReference } from '@/lib/payments';
import { writeAudit } from '../audit';
import { logError } from '../log-error';
import { grantedOrderNumbers } from '../order-access';
import { consumeRateLimits, RATE_LIMITS } from '../rate-limit';
import { verifyChapaPayment } from './apply';
import { type ChapaApi, ChapaError, chapaApi } from './chapa';
import { chapaConfigured, siteUrl } from './config';

// Starting (or restarting) an online payment for an order (Milestone 5). The
// amount, currency and reference are never taken from the browser: the order
// is read from the database, its total is what Chapa is asked for, and the
// reference is made here. One live attempt per order: asking again reuses it
// (after checking with Chapa that it wasn't paid), and a new attempt, with a
// new reference and a new Idempotency-Key, starts only when the old one is
// over.

export type StartPaymentResult =
  /** Send the customer to Chapa's checkout. */
  | { status: 'redirect'; url: string }
  /** Already paid (checked with Chapa just now). */
  | { status: 'paid' }
  /** No such order for this browser. */
  | { status: 'not_found' }
  /** Not an online-payment order, or not waiting for payment any more. */
  | { status: 'not_allowed' }
  /** The order's payment time is over or too close to its end to start again. */
  | { status: 'too_late' }
  /** A payment of this order is with staff for review: no second one is started. */
  | { status: 'under_review' }
  | { status: 'rate_limited'; retryAfterSeconds: number }
  /** Chapa could not start it (not set up, down, or refused); the order stays as it is and can try again. */
  | { status: 'unavailable' };

export type StartPaymentContext = {
  /** The order-access cookie's value (src/server/order-access.ts). */
  orderAccess: string | null | undefined;
  clientKey: string;
  chapa?: ChapaApi;
  now?: Date;
};

/** A new attempt is not started in the last minutes of the order's payment time: too little time to pay. */
export const MIN_RETRY_MINUTES = 10;

const MAX_REFERENCE_TRIES = 3;

type Attempt = typeof payments.$inferSelect;

/** What the transaction decided, before Chapa is called. */
type Plan =
  | { kind: 'done'; result: StartPaymentResult }
  | { kind: 'reuse'; attempt: Attempt }
  | { kind: 'initialize'; attempt: Attempt; orderNumber: string };

async function plan(number: string, now: Date): Promise<Plan> {
  return getDb().transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.number, number)).for('update');
    if (!order || order.paymentMethod !== 'chapa') return { kind: 'done', result: { status: 'not_found' } } as const;
    const attempts = await tx.select().from(payments).where(eq(payments.orderId, order.id)).orderBy(desc(payments.id));

    if (attempts.some((attempt) => attempt.status === 'paid')) return { kind: 'done', result: { status: 'paid' } } as const;
    if (order.status !== 'pending_payment') return { kind: 'done', result: { status: 'not_allowed' } } as const;
    if (attempts.some((attempt) => attempt.status === 'needs_review')) {
      return { kind: 'done', result: { status: 'under_review' } } as const;
    }
    if (order.expiresAt !== null && order.expiresAt.getTime() <= now.getTime()) {
      return { kind: 'done', result: { status: 'too_late' } } as const;
    }

    const live = attempts.find((attempt) => LIVE_STATUSES.includes(attempt.status));
    if (live) {
      const checkoutOpen = live.checkoutExpiresAt === null || live.checkoutExpiresAt.getTime() > now.getTime();
      // Saved but Chapa was not asked (or its answer was lost): ask again with the same key.
      if (live.status === 'created') return { kind: 'initialize', attempt: live, orderNumber: order.number } as const;
      if (live.checkoutUrl && checkoutOpen) return { kind: 'reuse', attempt: live } as const;
      // Its checkout page ran out: close it, start a new attempt below.
      await tx.update(payments).set({ status: 'expired' }).where(eq(payments.id, live.id));
      await writeAudit(tx, [
        {
          actorType: 'system',
          actorId: null,
          action: 'payment.expired',
          entityType: 'payment',
          entityId: String(live.id),
          before: { status: live.status },
          after: { status: 'expired' },
        },
      ]);
    }

    if (
      attempts.length > 0 &&
      order.expiresAt !== null &&
      order.expiresAt.getTime() - now.getTime() < MIN_RETRY_MINUTES * 60_000
    ) {
      return { kind: 'done', result: { status: 'too_late' } } as const;
    }

    for (let tries = 0; tries < MAX_REFERENCE_TRIES; tries++) {
      const merchantReference = newMerchantReference();
      try {
        const [created] = await tx
          .insert(payments)
          .values({
            orderId: order.id,
            method: 'chapa',
            status: 'created',
            amountSantim: order.totalSantim,
            merchantReference,
            idempotencyKey: randomUUID(),
          })
          .returning();
        await writeAudit(tx, [
          {
            actorType: 'customer',
            actorId: null,
            action: 'payment.created',
            entityType: 'payment',
            entityId: String(created.id),
            before: null,
            after: { order: order.number, method: 'chapa', amountSantim: order.totalSantim, merchantReference },
          },
        ]);
        return { kind: 'initialize', attempt: created, orderNumber: order.number } as const;
      } catch (error) {
        if (!isUniqueViolation(error, 'payments_merchant_reference_unique')) throw error;
      }
    }
    throw new Error('Could not find a free payment reference.');
  });
}

/** Asks Chapa to start the attempt and saves its checkout address. */
async function initialize(attempt: Attempt, orderNumber: string, chapa: ChapaApi): Promise<StartPaymentResult> {
  const { merchantReference, idempotencyKey } = attempt;
  if (!merchantReference || !idempotencyKey) return { status: 'unavailable' };
  const base = siteUrl();
  const encoded = encodeURIComponent(merchantReference);
  let started: Awaited<ReturnType<ChapaApi['initialize']>>;
  try {
    started = await chapa.initialize({
      amountSantim: attempt.amountSantim,
      merchantReference,
      idempotencyKey,
      returnUrl: `${base}/api/payments/chapa/return/${encoded}`,
      callbackUrl: `${base}/api/payments/chapa/callback/${encoded}`,
      meta: { order_number: orderNumber },
    });
  } catch (error) {
    logError('startChapaPayment, Chapa', error);
    // Lost answer (timeout, network): the attempt stays `created`, and the next try sends the same
    // key, so Chapa answers with the first call's result. Any other answer ends this attempt.
    if (error instanceof ChapaError && (error.kind === 'timeout' || error.kind === 'network')) {
      return { status: 'unavailable' };
    }
    const detail = error instanceof ChapaError ? { kind: error.kind, httpStatus: error.httpStatus, code: error.code } : null;
    await getDb().transaction(async (tx) => {
      await tx.update(payments).set({ status: 'initiation_failed' }).where(eq(payments.id, attempt.id));
      await writeAudit(tx, [
        {
          actorType: 'system',
          actorId: null,
          action: 'payment.initiation_failed',
          entityType: 'payment',
          entityId: String(attempt.id),
          before: { status: attempt.status },
          after: { status: 'initiation_failed', ...detail },
        },
      ]);
    });
    return { status: 'unavailable' };
  }

  await getDb().transaction(async (tx) => {
    await tx
      .update(payments)
      .set({
        status: 'pending',
        checkoutUrl: started.checkoutUrl,
        checkoutExpiresAt: started.expiresAt,
        providerReference: chapaReferenceFromCheckoutUrl(started.checkoutUrl),
        providerStatus: 'PENDING',
      })
      .where(eq(payments.id, attempt.id));
    await writeAudit(tx, [
      {
        actorType: 'customer',
        actorId: null,
        action: 'payment.started',
        entityType: 'payment',
        entityId: String(attempt.id),
        before: { status: attempt.status },
        after: { status: 'pending', merchantReference },
      },
    ]);
  });
  return { status: 'redirect', url: started.checkoutUrl };
}

const input = z.object({ orderNumber: z.string().max(40) });

/**
 * "Pay now" / "Try again": starts the order's online payment, or reuses the
 * one still open. Only a browser that may see the order can start it.
 */
export async function startChapaPayment(
  rawInput: { orderNumber: unknown },
  context: StartPaymentContext,
): Promise<StartPaymentResult> {
  const parsed = input.safeParse(rawInput);
  const number = parsed.success ? normalizeOrderNumber(parsed.data.orderNumber) : null;
  if (!number || !grantedOrderNumbers(context.orderAccess).includes(number)) return { status: 'not_found' };
  if (!chapaConfigured()) return { status: 'unavailable' };
  const now = context.now ?? new Date();
  const chapa = context.chapa ?? chapaApi;

  const limit = await consumeRateLimits(
    [
      { rule: RATE_LIMITS.paymentStartPerOrder, identifier: number },
      { rule: RATE_LIMITS.paymentStartPerAddress, identifier: context.clientKey },
    ],
    now,
  );
  if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };

  // Twice at most: an open attempt Chapa then says is over makes room for a new one.
  for (let round = 0; round < 2; round++) {
    const next = await retryOnConnectionError(
      () => plan(number, now),
      (error) => logError('startChapaPayment, trying once more', error),
    );
    if (next.kind === 'done') return next.result;
    if (next.kind === 'initialize') return initialize(next.attempt, next.orderNumber, chapa);

    // Reuse the open checkout, unless Chapa says it was paid or it is over.
    const checked = await verifyChapaPayment(
      { merchantReference: next.attempt.merchantReference },
      { source: 'start', chapa, now },
    );
    if (checked.status === 'paid') return { status: 'paid' };
    if (checked.status === 'review') return { status: 'under_review' };
    if (checked.status !== 'failed') {
      return next.attempt.checkoutUrl ? { status: 'redirect', url: next.attempt.checkoutUrl } : { status: 'unavailable' };
    }
  }
  return { status: 'unavailable' };
}
