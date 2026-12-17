import 'server-only';
import { and, eq, lt, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { rateLimits } from '@/db/schema';
import { keyedHash } from './keyed-hash';
import { rateLimitMultiplier } from './settings';

// Fixed-window rate limits stored in Postgres (the rate_limits table), so they
// hold across server instances without another service. Identifiers (an IP
// address, a phone or order number) are stored only as keyed hashes.

export type RateLimitRule = { bucket: string; limit: number; windowSeconds: number };

/**
 * Many phones in Ethiopia share one carrier IP address (CGNAT), so the
 * per-address limits are generous; the per-phone and per-order limits do most
 * of the work.
 */
export const RATE_LIMITS = {
  orderPerAddress: { bucket: 'order-ip', limit: 10, windowSeconds: 10 * 60 },
  orderPerPhone: { bucket: 'order-phone', limit: 5, windowSeconds: 60 * 60 },
  lookupPerAddress: { bucket: 'lookup-ip', limit: 10, windowSeconds: 10 * 60 },
  lookupPerOrder: { bucket: 'lookup-order', limit: 5, windowSeconds: 60 * 60 },
  // Opening a tracking link (/t/…): tokens can't be guessed; this only slows down trying.
  trackingLinkPerAddress: { bucket: 'track-link-ip', limit: 30, windowSeconds: 10 * 60 },
  // Starting or retrying an online payment: each start can call Chapa.
  paymentStartPerOrder: { bucket: 'pay-start-order', limit: 10, windowSeconds: 10 * 60 },
  // "Check again" on an order page: each check can call Chapa.
  paymentCheckPerOrder: { bucket: 'pay-check-order', limit: 30, windowSeconds: 10 * 60 },
  paymentStartPerAddress: { bucket: 'pay-start-ip', limit: 60, windowSeconds: 10 * 60 },
  // Admin sign-in: the account itself also locks after 5 wrong passwords (src/server/admin/login.ts).
  adminLoginPerAddress: { bucket: 'admin-login-ip', limit: 20, windowSeconds: 15 * 60 },
  adminLoginPerEmail: { bucket: 'admin-login-email', limit: 10, windowSeconds: 15 * 60 },
  // Search suggestions as the shopper types (Milestone 8.6): debounced in the browser, cached on the server.
  suggestPerAddress: { bucket: 'suggest-ip', limit: 300, windowSeconds: 10 * 60 },
  // Saved lists: every change by one owner (a keyed hash of the proved phone).
  listWritesPerOwner: { bucket: 'list-write-owner', limit: 60, windowSeconds: 10 * 60 },
  // Voice assistant (Milestone 8): each turn can call Gemini; the shop-wide daily budget is src/server/voice/budget.ts.
  voicePerAddress: { bucket: 'voice-ip', limit: 60, windowSeconds: 10 * 60 },
  voicePerSession: { bucket: 'voice-session', limit: 20, windowSeconds: 10 * 60 },
  voicePerSessionDay: { bucket: 'voice-session-day', limit: 60, windowSeconds: 24 * 60 * 60 },
  // Recordings and spoken replies (speech in and out): up to two per turn.
  speechPerSession: { bucket: 'voice-speech-session', limit: 40, windowSeconds: 10 * 60 },
} satisfies Record<string, RateLimitRule>;

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };

const DAY_MS = 24 * 60 * 60 * 1000;

function windowRow(rule: RateLimitRule, identifier: string, now: Date) {
  const windowMs = rule.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  return { bucket: rule.bucket, keyHash: keyedHash('rate-limit', `${rule.bucket}\n${identifier}`), windowStart, count: 1 };
}

/**
 * Counts one attempt against every rule (one database round trip) and says
 * whether all of them still allow it. Every attempt counts, allowed or not.
 */
export async function consumeRateLimits(
  checks: { rule: RateLimitRule; identifier: string }[],
  now: Date = new Date(),
): Promise<RateLimitResult> {
  const multiplier = rateLimitMultiplier();
  const rows = checks.map(({ rule, identifier }) => windowRow(rule, identifier, now));

  const db = getDb();
  const counts = await db
    .insert(rateLimits)
    .values(rows)
    .onConflictDoUpdate({
      target: [rateLimits.bucket, rateLimits.keyHash, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ bucket: rateLimits.bucket, count: rateLimits.count, windowStart: rateLimits.windowStart });

  // Now and then, drop windows that ended long ago (the longest lasts a day).
  if (Math.random() < 0.02) {
    await db.delete(rateLimits).where(lt(rateLimits.windowStart, new Date(now.getTime() - DAY_MS)));
  }

  let retryAfterSeconds = 0;
  for (const { rule } of checks) {
    const row = counts.find((count) => count.bucket === rule.bucket);
    if (row && row.count > rule.limit * multiplier) {
      const windowEnd = row.windowStart.getTime() + rule.windowSeconds * 1000;
      retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((windowEnd - now.getTime()) / 1000));
    }
  }
  return retryAfterSeconds > 0 ? { allowed: false, retryAfterSeconds } : { allowed: true };
}

/** Whether one more attempt would still be allowed, without counting one. */
export async function rateLimitLeft(rule: RateLimitRule, identifier: string, now: Date = new Date()): Promise<boolean> {
  const { bucket, keyHash, windowStart } = windowRow(rule, identifier, now);
  const [row] = await getDb()
    .select({ count: rateLimits.count })
    .from(rateLimits)
    .where(and(eq(rateLimits.bucket, bucket), eq(rateLimits.keyHash, keyHash), eq(rateLimits.windowStart, windowStart)));
  return (row?.count ?? 0) < rule.limit * rateLimitMultiplier();
}
