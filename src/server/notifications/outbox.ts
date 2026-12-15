import 'server-only';
import { after } from 'next/server';
import { type OrderChange, queueNotificationRows } from '@/db/notification-queue';
import type { Tx } from '../audit';
import { logError } from '../log-error';

export type { NotificationPayload } from '@/db/notification-queue';

/**
 * Queues the messages for an order change in the caller's transaction
 * (src/db/notification-queue.ts) and tries them right after the response.
 */
export async function queueOrderNotifications(tx: Tx, change: OrderChange): Promise<void> {
  if ((await queueNotificationRows(tx, change)) > 0) sendSoon(change.orderId);
}

/**
 * Tries this order's waiting messages once, right after the response is sent
 * (Next.js `after`), when the order change has committed. Outside a request
 * (tests, scripts) nothing happens here: the job sends them on its next run.
 */
export function sendSoon(orderId: number): void {
  try {
    after(async () => {
      try {
        const { sendDueNotifications } = await import('./send');
        await sendDueNotifications({ orderId });
      } catch (error) {
        logError('send notifications after response', error);
      }
    });
  } catch {
    // Not in a request: the job sends it.
  }
}
