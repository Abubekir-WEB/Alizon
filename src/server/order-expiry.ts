import 'server-only';
import { getDb } from '@/db/client';
import { expireOrders } from '@/db/order-release';

// The expiry job (Milestone 3): unpaid orders past their `expires_at` become
// `expired` and give their packs back to stock (src/db/order-release.ts).
// Their slot places are free from `expires_at` on either way. Runs every 15
// minutes in the frequent job (src/app/api/jobs/frequent, vercel.json
// "schedules"); /api/jobs/expire-orders and `npm run jobs -- expire-orders`
// run it alone.

const BATCH_SIZE = 100;
const MAX_BATCHES = 10;

/** Expires every unpaid order past its time (up to 1,000 per run); returns their numbers. */
export async function expireUnpaidOrders(
  _input: Record<string, never>,
  context: { now?: Date } = {},
): Promise<{ expired: string[] }> {
  const now = context.now ?? new Date();
  const expired: string[] = [];
  for (let batch = 0; batch < MAX_BATCHES; batch++) {
    const numbers = await expireOrders(getDb(), { now, limit: BATCH_SIZE });
    expired.push(...numbers);
    if (numbers.length < BATCH_SIZE) break;
  }
  return { expired };
}
