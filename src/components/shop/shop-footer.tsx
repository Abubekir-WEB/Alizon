import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';

const phoneLink =
  'inline-flex min-h-11 min-w-11 items-center justify-center font-label text-label-md text-on-surface-variant transition-colors duration-state-change hover:text-primary lg:justify-start lg:font-body lg:text-body-sm';

/**
 * The footer on every shop page, as in Stitch. Phones and tablets: the links in a
 * centred row and the three languages under them. From 1024 px: a green line,
 * then columns: the wordmark, the links, the languages.
 * The links: the way back to an order placed as a guest, the ordering tour again
 * (data-tour-start: src/components/tour/tour-loader.tsx; before the JavaScript
 * loads, ?tour=1 starts it on arrival), saved lists, the delivery areas on the
 * home page, and the privacy page. The languages open the home page in each
 * language (the footer is shared, it does not know the page).
 */
export function ShopFooter() {
  const t = useTranslations('Footer');
  const names = useTranslations('LanguageNames');

  return (
    <footer className="mt-section border-t border-outline-variant lg:bg-surface-container-low">
      <div className="h-1 w-full bg-primary max-lg:hidden" />
      <div className="mx-auto flex max-w-page flex-col items-center gap-gutter-md px-page-margin pb-gutter-lg pt-gutter-md text-center lg:grid lg:grid-cols-3 lg:items-start lg:gap-gutter-xl lg:px-gutter-xl lg:py-section lg:text-left">
        <span translate="no" className="font-headline text-headline-md text-primary max-lg:hidden">
          Alizon
        </span>
        <nav aria-label={t('label')} className="flex flex-col gap-gutter-xs">
          <h2 className="font-title text-title-sm text-on-surface max-lg:hidden">
            {t('label')}
          </h2>
          <ul className="flex flex-wrap justify-center gap-x-gutter-lg lg:flex-col lg:gap-x-0">
            <li>
              {/* No prefetch: on a short page the footer is on screen, and the order lookup's script would load. */}
              <Link href="/orders" prefetch={false} className={phoneLink}>
                {t('findOrder')}
              </Link>
            </li>
            <li>
              {/* No prefetch: with JavaScript the tour starts on this page (the address is for a page without it). */}
              <Link href={{ pathname: '/', query: { tour: '1' } }} prefetch={false} data-tour-start className={phoneLink}>
                {t('tour')}
              </Link>
            </li>
            <li>
              <Link href="/lists" prefetch={false} className={phoneLink}>
                {t('lists')}
              </Link>
            </li>
            <li>
              {/* No prefetch here or on the languages: the home page's scripts would come to every page (DESIGN.md §8). */}
              <Link href="/#delivery-areas" prefetch={false} className={phoneLink}>
                {t('deliveryAreas')}
              </Link>
            </li>
            <li>
              <Link href="/privacy" className={phoneLink}>
                {t('privacy')}
              </Link>
            </li>
          </ul>
        </nav>
        <nav aria-label={t('language')} className="flex flex-col gap-gutter-xs">
          <h2 className="font-title text-title-sm text-on-surface max-lg:hidden">
            {t('language')}
          </h2>
          <ul className="flex flex-wrap justify-center gap-gutter-sm lg:justify-start">
            {routing.locales.map((locale) => (
              <li key={locale}>
                <Link
                  href="/"
                  prefetch={false}
                  locale={locale}
                  lang={locale}
                  hrefLang={locale}
                  data-choose-locale={locale}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-sm bg-surface-container px-gutter-md font-label text-label-sm text-on-surface lg:justify-start lg:bg-transparent lg:px-0 lg:font-body lg:text-body-sm lg:text-primary lg:hover:underline"
                >
                  {names(locale)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  );
}
