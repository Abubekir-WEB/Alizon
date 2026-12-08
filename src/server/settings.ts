import 'server-only';

// Settings from environment variables (.env.example lists every one). They are
// read when needed, so a missing or wrong value fails with a clear message.

function wholeNumber(name: string, fallback?: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${name} is not set. Add it to .env.local (see .env.example).`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${name} must be a whole number, got "${raw}".`);
  }
  return value;
}

/**
 * Minutes an unpaid order holds its delivery-slot place and its stock; after
 * that the expiry job releases them (src/db/order-release.ts). Empty: orders
 * never expire (production until online payment, Milestone 4, is live).
 */
export function orderPaymentWindowMinutes(): number | null {
  if (!process.env.ORDER_PAYMENT_WINDOW_MINUTES?.trim()) return null;
  const minutes = wholeNumber('ORDER_PAYMENT_WINDOW_MINUTES');
  if (minutes < 1) throw new Error('ORDER_PAYMENT_WINDOW_MINUTES must be at least 1, or empty for no expiry.');
  return minutes;
}

/**
 * The secret the scheduled jobs (src/app/api/jobs/) must send as
 * `Authorization: Bearer …`. Vercel Cron sends CRON_SECRET this way. Never logged.
 */
export function cronSecret(): string {
  const secret = process.env.CRON_SECRET?.trim() ?? '';
  if (secret.length < 32) {
    throw new Error('CRON_SECRET must be a random string of at least 32 characters (see .env.example).');
  }
  return secret;
}

/** Signs order access and hashes IP addresses and phone numbers. Never logged. */
export function appSecret(): string {
  const secret = process.env.APP_SECRET?.trim() ?? '';
  if (secret.length < 32) {
    throw new Error('APP_SECRET must be a random string of at least 32 characters (see .env.example).');
  }
  return secret;
}

/**
 * Multiplies every rate limit (default 1). Only the end-to-end test server
 * raises it, because all its orders come from one address; never set it in
 * production.
 */
export function rateLimitMultiplier(): number {
  return Math.max(1, wholeNumber('RATE_LIMIT_MULTIPLIER', 1));
}
