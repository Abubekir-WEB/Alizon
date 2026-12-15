import 'server-only';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@/db/client';
import { paymentWebhookEvents } from '@/db/schema';
import { isMerchantReference } from '@/lib/payments';
import { logError } from '../log-error';
import { verifyChapaPayment } from './apply';
import { type ChapaApi, chapaSignatureValid } from './chapa';
import { type ChapaMode, chapaMode, chapaWebhookSecret } from './config';

// Chapa's payment webhook (Milestone 5). What Chapa's docs say, and what this
// does with it:
// - The sender is checked with the `x-chapa-signature` header: the lowercase
//   hex HMAC-SHA256 of the exact raw body, keyed with the webhook secret
//   (constant-time compare, before the body is parsed). Wrong or missing: 401
//   and nothing is saved.
// - Chapa may send the same event more than once, out of order, and retries
//   after a non-200 answer. So an event is saved once (its body's SHA-256 and
//   the mode are unique), answered with 200 at once, and acted on by asking
//   Chapa's verify endpoint about the payment: the webhook's own amount and
//   status are never used to decide anything.
// - `mode` ("test" or "live") must be the mode this shop runs in.

/** Webhook bodies are small; anything bigger is not Chapa's. */
export const WEBHOOK_MAX_BYTES = 64 * 1024;

/** Outcomes of a delivery whose check with Chapa didn't reach an answer (null: still running or stopped). */
const RETRY_OUTCOMES: readonly (string | null)[] = [null, 'pending', 'not_found', 'error', 'verify_failed'];

export type WebhookResult = {
  httpStatus: 200 | 401 | 413 | 503;
  /** Short word for the response body and the tests. */
  outcome: string;
  /** Work to run after the response is sent (asking Chapa and applying the answer). */
  followUp?: () => Promise<void>;
};

const eventSchema = z.object({
  webhook_type: z.string().max(40).nullish(),
  event: z.string().max(80).nullish(),
  mode: z.string().max(20).nullish(),
  merchant_reference: z.string().max(80).nullish(),
  chapa_reference: z.string().max(120).nullish(),
});

export type WebhookContext = {
  chapa?: ChapaApi;
  now?: Date;
  /** Tests give their own; otherwise the environment's. */
  webhookSecret?: string | null;
  mode?: ChapaMode;
};

export async function handleChapaWebhook(
  input: { rawBody: Uint8Array; signature: string | null | undefined },
  context: WebhookContext = {},
): Promise<WebhookResult> {
  if (input.rawBody.byteLength > WEBHOOK_MAX_BYTES) return { httpStatus: 413, outcome: 'too_large' };
  const secret = context.webhookSecret === undefined ? chapaWebhookSecret() : context.webhookSecret;
  if (secret === null) {
    logError('chapa webhook', new Error('CHAPA_WEBHOOK_SECRET is not set'));
    return { httpStatus: 503, outcome: 'not_configured' };
  }
  if (!chapaSignatureValid(input.rawBody, input.signature, secret)) return { httpStatus: 401, outcome: 'bad_signature' };

  const now = context.now ?? new Date();
  const ourMode = context.mode ?? chapaMode();
  const bodyHash = createHash('sha256').update(input.rawBody).digest('hex');

  let parsed: z.infer<typeof eventSchema> | null = null;
  try {
    const result = eventSchema.safeParse(JSON.parse(Buffer.from(input.rawBody).toString('utf8')));
    parsed = result.success ? result.data : null;
  } catch {
    parsed = null;
  }
  const mode = parsed?.mode === 'test' || parsed?.mode === 'live' ? parsed.mode : 'unknown';
  const reference = parsed?.merchant_reference ?? null;

  const db = getDb();
  const [saved] = await db
    .insert(paymentWebhookEvents)
    .values({
      bodyHash,
      mode,
      event: parsed?.event ?? null,
      merchantReference: reference,
      chapaReference: parsed?.chapa_reference ?? null,
      receivedAt: now,
    })
    .onConflictDoNothing({ target: [paymentWebhookEvents.mode, paymentWebhookEvents.bodyHash] })
    .returning({ id: paymentWebhookEvents.id });
  let eventId = saved?.id;
  if (eventId === undefined) {
    // The same delivery again: done if the first one reached an answer; if its check with
    // Chapa failed (timeout, "not found" for a moment, a stopped follow-up), check again.
    const [first] = await db
      .select({ id: paymentWebhookEvents.id, outcome: paymentWebhookEvents.outcome })
      .from(paymentWebhookEvents)
      .where(and(eq(paymentWebhookEvents.mode, mode), eq(paymentWebhookEvents.bodyHash, bodyHash)))
      .limit(1);
    if (!first || !RETRY_OUTCOMES.includes(first.outcome)) return { httpStatus: 200, outcome: 'duplicate' };
    eventId = first.id;
  }
  const savedId = eventId;

  const finish = async (outcome: string) => {
    await db.update(paymentWebhookEvents).set({ outcome, processedAt: new Date() }).where(eq(paymentWebhookEvents.id, savedId));
  };

  if (!parsed) {
    await finish('ignored_unreadable');
    return { httpStatus: 200, outcome: 'ignored_unreadable' };
  }
  if (mode !== ourMode) {
    await finish('ignored_mode');
    return { httpStatus: 200, outcome: 'ignored_mode' };
  }
  if (parsed.webhook_type !== 'payment' || !parsed.event?.startsWith('payment.')) {
    await finish('ignored_event');
    return { httpStatus: 200, outcome: 'ignored_event' };
  }
  if (!isMerchantReference(reference)) {
    await finish('ignored_reference');
    return { httpStatus: 200, outcome: 'ignored_reference' };
  }

  return {
    httpStatus: 200,
    outcome: 'accepted',
    followUp: async () => {
      try {
        const result = await verifyChapaPayment({ merchantReference: reference }, { source: 'webhook', chapa: context.chapa, now });
        await finish(result.status);
      } catch (error) {
        logError('chapa webhook, verify', error);
        await finish('verify_failed').catch(() => undefined);
      }
    },
  };
}
