import 'server-only';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { orders, payments } from '@/db/schema';
import { isMerchantReference } from '@/lib/payments';
import { verifyChapaPayment, type VerifyContext, type VerifyOutcome } from './apply';

// Where the customer lands after Chapa's checkout (return_url) and what
// Chapa's callback_url is told. Neither decides anything: they ask Chapa's
// verify endpoint (verifyChapaPayment) and report what it says. A made-up or
// repeated address can't mark an order paid, only Chapa's own answer can.

export type ReturnTarget = {
  orderNumber: string;
  locale: 'am' | 'om' | 'en';
  /** paid, pending, failed or review: a code for the order page's address. */
  code: 'paid' | 'pending' | 'failed' | 'review';
};

export function codeFor(outcome: VerifyOutcome): ReturnTarget['code'] {
  switch (outcome.status) {
    case 'paid':
      return 'paid';
    case 'failed':
      return 'failed';
    case 'review':
      return 'review';
    default:
      // pending, not found (yet), error, throttled: not known yet.
      return 'pending';
  }
}

/** Verifies the attempt and says which order page to open and with what answer; null: not our reference. */
export async function handleChapaReturn(
  input: { reference: unknown },
  context: Pick<VerifyContext, 'chapa' | 'now'> & { source?: 'return' | 'callback' } = {},
): Promise<ReturnTarget | null> {
  if (!isMerchantReference(input.reference)) return null;
  const outcome = await verifyChapaPayment(
    { merchantReference: input.reference },
    { source: context.source ?? 'return', chapa: context.chapa, now: context.now },
  );
  if (outcome.status === 'unknown_payment') return null;
  const [order] = await getDb()
    .select({ locale: orders.locale })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(eq(payments.merchantReference, input.reference))
    .limit(1);
  if (!order) return null;
  return { orderNumber: outcome.orderNumber, locale: order.locale, code: codeFor(outcome) };
}
