import { getTranslations } from 'next-intl/server';
import { type GateOption, LanguageGate } from '@/components/gate/language-gate';
import { LOCALE_STORAGE_KEY, LOCALES, localeCookieHeader } from '@/lib/locale-choice';
import type { TourContent } from '@/lib/tour';
import am from '../../../content/tour.am.json';
import en from '../../../content/tour.en.json';
import om from '../../../content/tour.om.json';

const TOURS: Record<(typeof LOCALES)[number], TourContent> = { am, om, en };

// A visitor whose cookie is gone but who chose before (stored copy): put the
// cookie back and go to their language before anything shows.
const restoreChoice = `(() => {
  try {
    const locale = localStorage.getItem(${JSON.stringify(LOCALE_STORAGE_KEY)});
    if (!${JSON.stringify(LOCALES)}.includes(locale)) return;
    document.cookie = ${JSON.stringify(localeCookieHeader('en'))}.replace('=en;', '=' + locale + ';');
    location.replace('/' + locale);
  } catch {}
})();`;

/**
 * The language gate: the first visit to the bare address. The prompt is in all
 * three languages at once, so nobody has to understand one first.
 */
export default async function GatePage() {
  const options: GateOption[] = await Promise.all(
    LOCALES.map(async (locale) => {
      const [names, tour] = await Promise.all([
        getTranslations({ locale, namespace: 'LanguageNames' }),
        getTranslations({ locale, namespace: 'Tour' }),
      ]);
      return {
        locale,
        name: names(locale),
        welcomeAudio: TOURS[locale].welcome.audio,
        text: {
          caption: TOURS[locale].welcome.caption,
          offer: tour('offer'),
          yes: tour('yes'),
          skip: tour('skip'),
          play: tour('play'),
        },
      };
    }),
  );
  const gate = await Promise.all(LOCALES.map((locale) => getTranslations({ locale, namespace: 'Gate' })));

  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: restoreChoice }} />
      <main id="main" className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-8">
        <p translate="no" className="text-center text-3xl font-semibold text-primary">
          Alizon
        </p>
        <LanguageGate options={options}>
          <div className="flex flex-col gap-1 text-center">
            <h1 className="flex flex-col text-2xl font-semibold leading-relaxed text-primary-container">
              {LOCALES.map((locale, i) => (
                <span key={locale} lang={locale}>
                  {gate[i]('prompt')}
                </span>
              ))}
            </h1>
            {LOCALES.map((locale, i) => (
              <p key={locale} lang={locale} className="leading-relaxed text-on-surface-variant">
                {gate[i]('hint')}
              </p>
            ))}
          </div>
        </LanguageGate>
      </main>
    </>
  );
}
