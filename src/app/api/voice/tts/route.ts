import { getTranslations } from 'next-intl/server';
import { logError } from '@/server/log-error';
import { RATE_LIMITS } from '@/server/rate-limit';
import { BudgetReached, chargeVoiceRequest } from '@/server/voice/budget';
import { voiceConfigured, voiceProviders } from '@/server/voice/config';
import { ProviderBusy, ProviderFailed } from '@/server/voice/provider';
import { redactPersonalData } from '@/server/voice/redact';
import { answer, fromThisSite } from '../../request-checks';
import { localeOf, logVoice, voiceAllowed, voiceSessionKey } from '../voice-request';

// POST /api/voice/tts: the helper's reply, spoken. Body {"text": "...",
// "locale": "am" | "en"} (Gemini TTS lists Amharic and English, not Afaan
// Oromoo). Answers audio/wav. The same words in the same language are kept in
// memory, so fixed replies ("Please say it again") cost Gemini once per server.

const MAX_TEXT = 300;
const CACHE_SIZE = 100;
// shortcut: per server instance, not shared; fine at this traffic, a shared store if replies repeat across many instances.
const spoken = new Map<string, Uint8Array>();
/** After Google's 429 on speech, replies stay silent this long, without calling or charging the budget (per instance). */
const SPEECH_PAUSE_MS = 10 * 60 * 1000;
let speechPausedUntil = 0;

export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: 'forbidden' }, 403);
  if (request.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'application/json') {
    return answer({ error: 'unsupported_media_type' }, 415);
  }
  let body: { text?: unknown; locale?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return answer({ error: 'bad_json' }, 400);
  }
  const locale = localeOf(body?.locale);
  const text = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!locale || !text || text.length > MAX_TEXT) return answer({ error: 'bad_request' }, 400);
  if (!voiceConfigured()) return answer({ error: 'disabled' }, 503);
  const speech = voiceProviders().speech;
  if (!speech.voiceLocales.includes(locale)) return answer({ error: 'language_not_supported' }, 400);
  // Replies never hold personal data; anything that looks like it is refused, not spoken.
  if (redactPersonalData(text).removed) return answer({ error: 'personal_data' }, 400);

  const key = `${locale}\n${text}`;
  const started = Date.now();
  try {
    const sessionKey = await voiceSessionKey();
    if (!(await voiceAllowed(sessionKey, [RATE_LIMITS.speechPerSession]))) return answer({ error: 'too_many' }, 429);
    let audio = spoken.get(key);
    if (!audio) {
      if (Date.now() < speechPausedUntil) throw new ProviderBusy();
      await chargeVoiceRequest();
      audio = (await speech.synthesize({ text, locale })).audio;
      if (spoken.size >= CACHE_SIZE) spoken.delete(spoken.keys().next().value as string);
      spoken.set(key, audio);
    }
    await logVoice('voice.tts', { locale, chars: text.length, bytes: audio.byteLength, ms: Date.now() - started });
    return new Response(audio as BodyInit, { headers: { 'content-type': 'audio/wav', 'cache-control': 'private, max-age=3600' } });
  } catch (error) {
    const t = await getTranslations({ locale, namespace: 'Voice' });
    // Pause speech only, not the helper: the speech model's free daily limit is far lower, and a reply without sound still reads fine.
    if (error instanceof ProviderBusy) {
      if (Date.now() >= speechPausedUntil) speechPausedUntil = Date.now() + SPEECH_PAUSE_MS; // a refusal during the pause doesn't extend it
      return answer({ error: 'busy', reply: t('errors.busy') }, 503);
    }
    if (error instanceof BudgetReached) return answer({ error: 'budget', reply: t('errors.budget') }, 503);
    if (!(error instanceof ProviderFailed)) logError('voice tts', error);
    else await logVoice('voice.tts', { locale, failed: error.status, ms: Date.now() - started });
    return answer({ error: 'failed' }, 502);
  }
}
