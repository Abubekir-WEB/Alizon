import { getLocale, getTranslations } from 'next-intl/server';
import { CategoryGrid } from '@/components/shop/category-grid';
import { PageMain } from '@/components/shop/page-main';
import { ShopHeader } from '@/components/shop/shop-header';
import { getCachedCategories } from '@/server/catalog-cache';

// Static HTML and static link prefetches; only the header's delivery line (the
// area cookie, inside <Suspense>) renders on request.
export const ensureStatic = 'prefetch';

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations('HomePage');
  const categories = await getCachedCategories(locale);

  return (
    <>
      <ShopHeader path="/" />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-dark">{t('title')}</h1>
        <p className="mb-4 text-text-muted">{t('intro')}</p>
        {/* No categories yet, e.g. a new shop before its catalog is added. */}
        {categories.length > 0 ? <CategoryGrid categories={categories} /> : <p>{t('empty')}</p>}
      </PageMain>
    </>
  );
}
