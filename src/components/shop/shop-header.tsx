import { useTranslations } from 'next-intl';
import { type ReactNode, Suspense } from 'react';
import { EcoIcon, ReceiptLongIcon } from '@/components/ui/icons';
import { Link, type LocalizedHref } from '@/i18n/navigation';
import { CartLink } from './cart-link';
import { CategoryBar } from './category-bar';
import { DeliveryLine, DeliveryLineSkeleton } from './delivery-line';
import { LanguageButtons, LanguageMenu } from './language-menu';
import { SearchForm } from './search-form';
import { VoiceButton } from './voice-button';

type ShopHeaderProps = {
  /**
   * This page's address without the language prefix, so the language links can
   * go to the same page in another language. Pages with URL params pass a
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
 * The one header on every shop page, as in Stitch (DESIGN.md §4).
 * Phones and tablets: wordmark, the three languages and the cart button, then
 * the search pill with Talk, then the delivery line. It scrolls away (pinned only
 * from 1024 px: on a phone it would cover a fifth of the screen).
 * From 1024 px, one pinned row: wordmark, search with Talk, delivery promise,
 * language menu, Find your order and the cart pill, then the category row.
 * One set of elements: `order` places them; the right-hand group is
 * `display: contents` below 1024 px and wraps as a group above, when a long
 * language does not fit.
 */
export function ShopHeader({ path, searchQuery, deliveryLine = true, prefetchHome = true }: ShopHeaderProps) {
  const t = useTranslations('Header');
  const footer = useTranslations('Footer');

  return (
    <header className="border-b border-outline-variant bg-surface-container-lowest lg:sticky lg:top-0 lg:z-30">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded-md focus:bg-surface focus:px-4 focus:py-3 focus:font-semibold focus:text-primary"
      >
        {t('skipToContent')}
      </a>
      <div className="mx-auto flex max-w-page flex-wrap items-center gap-gutter-sm px-page-margin py-gutter-md lg:flex-nowrap lg:gap-gutter-lg lg:px-gutter-xl">
        {/* translate="no": browser translation must not change the shop's name. */}
        <Link
          href="/"
          prefetch={prefetchHome ? undefined : false}
          aria-label={t('home')}
          translate="no"
          className="order-1 inline-flex min-h-11 shrink-0 items-center gap-gutter-xs rounded-sm font-headline text-headline-lg tracking-tight text-primary"
        >
          <span className="flex size-8 items-center justify-center rounded-full bg-secondary-container max-lg:hidden">
            <EcoIcon className="size-5" />
          </span>
          Alizon
        </Link>
        {/* Talk sits by search: next to the cart it would overflow a 360px phone in Oromoo. */}
        <div className="order-4 flex basis-full items-center gap-gutter-sm lg:order-2 lg:min-w-48 lg:max-w-search lg:flex-1 lg:basis-auto">
          {searchQuery ? (
            <Suspense fallback={<SearchForm />}>
              <ResolvedSearchForm query={searchQuery} />
            </Suspense>
          ) : (
            <SearchForm />
          )}
          <VoiceButton />
        </div>
        <div className="contents lg:order-3 lg:ml-auto lg:flex lg:min-w-0 lg:flex-wrap lg:items-center lg:justify-end lg:gap-gutter-md">
          {/* The delivery promise depends on the area cookie: rendered on request, after the static header. */}
          {deliveryLine && (
            <div data-tour="delivery-promise" className="order-5 basis-full lg:order-none lg:max-w-56 lg:basis-auto">
              <Suspense fallback={<DeliveryLineSkeleton />}>
                <DeliveryLine />
              </Suspense>
            </div>
          )}
          {/* Phones: the languages beside the cart from 640 px, on their own row below. */}
          <WithPath
            path={path}
            render={(href) => (
              <LanguageButtons href={href} className="order-3 basis-full sm:order-2 sm:ml-auto sm:basis-auto lg:hidden" />
            )}
          />
          <div className="max-lg:hidden">
            <WithPath path={path} render={(href) => <LanguageMenu href={href} />} />
          </div>
          <Link
            href="/orders"
            className="inline-flex min-h-11 items-center gap-gutter-xs px-gutter-sm font-label text-label-lg text-on-surface transition-colors duration-state-change hover:text-primary max-lg:hidden"
          >
            <ReceiptLongIcon className="size-5 shrink-0" />
            {footer('findOrder')}
          </Link>
          <CartLink className="order-2 ml-auto sm:order-3 sm:ml-0 lg:order-none" />
        </div>
      </div>
      <CategoryBar />
    </header>
  );
}

/** Renders with the page's address, resolved inside <Suspense> when it is a promise. */
function WithPath({
  path,
  render,
}: {
  path: LocalizedHref | Promise<LocalizedHref>;
  render: (href: LocalizedHref) => ReactNode;
}) {
  if (!(path instanceof Promise)) return render(path);
  return (
    <Suspense fallback={render('/')}>
      <ResolvedPath path={path} render={render} />
    </Suspense>
  );
}

async function ResolvedPath({ path, render }: { path: Promise<LocalizedHref>; render: (href: LocalizedHref) => ReactNode }) {
  return render(await path);
}

async function ResolvedSearchForm({ query }: { query: Promise<string> }) {
  return <SearchForm defaultValue={await query} />;
}
