import type { Metadata } from 'next';
import { useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { ShopHeader } from '@/components/shop/shop-header';
import { Link } from '@/i18n/navigation';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('NotFound');
  return { title: t('title') };
}

// Shown for unknown addresses (see [...rest]/page.tsx) and unknown products or
// categories, in the language of the address. Next.js adds a noindex tag.
export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <>
      <ShopHeader path="/" />
      <main id="main" className="mx-auto max-w-5xl px-4 pb-12 pt-6">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('title')}</h1>
        <p className="mt-2">{t('description')}</p>
        <Link href="/" className="inline-flex min-h-12 items-center text-primary underline underline-offset-4">
          {t('home')}
        </Link>
      </main>
    </>
  );
}
