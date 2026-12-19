import { getMessages } from 'next-intl/server';
import { logError } from '@/server/log-error';
import { voiceStatus } from '@/server/voice/budget';
import { voiceProviders } from '@/server/voice/config';
import { answer } from '../../request-checks';
import { localeOf } from '../voice-request';

// GET /api/voice/status?locale=am: asked when the helper opens. Whether it is
// on today (key set, budget left, Google not busy), whether this language can
// be spoken and heard, and the helper's words in that language (next-intl runs
// on the server only, so the widget gets them here, not in every page).

export async function GET(request: Request): Promise<Response> {
  const locale = localeOf(new URL(request.url).searchParams.get('locale'));
  if (!locale) return answer({ error: 'bad_locale' }, 400);
  // The widget's words; the replies and questions are made on the server.
  const voice = (await getMessages({ locale })).Voice;
  const labels = {
    ...Object.fromEntries(Object.entries(voice).filter(([key]) => key !== 'reply' && key !== 'confirm')),
    sayAgain: voice.reply.sayAgain,
  };
  let status;
  try {
    status = await voiceStatus();
  } catch (error) {
    logError('voice status', error);
    status = { on: false, reason: 'busy' } as const;
  }
  const speech = voiceProviders().speech;
  return answer(
    {
      ...status,
      listen: speech.listenLocales.includes(locale),
      speak: speech.voiceLocales.includes(locale),
      labels,
    },
    200,
  );
}
