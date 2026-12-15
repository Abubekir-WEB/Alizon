import 'server-only';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { adminUsers, notifications, orderComments, orders, orderTrackingLinks } from '@/db/schema';
import { normalizeOrderNumber } from '@/lib/order-number';
import type { NotificationEvent } from '@/lib/notifications';
import { writeAudit } from '../audit';
import { queueOrderNotifications, sendSoon } from '../notifications/outbox';
import { loadMessageBase, messageFor } from '../notifications/send';
import { createTrackingLink, revokeTrackingLinks } from '../tracking-links';
import { type AdminContext, adminActor, authorize } from './auth';
import { lockOrder } from './orders';
import { can } from './permissions';

// An order's messages, tracking links and staff comments in the admin
// (Milestone 6). Reading needs orders.view; every change needs orders.update,
// locks the order row and is audited (comments without their text, which may
// hold personal details).

export const COMMENT_MAX_LENGTH = 1000;

export type OrderMessage = {
  id: number;
  event: NotificationEvent;
  audience: 'customer' | 'staff';
  channel: string;
  locale: 'am' | 'om' | 'en';
  status: 'pending' | 'sending' | 'ready' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  lastError: string | null;
  createdAt: string;
  sentAt: string | null;
  sentBy: string | null;
  /** For a message staff send by hand: its text and the tracking link, to share on Telegram. */
  manual: { text: string; trackingLink: string | null } | null;
};

export type OrderMessages = {
  messages: OrderMessage[];
  comments: { id: number; body: string; by: string; at: string }[];
  /** Live tracking links: how many, and when the newest was made. */
  trackingLinks: { live: number; newestAt: string | null };
  canChange: boolean;
};

export async function getOrderMessages(input: { number: unknown }, context: AdminContext): Promise<OrderMessages | null> {
  const admin = await authorize(context, 'orders.view');
  const number = normalizeOrderNumber(typeof input.number === 'string' ? input.number.slice(0, 40) : '');
  if (!number) return null;
  const db = getDb();
  const [order] = await db.select({ id: orders.id }).from(orders).where(eq(orders.number, number)).limit(1);
  if (!order) return null;
  const [rows, comments, links] = await Promise.all([
    db
      .select({ row: notifications, sentBy: adminUsers.name })
      .from(notifications)
      .leftJoin(adminUsers, eq(adminUsers.id, notifications.sentBy))
      .where(eq(notifications.orderId, order.id))
      .orderBy(asc(notifications.createdAt), asc(notifications.id)),
    db
      .select({ id: orderComments.id, body: orderComments.body, by: adminUsers.name, at: orderComments.createdAt })
      .from(orderComments)
      .innerJoin(adminUsers, eq(adminUsers.id, orderComments.adminId))
      .where(eq(orderComments.orderId, order.id))
      .orderBy(asc(orderComments.createdAt), asc(orderComments.id)),
    db
      .select({ createdAt: orderTrackingLinks.createdAt, revokedAt: orderTrackingLinks.revokedAt })
      .from(orderTrackingLinks)
      .where(eq(orderTrackingLinks.orderId, order.id))
      .orderBy(desc(orderTrackingLinks.id)),
  ]);
  const base = rows.some(({ row }) => row.status === 'ready') ? await loadMessageBase() : null;
  const messages: OrderMessage[] = [];
  for (const { row, sentBy } of rows) {
    messages.push({
      id: row.id,
      event: row.event,
      audience: row.audience,
      channel: row.channel,
      locale: row.locale,
      status: row.status,
      attempts: row.attempts,
      lastError: row.lastError,
      createdAt: row.createdAt.toISOString(),
      sentAt: row.sentAt?.toISOString() ?? null,
      sentBy,
      manual: row.status === 'ready' && base ? await messageFor(row, base) : null,
    });
  }
  const live = links.filter((link) => link.revokedAt === null);
  return {
    messages,
    comments: comments.map((comment) => ({ ...comment, at: comment.at.toISOString() })),
    trackingLinks: { live: live.length, newestAt: live[0]?.createdAt.toISOString() ?? null },
    canChange: can(admin.role, 'orders.update'),
  };
}

export type MessageChangeResult =
  | { status: 'done' }
  | { status: 'not_found' }
  | { status: 'not_allowed' }
  | { status: 'invalid'; fieldErrors: { body?: 'required' | 'too_long' } };

const numberInput = z
  .string()
  .max(40)
  .transform((value) => normalizeOrderNumber(value));
const idInput = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

