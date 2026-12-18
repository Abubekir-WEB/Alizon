import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { BuyAgainShelf } from '@/components/shop/buy-again-shelf';
import { CategoryGrid } from '@/components/shop/category-grid';
import { ProductGrid } from '@/components/shop/product-card';
import { bestSellers } from '@/components/shop/product-browser';
import { PageMain } from '@/components/shop/page-main';
import { ShopBanner } from '@/components/shop/shop-banner';
import { ShopHeader } from '@/components/shop/shop-header';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { getCachedCategories, getCachedShopProducts } from '@/server/catalog-cache';

// Static HTML and static link prefetches; only the header's delivery line and a
// holiday banner's delivery line (the area cookie) and Buy again (the order
// cookies), inside <Suspense>, render on request.
export const ensureStatic = 'prefetch';

const BEST_SELLERS_COUNT = 8;

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations('HomePage');
  const browse = await getTranslations('Browse');
  const [categories, popular] = await Promise.all([
    getCachedCategories(locale),
    getCachedShopProducts(locale).then((items) => bestSellers(items, BEST_SELLERS_COUNT)),
  ]);

  return (
    <>
      <ShopHeader path="/" />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('title')}</h1>
        <p className="mb-4 text-on-surface-variant">{t('intro')}</p>
        <ShopBanner placement="home_hero" className="mb-6" />
        {/* No categories yet, e.g. a new shop before its catalog is added. */}
        {categories.length > 0 ? <CategoryGrid categories={categories} /> : <p>{t('empty')}</p>}
        <Suspense fallback={null}>
          <BuyAgainShelf />
        </Suspense>
        {popular.length > 0 && (
          <section aria-labelledby="best-sellers-title" className="mt-8">
            <h2 id="best-sellers-title" className="mb-3 text-xl font-semibold text-primary-container">
              {browse('bestSellers')}
            </h2>
            <ProductGrid products={popular} />
            <Link href="/products?sort=best" className={`${textLink} mt-2`}>
              {t('seeAllBestSellers')}
            </Link>
          </section>
        )}
      </PageMain>
    </>
  );
}
