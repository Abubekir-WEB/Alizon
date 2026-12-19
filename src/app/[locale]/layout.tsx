import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { locale as rootLocale } from 'next/root-params';
import { hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { dismissMenusScript } from '@/components/shop/dismiss-menus-script';
import { type TourLabels } from '@/components/tour/tour-engine';
import { TourLoader } from '@/components/tour/tour-loader';
import { routing } from '@/i18n/routing';
import { fontVariables } from '../fonts';
import '../globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Metadata');
  return {
    // Pages set their own title ("White teff · Alizon"); the wordmark is the same in every language.
    title: { template: '%s · Alizon', default: 'Alizon' },
    description: t('description'),
  };
}

// The phone's address bar takes the header's color. next.config.ts reads it
// from globals.css at build time, the only place colors are defined.
export const viewport: Viewport = { themeColor: process.env.THEME_COLOR };

// Cache Components requires at least one value per root param at build time.
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// Fonts: src/app/fonts.ts (DESIGN.md §6, §8). No NextIntlClientProvider: next-intl runs on
// the server only, so its message code never reaches the phone (about 10 KB
// gzipped, DESIGN.md §8). A Client Component that needs text gets its own
// provider with only its namespaces; links use our server Link (src/i18n/link.tsx).
export default async function LocaleLayout({ children }: LayoutProps<'/[locale]'>) {
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) notFound();

  return (
    <html lang={locale} className={fontVariables}>
      <body className="min-h-dvh bg-surface text-on-surface antialiased">
        {children}
        <script dangerouslySetInnerHTML={{ __html: dismissMenusScript }} />
        <ErrorText />
        <TourLoader locale={locale} labels={await tourLabels()} />
      </body>
    </html>
  );
}

/**
 * The error page's words in this page's language, for src/app/[locale]/error.tsx,
 * which loads on every page: kept here so it carries no text (DESIGN.md §8).
 */
async function ErrorText() {
  const t = await getTranslations('Errors');
  return (
    <div id="error-text" hidden data-title={t('title')} data-text={t('text')} data-retry={t('retry')} data-home={t('home')} />
  );
}

/** The tour's buttons and status lines in this page's language (the tour itself loads only when it opens). */
async function tourLabels(): Promise<TourLabels> {
  const t = await getTranslations('Tour');
  const keys = ['label', 'offer', 'yes', 'skip', 'next', 'back', 'finish', 'close', 'mute', 'unmute', 'play', 'resume', 'missing', 'loading'] as const;
  return { ...(Object.fromEntries(keys.map((key) => [key, t(key)])) as Omit<TourLabels, 'progress'>), progress: t.raw('progress') as string };
}
