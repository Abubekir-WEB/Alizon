import { getTranslations } from 'next-intl/server';

// Placeholder home page. Replace when the storefront is built.
export default async function HomePage() {
  const t = await getTranslations('HomePage');

  return (
    <main className="mx-auto flex min-h-dvh max-w-screen-sm flex-col items-center justify-center gap-3 px-4 text-center">
      {/* Brand wordmark: the same in every locale (DESIGN.md §3). */}
      <p className="text-4xl font-semibold text-primary">Alizon</p>
      <h1 className="text-xl text-text">{t('comingSoon')}</h1>
    </main>
  );
}
