import { sendDueNotifications } from '@/server/notifications/send';
import { expireUnpaidOrders } from '@/server/order-expiry';
import { runJob } from '../run-job';

// GET /api/jobs/frequent (Milestone 6): every 15 minutes (vercel.json
// "schedules"). Expires unpaid orders past their time, which queues their
// "cancelled" messages, then sends the messages that are due (new ones and
// retries). Needs `Authorization: Bearer <CRON_SECRET>`. Safe to run twice.

export async function GET(request: Request): Promise<Response> {
  return runJob(request, 'frequent', async () => {
    const { expired } = await expireUnpaidOrders({});
    const total = { sent: 0, retrying: 0, failed: 0 };
    // 50 messages a batch, at most 10 batches a run; the rest wait for the next run.
    for (let batch = 0; batch < 10; batch++) {
      const done = await sendDueNotifications();
      total.sent += done.sent;
      total.retrying += done.retrying;
      total.failed += done.failed;
      if (done.sent + done.retrying + done.failed < 50) break;
    }
    return { expired: expired.length, ...total };
  });
}
