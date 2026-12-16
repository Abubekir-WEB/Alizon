import { getTranslations } from 'next-intl/server';
import { getCachedProductVocabulary } from '@/server/catalog-cache';
import { logError } from '@/server/log-error';
import { RATE_LIMITS } from '@/server/rate-limit';
import { BudgetReached, chargeVoiceRequest, pauseVoice } from '@/server/voice/budget';
import { voiceConfigured, voiceProviders } from '@/server/voice/config';
import { ProviderBusy, ProviderFailed } from '@/server/voice/provider';
import { redactPersonalData } from '@/server/voice/redact';
import { answer, fromThisSite } from '../../request-checks';
import { localeOf, logVoice, voiceAllowed, voiceSessionKey } from '../voice-request';

// POST /api/voice/stt: one recording (form field "audio", at most 15 s and
// 1 MB) and "locale" (am or en: the languages Gemini Transcribe lists) in,
// the words out. The audio goes from memory to Google and is never stored or
// logged. Personal data in the words is removed before they go back
// (the browser sends them on to /api/assistant).

const MAX_BYTES = 1024 * 1024;
/** What phones record (MediaRecorder), as Gemini names it. */
const AUDIO_TYPES: Record<string, string> = {
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/mp4': 'audio/m4a',
  'audio/aac': 'audio/aac',
  'audio/wav': 'audio/wav',
};

export async function POST(request: Request): Promise<Response> {
  if (!fromThisSite(request)) return answer({ error: 'forbidden' }, 403);
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BYTES + 4096) return answer({ error: 'too_large' }, 413);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return answer({ error: 'bad_form' }, 400);
  }
  const locale = localeOf(form.get('locale'));
  const audio = form.get('audio');
  if (!locale || !(audio instanceof Blob)) return answer({ error: 'bad_request' }, 400);
  const t = await getTranslations({ locale, namespace: 'Voice' });
  if (!voiceConfigured()) return answer({ error: 'disabled', reply: t('errors.disabled') }, 503);
  const speech = voiceProviders().speech;
  if (!speech.listenLocales.includes(locale)) return answer({ error: 'language_not_supported', reply: t('typeOnly') }, 400);
  const mimeType = AUDIO_TYPES[audio.type.split(';')[0]?.trim().toLowerCase() ?? ''];
  if (!mimeType) return answer({ error: 'unsupported_audio' }, 415);
  if (audio.size === 0 || audio.size > MAX_BYTES) return answer({ error: 'too_large' }, 413);

  const started = Date.now();
  try {
    const sessionKey = await voiceSessionKey();
    if (!(await voiceAllowed(sessionKey, [RATE_LIMITS.speechPerSession]))) {
      return answer({ error: 'too_many', reply: t('errors.tooMany') }, 429);
    }
    await chargeVoiceRequest();
    const [bytes, vocabulary] = await Promise.all([audio.arrayBuffer(), getCachedProductVocabulary(locale)]);
    const { text } = await speech.transcribe({ audio: new Uint8Array(bytes), mimeType, locale, vocabulary });
    const clean = redactPersonalData(text.trim().slice(0, 300));
    const heard = clean.text.replace(/[\p{P}\s]/gu, '').length >= 2;
    await logVoice('voice.stt', { locale, bytes: audio.size, heard, personalData: clean.removed, ms: Date.now() - started });
    if (clean.removed) return answer({ text: clean.text, reply: t('reply.personalData') }, 200);
    if (!heard) return answer({ text: '', reply: t('reply.sayAgain') }, 200);
    return answer({ text: clean.text }, 200);
  } catch (error) {
    if (error instanceof ProviderBusy) {
      pauseVoice();
      return answer({ error: 'busy', reply: t('errors.busy') }, 503);
    }
    if (error instanceof BudgetReached) return answer({ error: 'budget', reply: t('errors.budget') }, 503);
    if (!(error instanceof ProviderFailed)) logError('voice stt', error);
    else await logVoice('voice.stt', { locale, failed: error.status, ms: Date.now() - started });
    return answer({ error: 'failed', reply: t('errors.failed') }, 502);
  }
}
