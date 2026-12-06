import { locale as rootLocale } from 'next/root-params';
import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { routing } from './routing';

/**
 * Per-request i18n config for next-intl.
 *
 * The locale comes from the `[locale]` root segment via `next/root-params`
 * (Next.js 16.3+), not from request headers, so pages can stay static with
 * Cache Components. `next/root-params` does not work in Route Handlers or
 * Server Actions: there, pass the locale explicitly, e.g.
 * `getTranslations({ locale, namespace })`.
 */
export default getRequestConfig(async ({ locale: explicitLocale }) => {
  const candidate = explicitLocale ?? (await rootLocale());
  const locale = hasLocale(routing.locales, candidate)
    ? candidate
    : routing.defaultLocale;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
    timeZone: 'Africa/Addis_Ababa',
  };
});
