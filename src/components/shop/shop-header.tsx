import { useTranslations } from 'next-intl';
import { Suspense } from 'react';
import { Link, type LocalizedHref } from '@/i18n/navigation';
import { CartLink } from './cart-link';
import { DeliveryLine, DeliveryLineSkeleton } from './delivery-line';
import { HelpMenu } from './help-menu';
import { LanguageMenu } from './language-menu';
import { SearchForm } from './search-form';
import { VoiceButton } from './voice-button';

type ShopHeaderProps = {
  /**
   * This page's address without the language prefix, so the language menu can
   * link to the same page in another language. Pages with URL params pass a
   * promise: it is resolved inside <Suspense>, which keeps the shared App
   * Shell independent of the URL (Next.js partial prefetching).
   */
  path: LocalizedHref | Promise<LocalizedHref>;
  /** The search page passes the current query to fill in the search field. */
  searchQuery?: Promise<string>;
  /**
   * The next-delivery line reads the area cookie, so it renders per request.
   * Fully static pages (category, product, and the not-found page they share) leave it out.
   */
  deliveryLine?: boolean;
  /**
   * Prefetch the home page from the wordmark (default). The cart and checkout
   * turn it off: the home page's product shelves would bring their Add
   * button's script to pages that are at the script budget (DESIGN.md §8).
   */
  prefetchHome?: boolean;
};

/**
 * The one header on every shop page (DESIGN.md §4): wordmark, language menu,
 * help menu, cart button, then search and the shopping helper's Talk button,
 * and the next delivery time for the shopper's area.
 */
export function ShopHeader({ path, searchQuery, deliveryLine = true, prefetchHome = true }: ShopHeaderProps) {
  const t = useTranslations('Header');

  return (
    <header className="border-b border-outline-variant bg-surface">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold focus:text-primary"
      >
        {t('skipToContent')}
      </a>
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4">
        {/* translate="no": browser translation must not change the shop's name. */}
        <Link
          href="/"
          prefetch={prefetchHome ? undefined : false}
          aria-label={t('home')}
          translate="no"
          className="inline-flex min-h-12 items-center text-2xl font-semibold text-primary hover:text-primary-container active:text-primary-container"
        >
          Alizon
        </Link>
        <div className="flex items-center">
          {path instanceof Promise ? (
            <Suspense fallback={<LanguageMenu href="/" />}>
              <ResolvedLanguageMenu path={path} />
            </Suspense>
          ) : (
            <LanguageMenu href={path} />
          )}
          <HelpMenu />
          <CartLink />
        </div>
      </div>
      {/* Talk sits by search, not in the row above: four items there overflow a 360px phone in Oromoo. */}
      <div className="mx-auto flex max-w-5xl gap-2 px-4 pb-1">
        <div className="min-w-0 flex-1">
          {searchQuery ? (
            <Suspense fallback={<SearchForm />}>
              <ResolvedSearchForm query={searchQuery} />
            </Suspense>
          ) : (
            <SearchForm />
          )}
        </div>
        <VoiceButton />
      </div>
      {/* The delivery promise depends on the area cookie: rendered on request, after the static header. */}
      <div className="mx-auto max-w-5xl px-4 pb-2">
        {/* The tour's target sits inside the padding: its highlight reaches 4 px past it. */}
        {deliveryLine && (
          <div data-tour="delivery-promise">
            <Suspense fallback={<DeliveryLineSkeleton />}>
              <DeliveryLine />
            </Suspense>
          </div>
        )}
      </div>
    </header>
  );
}

async function ResolvedLanguageMenu({ path }: { path: Promise<LocalizedHref> }) {
  return <LanguageMenu href={await path} />;
}

async function ResolvedSearchForm({ query }: { query: Promise<string> }) {
  return <SearchForm defaultValue={await query} />;
}
