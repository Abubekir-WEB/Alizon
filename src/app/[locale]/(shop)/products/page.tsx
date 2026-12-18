import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageMain } from '@/components/shop/page-main';
import { ProductBrowser } from '@/components/shop/product-browser';
import { ShopHeader } from '@/components/shop/shop-header';
import { ProductGridSkeleton } from '@/components/shop/skeletons';
import { type Filters, filtersQuery, parseFilters } from '@/lib/product-filters';
import { getCachedCategories, getCachedShopProducts } from '@/server/catalog-cache';

type Props = PageProps<'/[locale]/products'>;

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const [t, locale, { cat }] = await Promise.all([getTranslations('ProductsPage'), getLocale(), searchParams.then(parseFilters)]);
  const only = cat.length === 1 ? (await getCachedCategories(locale)).find((category) => category.slug === cat[0]) : undefined;
  return { title: only?.name ?? t('title') };
}

/**
 * Every product on sale, with filters and sort in the address (the category
 * pages' "Filter", "Sort" and "Show more" lead here). The list is cached; the
 * filtering happens per request, after the static header.
 */
export default function ProductsPage({ searchParams }: Props) {
  const filters = searchParams.then(parseFilters);
  const path = filters.then((f) => {
    const query = filtersQuery(f);
    return query ? `/products?${query}` : '/products';
  });
  return (
    <>
      <ShopHeader path={path} />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12 pt-4">
        <Suspense fallback={<ProductGridSkeleton />}>
          <Products filters={filters} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function Products({ filters: filtersPromise }: { filters: Promise<Filters> }) {
  const [filters, locale, t] = await Promise.all([filtersPromise, getLocale(), getTranslations('ProductsPage')]);
  const [items, categories] = await Promise.all([getCachedShopProducts(locale), getCachedCategories(locale)]);
  // One category chosen (as from a category page): its name is the heading.
  const only = filters.cat.length === 1 ? categories.find((category) => category.slug === filters.cat[0]) : undefined;
  return (
    <>
      <h1 className="mb-2 text-2xl font-semibold text-primary-container wrap-anywhere">{only?.name ?? t('title')}</h1>
      <ProductBrowser items={items} filters={filters} path="/products" />
    </>
  );
}
