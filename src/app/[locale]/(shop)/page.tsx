import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { CartBar } from '@/components/cart/cart-bar';
import { BuyAgainShelf } from '@/components/shop/buy-again-shelf';
import { CategoryChip, CategoryTile } from '@/components/shop/category-links';
import { HomeFacts } from '@/components/shop/home-facts';
import { HomeHero } from '@/components/shop/home-hero';
import { ProductGrid } from '@/components/shop/product-card';
import { bestSellers } from '@/components/shop/product-browser';
import { PageMain } from '@/components/shop/page-main';
import { SectionHeading } from '@/components/shop/section-heading';
import { ShopHeader } from '@/components/shop/shop-header';
import { ArrowForwardIcon } from '@/components/ui/icons';
import { pillPrimary } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { getCachedCategories, getCachedShopProducts } from '@/server/catalog-cache';

// Static HTML and static link prefetches; only the delivery lines (the area
// cookie) and Buy again (the order cookies), inside <Suspense>, render on request.
// The sections follow Stitch's home (docs/stitch-home-step1.md).
export const ensureStatic = 'prefetch';

const BEST_SELLERS_COUNT = 8;

export default async function HomePage() {
  const locale = await getLocale();
  const t = await getTranslations('HomePage');
  const browse = await getTranslations('Browse');
  const header = await getTranslations('Header');
  const checkout = await getTranslations('Checkout');
  const [categories, popular] = await Promise.all([
    getCachedCategories(locale),
    getCachedShopProducts(locale).then((items) => bestSellers(items, BEST_SELLERS_COUNT)),
  ]);

  return (
    <>
      <ShopHeader path="/" />
      <PageMain className="mx-auto flex w-full max-w-page flex-col gap-section px-page-margin pt-gutter-lg lg:px-gutter-xl lg:py-section">
        <HomeHero bestSellersId={popular.length > 0 ? 'best-sellers' : null} />
        {/* No categories yet, e.g. a new shop before its catalog is added: the message, no section. */}
        {categories.length > 0 ? (
          <section aria-labelledby="categories-title" className="flex flex-col gap-gutter-md">
            <SectionHeading id="categories-title" title={t('title')} />
            {/* Chips in a row that scrolls sideways below 1024 px, tiles from there. */}
            <ul
              data-tour="categories"
              className="no-scrollbar -mx-page-margin flex gap-gutter-sm overflow-x-auto px-page-margin pb-gutter-xs lg:hidden"
            >
              {categories.map((category) => (
                <li key={category.slug} className="flex">
                  <CategoryChip category={category} />
                </li>
              ))}
            </ul>
            <ul data-tour="categories" className="grid grid-cols-6 gap-gutter-md max-lg:hidden">
              {categories.map((category) => (
                <li key={category.slug} className="flex *:flex-1">
                  <CategoryTile category={category} />
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <p className="font-body text-body-md text-on-surface-variant">{t('empty')}</p>
        )}
        <Suspense fallback={null}>
          <BuyAgainShelf />
        </Suspense>
        {popular.length > 0 && (
          <section id="best-sellers" aria-labelledby="best-sellers-title" className="flex flex-col gap-gutter-md">
            <SectionHeading
              id="best-sellers-title"
              title={browse('bestSellers')}
              seeAll={{ href: '/products?sort=best', label: t('seeAllBestSellers') }}
            />
            {/* The first row a phone sees loads at once (DESIGN.md §8: lazy below the fold). */}
            <ProductGrid products={popular} eager={2} />
          </section>
        )}
        <HomeFacts />
      </PageMain>
      <CartBar countTemplate={header('cartCount', { count: '{count}' })}>
        {/* No prefetch: it would bring the checkout's script to the home page (DESIGN.md §8). */}
        <Link href="/checkout" prefetch={false} className={pillPrimary}>
          {checkout('title')}
          <ArrowForwardIcon className="size-4.5 shrink-0" />
        </Link>
      </CartBar>
    </>
  );
}
