// Payment rules as plain functions (Milestone 5): Chapa references, how a
// verify answer is judged against our order, the status words. No imports from
// the database or the server, so unit tests pin them down and the server
// (src/server/payments/) and the pages share them.
import { randomInt } from 'node:crypto';

/** The only currency the shop takes. */
export const CURRENCY = 'ETB';

/**
 * Letters and digits without the look-alikes (no 0/O, 1/I): the references
 * are read out loud and typed in by staff.
 */
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const REFERENCE_PREFIX = 'AZ';
const REFERENCE_RANDOM_LENGTH = 14;

/** Chapa's limit for merchant_reference. */
export const MERCHANT_REFERENCE_MAX = 20;
export const MERCHANT_REFERENCE_PATTERN = /^[A-Z0-9]{8,20}$/;

/**
 * A new reference for one payment attempt: "AZ" and 14 random characters
 * (16 in all, 70 bits), unique in the payments table. Chapa's docs allow 20
 * characters and don't say which ones; capitals and digits are the safe subset.
 */
export function newMerchantReference(): string {
  let text = REFERENCE_PREFIX;
  for (let i = 0; i < REFERENCE_RANDOM_LENGTH; i++) text += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  return text;
}

export function isMerchantReference(value: unknown): value is string {
  return typeof value === 'string' && MERCHANT_REFERENCE_PATTERN.test(value);
}

/**
 * Chapa's own reference is the last part of the checkout address (its docs:
 * "the final path segment of the checkout URL"); null when there is none.
 */
export function chapaReferenceFromCheckoutUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const segment = parsed.pathname.split('/').filter(Boolean).pop() ?? '';
  return /^[A-Za-z0-9_-]{4,80}$/.test(segment) ? segment : null;
}

export const PAYMENT_STATUSES = [
  'created',
  'pending',
  'paid',
  'failed',
  'cancelled',
  'expired',
  'needs_review',
  'resolved',
  'initiation_failed',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const REVIEW_REASONS = [
  'amount_mismatch',
  'currency_mismatch',
  'reference_mismatch',
  'order_cancelled',
  'order_expired',
  'slot_full',
  'duplicate_payment',
  'unexpected_status',
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export function isPaymentStatus(value: unknown): value is PaymentStatus {
  return typeof value === 'string' && (PAYMENT_STATUSES as readonly string[]).includes(value);
}

/** A payment attempt that is still open: the customer may be on Chapa's page. */
export const LIVE_STATUSES: readonly PaymentStatus[] = ['created', 'pending'];

/** What Chapa's verify answer says, reduced to what we use (see src/server/payments/chapa.ts). */
export type VerifiedPayment = {
  /** Chapa's own status word, uppercase: SUCCESS, PENDING, FAILED, ... */
  status: string;
  chapaReference: string | null;
  merchantReference: string | null;
  /** In santim (Chapa's cents are the same unit); null if missing or not a whole number. */
  amountSantim: number | null;
  currency: string | null;
};

export type PaymentFacts = {
  status: PaymentStatus;
  merchantReference: string | null;
  providerReference: string | null;
  amountSantim: number;
};

export type OrderFacts = {
  status: string;
  totalSantim: number;
  expiresAt: Date | null;
  /** The order's delivery time has no room left for it (only asked when the order is past its payment time). */
  slotFull: boolean;
};

export type Judgement =
  /** Apply: mark the order paid. */
  | { outcome: 'paid' }
  /** Already paid or resolved: nothing to do. */
  | { outcome: 'already_paid' }
  | { outcome: 'pending' }
  | { outcome: 'failed'; status: 'failed' | 'cancelled' }
  | { outcome: 'review'; reason: ReviewReason };

const PENDING_WORDS = new Set(['PENDING', 'AUTH_NEEDED', 'OTP_NEEDED']);
const FAILED_WORDS = new Set(['FAILED', 'INCOMPLETE', 'BLOCKED']);

/**
 * Decides what a verify answer means for one payment attempt and its order
 * (CLAUDE.md "Payments and order status"). Only `SUCCESS` can pay, and only
 * when every one of these holds: the merchant reference is this attempt's;
 * Chapa's reference is the one we stored (if any); the currency is ETB; the
 * amount equals what we asked for and the order's total; and the order can
 * still take a payment (waiting, with its delivery time not lost). A success
 * that fails any check is never applied on its own: it goes to review with
 * the reason. Pure: the caller does the HTTP call and the saving.
 */
export function judgeVerification(input: {
  payment: PaymentFacts;
  order: OrderFacts;
  verified: VerifiedPayment;
  now: Date;
}): Judgement {
  const { payment, order, verified, now } = input;
  if (payment.status === 'paid') return { outcome: 'already_paid' };
  if (payment.status === 'resolved') return { outcome: 'already_paid' };

  const word = verified.status.toUpperCase();
  if (word !== 'SUCCESS') {
    if (PENDING_WORDS.has(word)) return { outcome: 'pending' };
    if (word === 'CANCELLED') return { outcome: 'failed', status: 'cancelled' };
    if (FAILED_WORDS.has(word)) return { outcome: 'failed', status: 'failed' };
    return { outcome: 'review', reason: 'unexpected_status' };
  }

  if (verified.merchantReference !== payment.merchantReference) return { outcome: 'review', reason: 'reference_mismatch' };
  if (
    payment.providerReference !== null &&
    verified.chapaReference !== null &&
    verified.chapaReference !== payment.providerReference
  ) {
    return { outcome: 'review', reason: 'reference_mismatch' };
  }
  if (verified.currency !== CURRENCY) return { outcome: 'review', reason: 'currency_mismatch' };
  if (
    verified.amountSantim === null ||
    verified.amountSantim !== payment.amountSantim ||
    verified.amountSantim !== order.totalSantim
  ) {
    return { outcome: 'review', reason: 'amount_mismatch' };
  }

  switch (order.status) {
    case 'pending_payment': {
      const pastTime = order.expiresAt !== null && order.expiresAt.getTime() <= now.getTime();
      // Like a bank transfer confirmed late: accepted while the delivery time still has room.
      if (pastTime && order.slotFull) return { outcome: 'review', reason: 'slot_full' };
      return { outcome: 'paid' };
    }
    case 'cancelled':
      return { outcome: 'review', reason: 'order_cancelled' };
    case 'expired':
      return { outcome: 'review', reason: 'order_expired' };
    default:
      // Already paid another way, packed, delivered, or a cash order: this money is a second payment.
      return { outcome: 'review', reason: 'duplicate_payment' };
  }
}

/** The part of Chapa's verify answer we keep (never the customer's details). */
export type StoredVerification = {
  status: string;
  chapaReference: string | null;
  merchantReference: string | null;
  amountSantim: number | null;
  currency: string | null;
  paymentMethod: string | null;
  processorReference: string | null;
  serviceFeeSantim: number | null;
  createdAt: string | null;
  updatedAt: string | null;
};
