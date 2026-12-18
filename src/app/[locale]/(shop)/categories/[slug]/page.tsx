import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { Breadcrumbs } from '@/components/shop/breadcrumbs';
import { PageMain } from '@/components/shop/page-main';
import { ProductBrowser } from '@/components/shop/product-browser';
import { ShopBanner } from '@/components/shop/shop-banner';
import { ShopHeader } from '@/components/shop/shop-header';
import { ProductGridSkeleton } from '@/components/shop/skeletons';
import { notFoundMetadata } from '@/lib/not-found-metadata';
import { NO_FILTERS } from '@/lib/product-filters';
import { getCachedCategory, getCachedCategorySlugs, getCachedShopProducts } from '@/server/catalog-cache';

type Props = PageProps<'/[locale]/categories/[slug]'>;

// Fully static: known categories are prerendered at build time; a new slug is
// rendered once on its first visit, then served as static HTML (an unknown
// slug gets the 404 page).
export const ensureStatic = 'navigation';

export async function generateStaticParams() {
  const slugs = await getCachedCategorySlugs();
  // Cache Components needs at least one value; an empty catalog gets a 404 placeholder.
  return slugs.length > 0 ? slugs.map((slug) => ({ slug })) : [{ slug: '__empty__' }];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const category = await getCachedCategory(slug, await getLocale());
  return category ? { title: category.name } : notFoundMetadata();
}

export default function CategoryPage({ params }: Props) {
  // The URL is read inside <Suspense>, so the shared App Shell stays URL-free.
  const path = params.then(({ slug }) => `/categories/${slug}`);
  return (
    <>
      <ShopHeader path={path} deliveryLine={false} />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12">
        <Suspense fallback={<ProductGridSkeleton />}>
          <CategoryContent params={params} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function CategoryContent({ params }: Pick<Props, 'params'>) {
  const { slug } = await params;
  const locale = await getLocale();
  const category = await getCachedCategory(slug, locale);
  if (!category) notFound();
  const t = await getTranslations('Catalog');

  // Static: the first products in the shop's order. Sort, filters and "Show more"
  // lead to /products?cat=<slug>, which shows the same list with them applied.
  return (
    <>
      <Breadcrumbs items={[]} />
      <h1 className="mb-2 text-2xl font-semibold text-primary-container wrap-anywhere">{category.name}</h1>
      {/* No delivery line: this page is fully static (it would read the area cookie). */}
      <ShopBanner placement="category_top" deliveryLine={false} className="mb-4" />
      {category.products.length > 0 ? (
        <ProductBrowser items={await getCachedShopProducts(locale)} filters={{ ...NO_FILTERS, cat: [category.slug] }} path="/products" />
      ) : (
        <p>{t('emptyCategory')}</p>
      )}
    </>
  );
}
