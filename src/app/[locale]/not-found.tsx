import { useTranslations } from 'next-intl';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { Link } from '@/i18n/navigation';
import { notFoundMetadata } from '@/lib/not-found-metadata';

// Applies when Next.js shows this page in place of a whole route. Pages that
// call notFound() in their content keep their own metadata, so they also
// return notFoundMetadata() for a missing item.
export const generateMetadata = notFoundMetadata;

// Shown for unknown addresses (see [...rest]/page.tsx) and unknown products or
// categories, in the language of the address. Next.js adds a noindex tag.
export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <>
      <ShopHeader path="/" deliveryLine={false} />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12 pt-6">
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        <p className="mt-2">{t('description')}</p>
        <Link
          href="/"
          className="inline-flex min-h-12 items-center text-primary underline underline-offset-4 hover:text-primary-container active:text-primary-container"
        >
          {t('home')}
        </Link>
      </PageMain>
    </>
  );
}
