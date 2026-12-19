import { unstable_rethrow } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { ArrowDownwardIcon } from '@/components/ui/icons';
import { pillPrimary } from '@/components/ui/styles';
import { pickText } from '@/lib/banners';
import { getCachedBanner } from '@/server/banners-cache';
import { logError } from '@/server/log-error';
import { DeliveryLine, DeliveryLineSkeleton } from './delivery-line';
import { ShopBanner } from './shop-banner';

/**
 * The home hero as in Stitch, without the photo and carousel (docs/stitch-home-step1.md): the
 * delivery chip (data-tour="delivery-promise"; the only delivery promise on phones), the page
 * heading, a sentence and Start shopping, which jumps to Best sellers. A live home banner takes
 * the box instead of the words and the button; the heading then stays for screen readers.
 */
export async function HomeHero({ bestSellersId }: { bestSellersId: string | null }) {
  const [banner, locale, t] = await Promise.all([
    // A failed read shows the hero without a banner.
    getCachedBanner('home_hero').catch((error: unknown) => {
      unstable_rethrow(error);
      logError('home hero banner', error);
      return null;
    }),
    getLocale(),
    getTranslations('HomePage'),
  ]);
  const live = banner !== null && pickText(banner.texts, locale) !== null;
  return (
    <section
      aria-labelledby="hero-title"
      className="rounded-md border border-outline-variant bg-inverse-surface lg:flex lg:min-h-80 lg:items-center lg:rounded-lg"
    >
      <div className={`flex flex-col gap-gutter-md p-gutter-lg lg:p-section ${live ? 'lg:flex-1' : 'lg:max-w-hero'}`}>
        {/* The area cookie: rendered on request, after the static page. */}
        <div data-tour="delivery-promise" className="self-start">
          <Suspense fallback={<DeliveryLineSkeleton chip />}>
            <DeliveryLine chip />
          </Suspense>
        </div>
        {live ? (
          <>
            <h1 id="hero-title" className="sr-only">
              {t('heroTitle')}
            </h1>
            <ShopBanner placement="home_hero" />
          </>
        ) : (
          <>
            <div className="flex flex-col gap-gutter-xs pt-gutter-xs">
              <h1
                id="hero-title"
                className="font-headline text-display-lg-mobile text-balance text-on-primary lg:font-display lg:text-display-lg"
              >
                {t('heroTitle')}
              </h1>
              <p className="font-body text-body-md text-pretty text-inverse-on-surface lg:text-body-lg">{t('heroText')}</p>
            </div>
            {bestSellersId && (
              <div className="lg:pt-gutter-xs">
                {/* Green on phones and tablets, Stitch's yellow from 1024 px; the ring in yellow on the dark box. */}
                <a
                  href={`#${bestSellersId}`}
                  className={`${pillPrimary} w-full focus-visible:outline-accent lg:min-h-12 lg:w-auto lg:gap-gutter-sm lg:bg-accent lg:text-on-accent lg:shadow-none lg:hover:bg-tertiary-container`}
                >
                  {t('startShopping')}
                  <ArrowDownwardIcon className="size-4.5 shrink-0 lg:size-5" />
                </a>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