/** Tries a failed (or waiting) message again now, with its tries counted from zero. */
export async function retryMessage(input: { number: unknown; id: unknown }, context: AdminContext): Promise<MessageChangeResult> {
  const admin = await authorize(context, 'orders.update');
  const parsed = z.object({ number: numberInput, id: idInput }).safeParse(input);
  if (!parsed.success || !parsed.data.number) return { status: 'not_found' };
  const { number, id } = parsed.data;
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number);
    if (!order) return { status: 'not_found' } as const;
    const [message] = await tx
      .update(notifications)
      .set({ status: 'pending', attempts: 0, nextAttemptAt: now, lastError: null, claimedAt: null })
      .where(and(eq(notifications.id, id), eq(notifications.orderId, order.id), inArray(notifications.status, ['failed', 'pending'])))
      .returning({ id: notifications.id, event: notifications.event });
    if (!message) return { status: 'not_allowed' } as const;
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'notification.retried',
        entityType: 'notification',
        entityId: String(message.id),
        before: null,
        after: { order: order.number, event: message.event },
      },
    ]);
    sendSoon(order.id);
    return { status: 'done' } as const;
  });
}

/** Staff sent a manual message (Telegram) by hand. */
export async function markMessageSent(input: { number: unknown; id: unknown }, context: AdminContext): Promise<MessageChangeResult> {
  const admin = await authorize(context, 'orders.update');
  const parsed = z.object({ number: numberInput, id: idInput }).safeParse(input);
  if (!parsed.success || !parsed.data.number) return { status: 'not_found' };
  const { number, id } = parsed.data;
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number);
    if (!order) return { status: 'not_found' } as const;
    const [message] = await tx
      .update(notifications)
      .set({ status: 'sent', sentAt: now, sentBy: admin.id })
      .where(and(eq(notifications.id, id), eq(notifications.orderId, order.id), eq(notifications.status, 'ready')))
      .returning({ id: notifications.id, event: notifications.event });
    if (!message) return { status: 'not_allowed' } as const;
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'notification.sent_by_hand',
        entityType: 'notification',
        entityId: String(message.id),
        before: { status: 'ready' },
        after: { status: 'sent', order: order.number, event: message.event },
      },
    ]);
    return { status: 'done' } as const;
  });
}

/** A new tracking link for the customer: the old ones stop working, and the new one is queued to send. */
export async function resendTrackingLink(input: { number: unknown }, context: AdminContext): Promise<MessageChangeResult> {
  const admin = await authorize(context, 'orders.update');
  const number = numberInput.safeParse(input.number);
  if (!number.success || !number.data) return { status: 'not_found' };
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number.data as string);
    if (!order) return { status: 'not_found' } as const;
    const revoked = await revokeTrackingLinks(tx, order.id, now);
    const linkId = await createTrackingLink(tx, order.id, admin.id);
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'tracking_link.resent',
        entityType: 'tracking_link',
        entityId: String(linkId),
        before: { liveLinks: revoked },
        after: { order: order.number },
      },
    ]);
    await queueOrderNotifications(tx, { orderId: order.id, event: 'tracking_link' });
    return { status: 'done' } as const;
  });
}

/** Stops every tracking link of the order (e.g. one was sent to the wrong person). */
export async function revokeOrderTrackingLinks(input: { number: unknown }, context: AdminContext): Promise<MessageChangeResult> {
  const admin = await authorize(context, 'orders.update');
  const number = numberInput.safeParse(input.number);
  if (!number.success || !number.data) return { status: 'not_found' };
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number.data as string);
    if (!order) return { status: 'not_found' } as const;
    const revoked = await revokeTrackingLinks(tx, order.id, now);
    if (revoked === 0) return { status: 'not_allowed' } as const;
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'tracking_link.revoked',
        entityType: 'tracking_link',
        entityId: order.number,
        before: { liveLinks: revoked },
        after: { liveLinks: 0 },
      },
    ]);
    return { status: 'done' } as const;
  });
}

/** A staff-only comment on the order. */
export async function addOrderComment(input: { number: unknown; body: unknown }, context: AdminContext): Promise<MessageChangeResult> {
  const admin = await authorize(context, 'orders.update');
  const number = numberInput.safeParse(input.number);
  if (!number.success || !number.data) return { status: 'not_found' };
  const body = typeof input.body === 'string' ? input.body.trim().replace(/\r\n/g, '\n') : '';
  if (!body) return { status: 'invalid', fieldErrors: { body: 'required' } };
  if (body.length > COMMENT_MAX_LENGTH) return { status: 'invalid', fieldErrors: { body: 'too_long' } };
  const now = context.now ?? new Date();
  return getDb().transaction(async (tx) => {
    const order = await lockOrder(tx, number.data as string);
    if (!order) return { status: 'not_found' } as const;
    const [comment] = await tx
      .insert(orderComments)
      .values({ orderId: order.id, adminId: admin.id, body, createdAt: now })
      .returning({ id: orderComments.id });
    await writeAudit(tx, [
      {
        ...adminActor(admin),
        action: 'order_comment.added',
        entityType: 'order_comment',
        entityId: String(comment.id),
        before: null,
        after: { order: order.number, length: body.length },
      },
    ]);
    return { status: 'done' } as const;
  });
}
