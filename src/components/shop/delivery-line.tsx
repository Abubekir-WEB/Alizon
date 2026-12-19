import { cookies } from 'next/headers';
import { getLocale, getTranslations } from 'next-intl/server';
import { deliveryTimeText } from '@/i18n/delivery-text';
import { addDays } from '@/lib/addis-time';
import { DELIVERY_ZONE_COOKIE } from '@/lib/cart-cookie';
import { dateNames } from '@/lib/ethiopian-clock';
import { getCachedNextDelivery } from '@/server/delivery-cache';
import { LocalShippingIcon } from '@/components/ui/icons';

const line = 'flex min-h-6 items-start gap-gutter-xs font-body text-body-sm text-on-surface-variant lg:text-primary';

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
  if (!next) return <Line>{t('chooseAreaLater')}</Line>;
  if (!next.slot) return <Line>{t('none', { area: next.zoneName })}</Line>;

  // Worked out with the (cached) slot: no clock read while the page is prerendered.
  const { today } = next;
  const day =
    next.slot.date === today
      ? t('today')
      : next.slot.date === addDays(today, 1)
        ? t('tomorrow')
        : dateNames(next.slot.date, locale).weekday;
  return (
    <Line area={next.zoneName}>{t('next', { day, time: deliveryTimeText(delivery, locale, next.slot) })}</Line>
  );
}

/** Stitch's delivery promise: the truck, and from 1024 px the area's name above the time. */
function Line({ area, children }: { area?: string; children: string }) {
  return (
    <p className={line}>
      <LocalShippingIcon className="size-4.5 shrink-0 text-primary" />
      <span>
        {area && <span className="block font-label text-label-md text-on-surface max-lg:hidden">{area}</span>}
        {children}
      </span>
    </p>
  );
}
