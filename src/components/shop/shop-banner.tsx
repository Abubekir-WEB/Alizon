import { cookies } from 'next/headers';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { deliveryDayText, momentText } from '@/i18n/delivery-text';
import { addDays, localDate } from '@/lib/addis-time';
import { type BannerPlacement, pickText } from '@/lib/banners';
import { DELIVERY_ZONE_COOKIE } from '@/lib/cart-cookie';
import { DELIVERY_DAYS_SHOWN } from '@/lib/delivery-rules';
import { getCachedBanner } from '@/server/banners-cache';
import { getCachedLastDeliveryBy } from '@/server/delivery-cache';
import { SeasonalBanner } from './seasonal-banner';

// The seasonal banner of a place in the shop (docs/seasonal-banners-plan.md):
// read from the cache (no database read per visit), in the page's language or
// English. Nothing when the place has none.

const line = 'min-h-6 text-sm';

/**
 * `deliveryLine`: show the "order before … for delivery by" line when the
 * banner has a holiday delivery day. It reads the area cookie, so it renders
 * per request inside <Suspense>; off on the fully static category pages.
 */
export async function ShopBanner({
  placement,
  deliveryLine = true,
  className,
}: {
  placement: BannerPlacement;
  deliveryLine?: boolean;
  /** Spacing around it, only when there is a banner. */
  className?: string;
}) {
  const [banner, locale] = await Promise.all([getCachedBanner(placement), getLocale()]);
  const text = banner && pickText(banner.texts, locale);
  if (!banner || !text) return null;
  return (
    <div className={className}>
      <SeasonalBanner
        id={banner.id}
        placement={placement}
        theme={banner.theme}
        text={text}
        href={banner.href}
        imageKey={banner.imageKey}
        deliveryLine={
          deliveryLine && banner.deliverBy ? (
            <Suspense fallback={<p className={line} aria-hidden="true" />}>
              <HolidayDeliveryLine date={banner.deliverBy} locale={locale} />
            </Suspense>
          ) : undefined
        }
      />
    </div>
  );
}

/**
 * "Order before Thursday 10 September, Evening 11:00 (5 PM) for delivery by
 * Friday 11 September": the last delivery time on or before the holiday for
 * the shopper's area, from the real delivery times, never a typed promise.
 * Nothing when the day is past or beyond the days the checkout shows.
 */
async function HolidayDeliveryLine({ date, locale }: { date: string; locale: Locale }) {
  const [store, t, delivery] = await Promise.all([cookies(), getTranslations('Banners'), getTranslations('Delivery')]);
  const today = localDate(new Date());
  if (date < today || date > addDays(today, DELIVERY_DAYS_SHOWN - 1)) return null;
  const day = deliveryDayText(delivery, locale, date);
  const zoneId = Number(store.get(DELIVERY_ZONE_COOKIE)?.value);
  if (!Number.isSafeInteger(zoneId) || zoneId <= 0) return <p className={line}>{t('chooseArea', { day })}</p>;
  // A failed read never stops the page: the line is left out.
  const found = await getCachedLastDeliveryBy(zoneId, date, locale).catch(() => undefined);
  if (found === undefined) return null;
  if (!found?.slot) return <p className={line}>{found ? t('none', { day }) : t('chooseArea', { day })}</p>;
  return <p className={line}>{t('orderBefore', { deadline: momentText(delivery, locale, new Date(found.slot.closesAt)), day })}</p>;
}
