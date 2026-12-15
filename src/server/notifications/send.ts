import 'server-only';
import { and, eq, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { Locale } from 'next-intl';
import { getDb } from '@/db/client';
import { messageTemplates, notifications, orders, shopSettings } from '@/db/schema';
import { nextAttemptAt, type NotificationEvent } from '@/lib/notifications';
import { logError } from '../log-error';
import { siteUrl } from '../payments/config';
import { latestTrackingLinkId, trackingUrl } from '../tracking-links';
import { type Channel, channelById } from './channels';
import type { NotificationPayload } from './outbox';
import { type RenderContext, renderNotification, templateKey } from './render';

// Sending queued messages (Milestone 6), after the order change committed:
// right after the response (./outbox.ts) and from the job. Each row is claimed
// first (pending → sending), so two senders never send one message twice. A
// failed send waits 1, 2, 4… minutes and is tried again, at most 6 times;
// nothing here can change an order.

/** A row claimed this long ago whose sender stopped (timeout, crash) is claimed again. */
const STUCK_MS = 10 * 60_000;
const BATCH = 50;

export type SendSummary = { sent: number; retrying: number; failed: number };

export async function sendDueNotifications(
  input: { orderId?: number } = {},
  context: { now?: Date; channels?: Readonly<Record<string, Channel>> } = {},
): Promise<SendSummary> {
  const now = context.now ?? new Date();
  const db = getDb();
  const due = or(
    and(eq(notifications.status, 'pending'), lte(notifications.nextAttemptAt, now)),
    and(eq(notifications.status, 'sending'), lt(notifications.claimedAt, new Date(now.getTime() - STUCK_MS))),
  );
  const pick = db
    .select({ id: notifications.id })
    .from(notifications)
    .where(input.orderId === undefined ? due : and(due, eq(notifications.orderId, input.orderId)))
    .orderBy(notifications.nextAttemptAt)
    .limit(BATCH)
    .for('update', { skipLocked: true });
  const claimed = await db
    .update(notifications)
    .set({ status: 'sending', claimedAt: now, attempts: sql`${notifications.attempts} + 1` })
    .where(inArray(notifications.id, pick))
    .returning();

  const summary: SendSummary = { sent: 0, retrying: 0, failed: 0 };
  if (claimed.length === 0) return summary;

  const base = await loadMessageBase();

  for (const row of claimed) {
    let outcome: { ok: true } | { ok: false; retry: boolean; code: string };
    try {
      const channel = channelById(row.channel, context.channels);
      if (!channel) {
        outcome = { ok: false, retry: false, code: 'unknown_channel' };
      } else {
        const [order] = await db.select({ phone: orders.customerPhone }).from(orders).where(eq(orders.id, row.orderId));
        const { text } = await messageFor(row, base);
        outcome = await channel.send({ to: row.audience === 'customer' ? (order?.phone ?? null) : null, text });
      }
    } catch (error) {
      logError('send notification', error);
      outcome = { ok: false, retry: true, code: 'exception' };
    }

    if (outcome.ok) {
      summary.sent++;
      await db
        .update(notifications)
        .set({ status: 'sent', sentAt: now, lastError: null, claimedAt: null })
        .where(eq(notifications.id, row.id));
      continue;
    }
    const next = outcome.retry ? nextAttemptAt(row.attempts, now) : null;
    if (next) summary.retrying++;
    else summary.failed++;
    await db
      .update(notifications)
      .set(
        next
          ? { status: 'pending', nextAttemptAt: next, lastError: outcome.code, claimedAt: null }
          : { status: 'failed', lastError: outcome.code, claimedAt: null },
      )
      .where(eq(notifications.id, row.id));
  }
  return summary;
}

/** Owner templates and the shop's phone: read once per batch of messages. */
export type MessageBase = { templates: ReadonlyMap<string, string>; storePhone: string };

export async function loadMessageBase(): Promise<MessageBase> {
  const db = getDb();
  const [templates, [shop]] = await Promise.all([
    db.select().from(messageTemplates),
    db.select({ phone: shopSettings.contactPhone }).from(shopSettings).limit(1),
  ]);
  return {
    templates: new Map(templates.map((row) => [templateKey(row.event, row.locale), row.body])),
    storePhone: shop?.phone ?? '',
  };
}

/** A queued message's text, and the tracking link in it (null for staff or an order with no live link). */
export async function messageFor(
  row: { orderId: number; event: NotificationEvent; audience: 'customer' | 'staff'; locale: string; payload: unknown },
  base: MessageBase,
): Promise<{ text: string; trackingLink: string | null }> {
  const payload = row.payload as NotificationPayload;
  const linkId = row.audience === 'customer' ? await latestTrackingLinkId(getDb(), row.orderId) : null;
  const trackingLink = linkId === null ? null : trackingUrl(row.locale, linkId);
  const context: RenderContext = {
    ...base,
    trackingLink,
    adminLink: `${siteUrl()}/en/admin/orders/${payload.number}`,
  };
  return { text: renderNotification({ ...row, locale: row.locale as Locale, payload }, context), trackingLink };
}

