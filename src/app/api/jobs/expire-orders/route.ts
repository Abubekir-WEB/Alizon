import { expireUnpaidOrders } from '@/server/order-expiry';
import { runJob } from '../run-job';

// GET /api/jobs/expire-orders: unpaid orders past their payment time become
// "expired" and give their packs back to stock (src/server/order-expiry.ts).
// Scheduled in vercel.json; needs `Authorization: Bearer <CRON_SECRET>`.
// Answers {"ok": true, "expired": <count>}.

export async function GET(request: Request): Promise<Response> {
  return runJob(request, 'expire-orders', async () => {
    const { expired } = await expireUnpaidOrders({});
    return { expired: expired.length };
  });
}
