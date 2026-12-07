import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { appSecret } from './settings';

/**
 * HMAC-SHA256 of a value with APP_SECRET, base64url. `purpose` keeps hashes
 * for different uses apart, so one can never stand in for another.
 */
export function keyedHash(purpose: string, value: string): string {
  return createHmac('sha256', appSecret()).update(`${purpose}\n${value}`).digest('base64url');
}

/** Compares two strings in constant time (for tokens and signatures). */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
