import { getLocale, getTranslations } from 'next-intl/server';
import { CategoryGrid } from '@/components/shop/category-grid';
import { ShopHeader } from '@/components/shop/shop-header';
import { getCachedCategories } from '@/server/catalog-cache';

// The whole page must be prerendered (static HTML): the build fails if
// anything here starts to need request-time rendering.
export const ensureStatic = 'navigation';

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations('HomePage');
  const categories = await getCachedCategories(locale);

  return (
    <>
      <ShopHeader path="/" />
      <main id="main" className="mx-auto max-w-5xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('title')}</h1>
        <p className="mb-4 text-text-muted">{t('intro')}</p>
        <CategoryGrid categories={categories} />
      </main>
    </>
  );
}
