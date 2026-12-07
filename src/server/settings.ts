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
 * MILESTONE 3 PLACEHOLDER: one flat delivery fee for all of Jimma, in santim
 * (5000 = ETB 50.00). Delivery zones, each with its own fee, replace it.
 */
export function flatDeliveryFeeSantim(): number {
  return wholeNumber('DELIVERY_FLAT_FEE_SANTIM');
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
