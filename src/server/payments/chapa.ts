import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { type StoredVerification, type VerifiedPayment } from '@/lib/payments';
import { chapaApiBase, chapaSecretKey, usesChapaStandIn } from './config';

// Chapa's API (v2, docs.chapa.global): start a hosted checkout, verify a
// payment, check a webhook signature. Built on fetch, no extra package. Never
// logs or returns a key or an Authorization header; errors carry only a kind,
// an HTTP status and Chapa's error code.

const TIMEOUT_MS = 10_000;

/** What went wrong calling Chapa. `timeout` and `network`: the answer may have been lost, so the same Idempotency-Key must be reused. */
export class ChapaError extends Error {
  constructor(
    readonly kind: 'timeout' | 'network' | 'http' | 'bad_response' | 'not_configured',
    readonly httpStatus: number | null = null,
    /** Chapa's `error.code` (e.g. INVALID_STATE), not its message. */
    readonly code: string | null = null,
  ) {
    super(`Chapa call failed: ${kind}${httpStatus ? ` ${httpStatus}` : ''}${code ? ` ${code}` : ''}`);
    this.name = 'ChapaError';
  }
}

export type InitializeInput = {
  amountSantim: number;
  merchantReference: string;
  idempotencyKey: string;
  returnUrl: string;
  callbackUrl: string;
  /** Shown to staff in the Chapa dashboard. */
  meta: Record<string, string>;
};

export type InitializeResult = {
  checkoutUrl: string;
  createdAt: Date | null;
  expiresAt: Date | null;
};

export type VerifyResult =
  | { kind: 'found'; httpStatus: number; verified: VerifiedPayment; stored: StoredVerification }
  | { kind: 'not_found'; httpStatus: number };

/** The two calls we make to Chapa. Tests give the server functions a stand-in with this shape. */
export type ChapaApi = {
  initialize(input: InitializeInput): Promise<InitializeResult>;
  verify(reference: string): Promise<VerifyResult>;
};

async function call(path: string, init: { method: 'GET' | 'POST'; headers?: Record<string, string>; body?: string }) {
  const key = chapaSecretKey();
  if (key === null) throw new ChapaError('not_configured');
  let response: Response;
  try {
    response = await fetch(`${chapaApiBase()}${path}`, {
      method: init.method,
      headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', ...init.headers },
      body: init.body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    throw new ChapaError(name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'network');
  }
  let json: unknown = null;
  try {
    json = await response.json();
  } catch {
    // Not JSON (a gateway error page): handled below by the status.
  }
  return { response, json };
}

function errorCode(json: unknown): string | null {
  const parsed = z.object({ error: z.object({ code: z.string() }) }).safeParse(json);
  return parsed.success ? parsed.data.error.code : null;
}

const initializeAnswer = z.object({
  status: z.literal('success'),
  data: z.object({
    checkout_url: z.string().min(1),
    created_at: z.string().nullish(),
    expires_at: z.string().nullish(),
  }),
});

function dateOrNull(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Whether an address Chapa sent back may be opened for the customer: HTTPS on
 * Chapa's own domains (so a wrong answer can't send a shopper elsewhere), or,
 * with the test stand-in, that stand-in's own address.
 */
export function isTrustedCheckoutUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (usesChapaStandIn()) return parsed.origin === new URL(chapaApiBase()).origin;
  const host = parsed.hostname.toLowerCase();
  return parsed.protocol === 'https:' && (host === 'chapa.global' || host.endsWith('.chapa.global') || host === 'chapa.co' || host.endsWith('.chapa.co'));
}

/**
 * POST /v2/payments/hosted. `amount` is an integer in cents, the same unit as
 * our santim. The Idempotency-Key is required by Chapa; the same key replays
 * the first answer, so retrying a start whose answer was lost is safe.
 */
async function initialize(input: InitializeInput): Promise<InitializeResult> {
  if (!Number.isSafeInteger(input.amountSantim) || input.amountSantim < 100) {
    throw new ChapaError('bad_response', null, 'AMOUNT_TOO_SMALL');
  }
  const { response, json } = await call('/v2/payments/hosted', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': input.idempotencyKey },
    body: JSON.stringify({
      amount: input.amountSantim,
      currency: 'ETB',
      merchant_reference: input.merchantReference,
      return_url: input.returnUrl,
      callback_url: input.callbackUrl,
      meta: input.meta,
    }),
  });
  if (!response.ok) throw new ChapaError('http', response.status, errorCode(json));
  const parsed = initializeAnswer.safeParse(json);
  if (!parsed.success) throw new ChapaError('bad_response', response.status);
  const { checkout_url, created_at, expires_at } = parsed.data.data;
  if (!isTrustedCheckoutUrl(checkout_url)) throw new ChapaError('bad_response', response.status, 'UNTRUSTED_CHECKOUT_URL');
  return { checkoutUrl: checkout_url, createdAt: dateOrNull(created_at), expiresAt: dateOrNull(expires_at) };
}

