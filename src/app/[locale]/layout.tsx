import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { locale as rootLocale } from 'next/root-params';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { routing } from '@/i18n/routing';
import '../globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Metadata');
  return {
    // Pages set their own title ("White teff · Alizon"); the wordmark is the same in every language.
    title: { template: '%s · Alizon', default: 'Alizon' },
    description: t('description'),
  };
}

// Cache Components requires at least one value per root param at build time.
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// No web fonts (DESIGN.md §6, §8). The provider gives next-intl's `Link` (a
// client component inside) the current locale; without it every page fails to
// render. It sends no messages to the browser (`messages={null}`): a client
// component that needs text gets its own provider with only its namespaces.
export default async function LocaleLayout({ children }: LayoutProps<'/[locale]'>) {
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) notFound();

  return (
    <html lang={locale}>
      <body className="min-h-dvh bg-background text-text antialiased">
        <NextIntlClientProvider locale={locale} messages={null}>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
