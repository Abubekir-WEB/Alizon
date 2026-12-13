import 'server-only';
import { desc, eq, and, isNotNull, inArray } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { orders, payments } from '@/db/schema';
import { normalizeOrderNumber } from '@/lib/order-number';
import { grantedOrderNumbers } from '../order-access';
import { consumeRateLimits, RATE_LIMITS } from '../rate-limit';
import { verifyChapaPayment, type VerifyOutcome } from './apply';
import type { ChapaApi } from './chapa';
import { codeFor, type ReturnTarget } from './return';

// "Check again" on an order page: asks Chapa about the order's online
// payment attempts (newest first) and reports where it stands. Like the
// return page, it only reads Chapa's answer; it never takes the customer's
// word for a payment.

export type CheckPaymentResult =
  | { status: 'done'; code: ReturnTarget['code'] }
  | { status: 'not_found' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

export async function checkOrderPayment(
  input: { orderNumber: unknown },
  context: { orderAccess: string | null | undefined; clientKey: string; chapa?: ChapaApi; now?: Date },
): Promise<CheckPaymentResult> {
  const number = normalizeOrderNumber(typeof input.orderNumber === 'string' ? input.orderNumber.slice(0, 40) : '');
  if (!number || !grantedOrderNumbers(context.orderAccess).includes(number)) return { status: 'not_found' };
  const now = context.now ?? new Date();
  const limit = await consumeRateLimits([{ rule: RATE_LIMITS.paymentCheckPerOrder, identifier: number }], now);
  if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };

  const attempts = await getDb()
    .select({ merchantReference: payments.merchantReference })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(
      and(
        eq(orders.number, number),
        eq(payments.method, 'chapa'),
        isNotNull(payments.merchantReference),
        inArray(payments.status, ['pending', 'failed', 'cancelled', 'expired', 'needs_review', 'paid']),
      ),
    )
    .orderBy(desc(payments.id))
    .limit(5);

  const outcomes: VerifyOutcome[] = [];
  for (const { merchantReference } of attempts) {
    const outcome = await verifyChapaPayment({ merchantReference }, { source: 'return', chapa: context.chapa, now });
    outcomes.push(outcome);
    if (outcome.status === 'paid') break;
  }
  const codes = outcomes.map(codeFor);
  const code = codes.includes('paid') ? 'paid' : codes.includes('review') ? 'review' : codes.includes('pending') ? 'pending' : codes.includes('failed') ? 'failed' : 'pending';
  return { status: 'done', code };
}
