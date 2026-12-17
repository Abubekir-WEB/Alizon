import 'server-only';
import { z } from 'zod';
import { keyedHash, safeEqual } from '@/server/keyed-hash';
import { VOICE_MAX_QUANTITY } from './definitions';

// "Add 2 × Rice 1 kg, ETB 300.00?" (docs/milestone-8-plan.md §6): a cart change
// or the way to checkout waits for the shopper's Yes. The server, not the
// model, makes the question and this token: signed (APP_SECRET), tied to the
// voice session, valid for 2 minutes. The Yes runs the action again through
// the cart's own checks, with the prices of that moment.

const LIFETIME_MS = 2 * 60 * 1000;
const PURPOSE = 'voice-confirm';

const id = z.int().positive().max(2_147_483_647);
export const confirmedActionSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('add'), productId: id, quantity: z.int().min(1).max(VOICE_MAX_QUANTITY) }),
  z.strictObject({ type: z.literal('set'), productId: id, quantity: z.int().min(0).max(VOICE_MAX_QUANTITY) }),
  z.strictObject({ type: z.literal('checkout'), slotId: id.nullable() }),
  // The order number stays between the server and this browser (never in what the model sees).
  z.strictObject({ type: z.literal('reorder'), number: z.string().max(40) }),
]);
export type ConfirmedAction = z.infer<typeof confirmedActionSchema>;

export function signConfirmation(action: ConfirmedAction, sessionKey: string, now: number = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ action, expiresAt: now + LIFETIME_MS })).toString('base64url');
  return `${payload}.${keyedHash(PURPOSE, `${sessionKey}\n${payload}`)}`;
}

/** The action, if the token is ours, for this session and not expired. */
export function readConfirmation(token: unknown, sessionKey: string, now: number = Date.now()): ConfirmedAction | null {
  if (typeof token !== 'string' || token.length > 1000) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra !== undefined) return null;
  if (!safeEqual(signature, keyedHash(PURPOSE, `${sessionKey}\n${payload}`))) return null;
  try {
    const { action, expiresAt } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      action: unknown;
      expiresAt: unknown;
    };
    if (typeof expiresAt !== 'number' || now > expiresAt) return null;
    return confirmedActionSchema.parse(action);
  } catch {
    return null;
  }
}
