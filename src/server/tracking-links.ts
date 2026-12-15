import 'server-only';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { orders, orderTrackingLinks } from '@/db/schema';
import type { Tx } from './audit';
import { keyedHash, safeEqual } from './keyed-hash';
import { siteUrl } from './payments/config';
import { consumeRateLimits, RATE_LIMITS } from './rate-limit';

// Tracking links (Milestone 6): /<locale>/t/<token> opens an order without
// typing its number and phone. The token is the link's row id and an HMAC of
// it with APP_SECRET (256 bits), so it can't be made up, and no token is
// stored: a database leak leaks no links, and the link can still be rebuilt
// to put in a message. Revoking sets revoked_at; changing APP_SECRET revokes all.

const TOKEN = /^([0-9a-z]{1,13})\.([A-Za-z0-9_-]{43})$/;

function mac(id: number): string {
  return keyedHash('tracking-link', String(id));
}

/** The token of link `id`: "<id in base 36>.<43 characters>". */
export function trackingToken(id: number): string {
  return `${id.toString(36)}.${mac(id)}`;
}

/** The link's id when the token is genuine (not whether it is revoked), else null. */
export function trackingLinkId(token: string): number | null {
  const match = TOKEN.exec(token);
  if (!match) return null;
  const id = Number.parseInt(match[1], 36);
  if (!Number.isSafeInteger(id) || id < 1) return null;
  return safeEqual(match[2], mac(id)) ? id : null;
}

export function trackingUrl(locale: string, id: number): string {
  return `${siteUrl()}/${locale}/t/${trackingToken(id)}`;
}

/** Makes a new tracking link for an order (in the caller's transaction). */
export async function createTrackingLink(tx: Tx, orderId: number, createdBy: number | null): Promise<number> {
  const [link] = await tx.insert(orderTrackingLinks).values({ orderId, createdBy }).returning({ id: orderTrackingLinks.id });
  return link.id;
}

/** Revokes every live link of an order; returns how many. */
export async function revokeTrackingLinks(tx: Tx, orderId: number, now: Date): Promise<number> {
  const revoked = await tx
    .update(orderTrackingLinks)
    .set({ revokedAt: now })
    .where(and(eq(orderTrackingLinks.orderId, orderId), isNull(orderTrackingLinks.revokedAt)))
    .returning({ id: orderTrackingLinks.id });
  return revoked.length;
}

/** The newest live link of an order, or null. */
export async function latestTrackingLinkId(db: Pick<Tx, 'select'>, orderId: number): Promise<number | null> {
  const [link] = await db
    .select({ id: orderTrackingLinks.id })
    .from(orderTrackingLinks)
    .where(and(eq(orderTrackingLinks.orderId, orderId), isNull(orderTrackingLinks.revokedAt)))
    .orderBy(desc(orderTrackingLinks.id))
    .limit(1);
  return link?.id ?? null;
}

export type OpenTrackingLinkResult =
  | { status: 'found'; orderNumber: string }
  /** Made up, changed, revoked or for no order: one answer for all. */
  | { status: 'not_found' }
  | { status: 'rate_limited'; retryAfterSeconds: number };

/** The order a tracking link opens. Rate-limited per client address. */
export async function openTrackingLink(
  input: { token: unknown },
  context: { clientKey: string },
): Promise<OpenTrackingLinkResult> {
  const { clientKey } = z.object({ clientKey: z.string().min(1).max(200) }).parse(context);
  const token = z.string().max(80).catch('').parse(input.token);
  const limit = await consumeRateLimits([{ rule: RATE_LIMITS.trackingLinkPerAddress, identifier: clientKey }]);
  if (!limit.allowed) return { status: 'rate_limited', retryAfterSeconds: limit.retryAfterSeconds };

  const id = trackingLinkId(token);
  if (id === null) return { status: 'not_found' };
  const [row] = await getDb()
    .select({ number: orders.number })
    .from(orderTrackingLinks)
    .innerJoin(orders, eq(orders.id, orderTrackingLinks.orderId))
    .where(and(eq(orderTrackingLinks.id, id), isNull(orderTrackingLinks.revokedAt)))
    .limit(1);
  return row ? { status: 'found', orderNumber: row.number } : { status: 'not_found' };
}
