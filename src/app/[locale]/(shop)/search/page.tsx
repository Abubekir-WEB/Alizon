import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { PageMain } from '@/components/shop/page-main';
import { ProductGrid } from '@/components/shop/product-card';
import { ShopHeader } from '@/components/shop/shop-header';
import { ProductGridSkeleton } from '@/components/shop/skeletons';
import { Link } from '@/i18n/navigation';
import { getCachedSearchResults } from '@/server/catalog-cache';

type Props = PageProps<'/[locale]/search'>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('SearchPage');
  // Result pages for every possible query should not end up in search engines.
  return { title: t('title'), robots: { index: false } };
}

/**
 * Search results for ?q=… The header and the loading state are static; the
 * results depend on the query, so they render on request (cached per query).
 */
export default function SearchPage({ searchParams }: Props) {
  const query = searchParams.then(({ q }) => (Array.isArray(q) ? q[0] : q)?.slice(0, 100).trim() ?? '');
  const path = query.then((q) => (q ? { pathname: '/search', query: { q } } : '/search'));

  return (
    <>
      <ShopHeader path={path} searchQuery={query} />
      <PageMain className="mx-auto max-w-5xl px-4 pb-12 pt-4">
        <Suspense fallback={<ProductGridSkeleton />}>
          <SearchResults query={query} />
        </Suspense>
      </PageMain>
    </>
  );
}

async function SearchResults({ query }: { query: Promise<string> }) {
  const q = await query;
  const t = await getTranslations('SearchPage');
  // wrap-anywhere: a long query without spaces (up to 100 letters) breaks
  // instead of making the page scroll sideways.
  const heading = 'text-2xl font-semibold text-primary-dark wrap-anywhere';

  if (!q) {
    return (
      <>
        <h1 className={heading}>{t('title')}</h1>
        <p className="text-text-muted">{t('emptyQuery')}</p>
      </>
    );
  }

  const { products } = await getCachedSearchResults(q, await getLocale());
  if (products.length === 0) {
    return (
      <>
        <h1 className={heading}>{t('resultsFor', { query: q })}</h1>
        <p className="mt-2 wrap-anywhere">{t('noResults', { query: q })}</p>
        <p className="text-text-muted">{t('noResultsHint')}</p>
        <Link
          href="/"
          className="inline-flex min-h-12 items-center text-primary underline underline-offset-4 hover:text-primary-dark active:text-primary-dark"
        >
          {t('browseCategories')}
        </Link>
      </>
    );
  }

  return (
    <>
      <h1 className={heading}>{t('resultsFor', { query: q })}</h1>
      <p className="mb-4 text-text-muted">{t('resultCount', { count: products.length })}</p>
      <ProductGrid products={products} />
    </>
  );
}
