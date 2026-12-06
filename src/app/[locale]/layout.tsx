import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { locale as rootLocale } from 'next/root-params';
import { hasLocale } from 'next-intl';
import { routing } from '@/i18n/routing';
import '../globals.css';

export const metadata: Metadata = {
  title: 'Alizon',
};

// Cache Components requires at least one value per root param at build time.
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

// No web fonts are loaded on purpose (DESIGN.md §6 and §8): the system font
// stack in globals.css covers Latin and Ethiopic script.
//
// No NextIntlClientProvider yet: when a Client Component needs translations,
// wrap it with a provider that passes only the namespaces it uses, so we don't
// send every translation to slow phones.
export default async function LocaleLayout({
  children,
}: LayoutProps<'/[locale]'>) {
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) notFound();

  return (
    <html lang={locale}>
      <body className="min-h-dvh bg-background text-text antialiased">{children}</body>
    </html>
  );
}
