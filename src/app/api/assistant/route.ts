import { getTranslations } from 'next-intl/server';
import { readCart, readDeliveryZone, readOrderAccess, writeCart, writeDeliveryZone, writeReorderSummary } from '@/actions/request';
import { logError } from '@/server/log-error';
import { RATE_LIMITS } from '@/server/rate-limit';
import { MAX_TEXT, runAssistant } from '@/server/voice/assistant';
import { chargeVoiceRequest } from '@/server/voice/budget';
import { voiceConfigured, voiceProviders } from '@/server/voice/config';
import { answer, fromThisSite } from '../request-checks';
import { localeOf, logVoice, voiceAllowed, voiceSessionKey } from '../voice/voice-request';

// POST /api/assistant: one turn of the shopping helper (src/server/voice/assistant.ts).
// Body: {"locale": "am", "text": "...", "history": [...], "pending"?, "confirm"?, "tap"?, "chosenSlotId"?}.
// Answers {status, reply, actions, confirm?}; saves the cart and delivery-area
// cookies the turn changed, like /api/cart.

const MAX_BODY_LENGTH = 8 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: 'forbidden' }, 403);
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return answer({ error: 'unsupported_media_type' }, 415);
  }
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_LENGTH) return answer({ error: 'too_large' }, 413);
  const raw = await request.text();
  if (raw.length > MAX_BODY_LENGTH) return answer({ error: 'too_large' }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('not an object');
  } catch {
    return answer({ error: 'bad_json' }, 400);
  }
  const locale = localeOf(body.locale);
  if (!locale) return answer({ error: 'bad_locale' }, 400);
  const input = Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'locale'));
  const t = await getTranslations({ locale, namespace: 'Voice' });

  if (!voiceConfigured()) return answer({ status: 'disabled', reply: t('errors.disabled'), actions: [] }, 503);
  const started = Date.now();
  try {
    const sessionKey = await voiceSessionKey();
    if (!(await voiceAllowed(sessionKey, [RATE_LIMITS.voicePerSession, RATE_LIMITS.voicePerSessionDay]))) {
      return answer({ status: 'too_many', reply: t('errors.tooMany'), actions: [] }, 429);
    }
    const [cart, zoneId, orderAccess] = await Promise.all([readCart(), readDeliveryZone(), readOrderAccess()]);
    const result = await runAssistant(input, { locale, cart, zoneId, sessionKey, orderAccess }, { llm: voiceProviders().llm, charge: () => chargeVoiceRequest() });
    if (result.effects.cart) await writeCart(result.effects.cart);
    // After the cart: writing the cart forgets an older summary.
    if (result.effects.reorder) await writeReorderSummary(result.effects.reorder);
    if (result.effects.zoneId) await writeDeliveryZone(result.effects.zoneId);
    await logVoice('voice.turn', {
      locale,
      status: result.status,
      tools: result.tools.join(' '),
      modelCalls: result.modelCalls,
      chars: typeof input.text === 'string' ? Math.min(input.text.length, MAX_TEXT) : 0,
      ms: Date.now() - started,
    });
    return answer({ status: result.status, reply: result.reply, actions: result.actions, confirm: result.confirm }, 200);
  } catch (error) {
    logError('voice assistant', error);
    return answer({ status: 'failed', reply: t('errors.failed'), actions: [] }, 500);
  }
}
