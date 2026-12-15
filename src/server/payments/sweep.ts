import 'server-only';
import { and, asc, eq, gt, isNotNull, lt } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { payments } from '@/db/schema';
import { logError } from '../log-error';
import { verifyChapaPayment } from './apply';
import type { ChapaApi } from './chapa';

// The sweep job (GET /api/jobs/verify-payments): asks Chapa about online
// payments still waiting for an answer, so a payment whose webhook and return
// visit both went missing is still found. Safe to run again at any time.

const WAIT_MS = 2 * 60_000;
const GIVE_UP_MS = 3 * 24 * 60 * 60_000;
const BATCH = 50;

export async function verifyWaitingPayments(
  _input: Record<string, never>,
  context: { chapa?: ChapaApi; now?: Date } = {},
): Promise<{ checked: number; paid: number; review: number }> {
  const now = context.now ?? new Date();
  const waiting = await getDb()
    .select({ merchantReference: payments.merchantReference })
    .from(payments)
    .where(
      and(
        eq(payments.method, 'chapa'),
        eq(payments.status, 'pending'),
        isNotNull(payments.merchantReference),
        lt(payments.createdAt, new Date(now.getTime() - WAIT_MS)),
        gt(payments.createdAt, new Date(now.getTime() - GIVE_UP_MS)),
      ),
    )
    .orderBy(asc(payments.createdAt))
    .limit(BATCH);

  let paid = 0;
  let review = 0;
  for (const { merchantReference } of waiting) {
    try {
      const result = await verifyChapaPayment({ merchantReference }, { source: 'sweep', chapa: context.chapa, now });
      if (result.status === 'paid') paid++;
      if (result.status === 'review') review++;
    } catch (error) {
      logError('verify-payments job', error);
    }
  }
  return { checked: waiting.length, paid, review };
}
