import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { after, connection } from 'next/server';
import { Suspense } from 'react';
import { CategoryGrid } from '@/components/shop/category-grid';
import { PageMain } from '@/components/shop/page-main';
import { ProductGrid } from '@/components/shop/product-card';
import { ShopHeader } from '@/components/shop/shop-header';
import { StoreContactLinks } from '@/components/shop/store-contact-links';
import { ProductGridSkeleton } from '@/components/shop/skeletons';
import { getCachedCategories, getCachedSearchResults } from '@/server/catalog-cache';
import { recordSearch } from '@/server/search-log';
import { getStoreContact } from '@/server/shop-contact';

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

  const locale = await getLocale();
  const { products, closeMatches } = await getCachedSearchResults(q, locale);
  // After the page is sent: an anonymous count of the term (src/server/search-log.ts). Never in a link prefetch.
  await connection();
  after(() => recordSearch({ query: q, found: products.length, locale }));
  if (products.length === 0) return <NoResults query={q} heading={heading} />;

  return (
    <>
      <h1 className={heading}>{t('resultsFor', { query: q })}</h1>
      {closeMatches && <p className="mt-2 wrap-anywhere">{t('closeMatches', { query: q })}</p>}
      <p className="mb-4 text-text-muted">{t('resultCount', { count: products.length })}</p>
      <ProductGrid products={products} />
    </>
  );
}

/** Nothing found, not even a close spelling: the categories, and a way to ask the store. */
async function NoResults({ query, heading }: { query: string; heading: string }) {
  const [t, categories, contact] = await Promise.all([
    getTranslations('SearchPage'),
    getLocale().then(getCachedCategories),
    getStoreContact(),
  ]);
  const subheading = 'mb-3 text-xl font-semibold text-primary-dark';
  return (
    <>
      <h1 className={heading}>{t('noResults', { query })}</h1>
      <p className="mt-2 text-text-muted">{t('noResultsHint')}</p>
      <section aria-labelledby="search-categories" className="mt-6">
        <h2 id="search-categories" className={subheading}>
          {t('browseCategories')}
        </h2>
        <CategoryGrid categories={categories} />
      </section>
      {(contact.phone || contact.telegram) && (
        <section aria-labelledby="search-ask" className="mt-6 rounded-card border border-border bg-surface p-3">
          <h2 id="search-ask" className={subheading}>
            {t('askTitle')}
          </h2>
          <p className="mb-3">{t('askText')}</p>
          <StoreContactLinks contact={contact} />
        </section>
      )}
    </>
  );
}
