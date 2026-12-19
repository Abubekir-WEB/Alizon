import type { Metadata, Viewport } from 'next';
import { getTranslations } from 'next-intl/server';
import { LOCALES } from '@/lib/locale-choice';
import { fontVariables } from '../fonts';
import '../globals.css';

// The language gate at the bare address (DESIGN.md §10) has its own root
// layout: it is outside the /am, /om, /en pages, in all three languages at once.
export async function generateMetadata(): Promise<Metadata> {
  const descriptions = await Promise.all(
    LOCALES.map(async (locale) => (await getTranslations({ locale, namespace: 'Metadata' }))('description')),
  );
  return {
    title: 'Alizon',
    description: descriptions.join(' · '),
    ...(process.env.NEXT_PUBLIC_SITE_URL ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL) } : {}),
    // Search engines see the three language versions, with this page as the default.
    alternates: { canonical: '/', languages: { am: '/am', om: '/om', en: '/en', 'x-default': '/' } },
  };
}

export const viewport: Viewport = { themeColor: process.env.THEME_COLOR };

export default function GateLayout({ children }: LayoutProps<'/'>) {
  // English as the page language; every prompt and button carries its own.
  return (
    <html lang="en" className={fontVariables}>
      <body className="min-h-dvh bg-surface text-on-surface antialiased">{children}</body>
    </html>
  );
}
