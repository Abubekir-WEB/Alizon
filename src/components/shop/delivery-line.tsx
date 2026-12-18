import { cookies } from 'next/headers';
import { getLocale, getTranslations } from 'next-intl/server';
import { deliveryTimeText } from '@/i18n/delivery-text';
import { addDays } from '@/lib/addis-time';
import { DELIVERY_ZONE_COOKIE } from '@/lib/cart-cookie';
import { dateNames } from '@/lib/ethiopian-clock';
import { getCachedNextDelivery } from '@/server/delivery-cache';

const line = 'min-h-6 text-sm text-on-surface-variant';

/** Keeps the header's height while the line loads. */
export function DeliveryLineSkeleton() {
  return <p className={line} aria-hidden="true" />;
}

/**
 * The delivery promise under the search field (Milestone 8.6): "Next delivery:
 * Today, Afternoon 3:00–5:00 (9–11 AM)" for the shopper's area (its cookie).
 * Rendered per request inside <Suspense>; the slot itself is cached a minute.
 * Server-rendered text: no JavaScript.
 */
export async function DeliveryLine() {
  const [store, locale, t, delivery] = await Promise.all([
    cookies(),
    getLocale(),
    getTranslations('DeliveryLine'),
    getTranslations('Delivery'),
  ]);
  const zoneId = Number(store.get(DELIVERY_ZONE_COOKIE)?.value);
  const next = Number.isSafeInteger(zoneId) && zoneId > 0 ? await getCachedNextDelivery(zoneId, locale) : null;

  // Plain text, no link: the area is chosen at checkout (a link here would be a small tap target).
  if (!next) return <p className={line}>{t('chooseAreaLater')}</p>;
  if (!next.slot) return <p className={line}>{t('none', { area: next.zoneName })}</p>;

  // Worked out with the (cached) slot: no clock read while the page is prerendered.
  const { today } = next;
  const day =
    next.slot.date === today
      ? t('today')
      : next.slot.date === addDays(today, 1)
        ? t('tomorrow')
        : dateNames(next.slot.date, locale).weekday;
  return (
    <p className={line}>
      {t('next', { day, time: deliveryTimeText(delivery, locale, next.slot) })}
    </p>
  );
}