const text = z.string().nullish();
const verifyAnswer = z.object({
  status: z.string(),
  data: z.object({
    status: z.string(),
    chapa_reference: text,
    merchant_reference: text,
    // Old examples in Chapa's docs spell it "merchant_referece".
    merchant_referece: text,
    amount: z.union([z.number(), z.string()]),
    currency: z.string(),
    payment_method: text,
    processor_reference: text,
    service_fee: z.union([z.number(), z.string()]).nullish(),
    created_at: text,
    updated_at: text,
  }),
});

/** Chapa's amounts are whole cents; anything else (a fraction, text) is not an amount we accept. */
function wholeCents(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const number = typeof value === 'string' ? (/^\d{1,15}$/.test(value.trim()) ? Number(value.trim()) : Number.NaN) : value;
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

/**
 * GET /v2/payments/{reference}/verify, with our merchant reference. A 404 is
 * "not found" (also what a payment just created may answer for a moment); any
 * other failure throws. Only an allow-list of the answer is kept.
 */
async function verify(reference: string): Promise<VerifyResult> {
  const { response, json } = await call(`/v2/payments/${encodeURIComponent(reference)}/verify`, { method: 'GET' });
  if (response.status === 404) return { kind: 'not_found', httpStatus: 404 };
  if (!response.ok) throw new ChapaError('http', response.status, errorCode(json));
  const parsed = verifyAnswer.safeParse(json);
  // The top-level status only says the API call worked (Chapa's docs); the payment's status is data.status.
  if (!parsed.success || parsed.data.status !== 'success') throw new ChapaError('bad_response', response.status);
  const data = parsed.data.data;
  const verified: VerifiedPayment = {
    status: data.status.toUpperCase(),
    chapaReference: data.chapa_reference ?? null,
    merchantReference: data.merchant_reference ?? data.merchant_referece ?? null,
    amountSantim: wholeCents(data.amount),
    currency: data.currency.toUpperCase(),
  };
  const stored: StoredVerification = {
    ...verified,
    paymentMethod: data.payment_method ?? null,
    processorReference: data.processor_reference ?? null,
    serviceFeeSantim: wholeCents(data.service_fee),
    createdAt: data.created_at ?? null,
    updatedAt: data.updated_at ?? null,
  };
  return { kind: 'found', httpStatus: response.status, verified, stored };
}

/** The real Chapa. */
export const chapaApi: ChapaApi = { initialize, verify };

/**
 * Checks a webhook's `x-chapa-signature` header (Chapa's docs, "Chapa
 * Signature"): the lowercase hex HMAC-SHA256 of the exact raw request body,
 * keyed with the webhook secret, compared in constant time. Call it before
 * parsing the body. A missing, malformed or wrong value is false.
 */
export function chapaSignatureValid(rawBody: Uint8Array, header: string | null | undefined, webhookSecret: string): boolean {
  const given = header?.trim() ?? '';
  if (!/^[0-9a-fA-F]{64}$/.test(given)) return false;
  const expected = createHmac('sha256', webhookSecret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(given, 'hex'));
}
