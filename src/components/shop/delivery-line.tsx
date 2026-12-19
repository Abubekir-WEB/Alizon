import { cookies } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { deliveryTimeText } from '@/i18n/delivery-text';
import { addDays } from '@/lib/addis-time';
import { DELIVERY_ZONE_COOKIE } from '@/lib/cart-cookie';
import { dateNames } from '@/lib/ethiopian-clock';
import { getCachedNextDelivery } from '@/server/delivery-cache';
import { logError } from '@/server/log-error';
import { LocalShippingIcon } from '@/components/ui/icons';

const line = 'flex min-h-6 items-start gap-gutter-xs font-body text-body-sm text-on-surface-variant lg:text-primary';
/** Stitch's hero chip: white on the dark hero, square on phones, round from 1024 px. */
const chipLine =
  'inline-flex min-h-8 items-center gap-gutter-xs rounded-sm bg-surface-container-lowest px-gutter-sm py-gutter-xs font-label text-label-md text-on-surface lg:rounded-full lg:px-gutter-md';

/** Keeps the line's height while it loads. */
export function DeliveryLineSkeleton({ chip = false }: { chip?: boolean }) {
  return <p className={chip ? `${chipLine} min-w-48` : line} aria-hidden="true" />;
}

/**
 * The delivery promise under the search field (Milestone 8.6): "Next delivery:
 * Today, Afternoon 3:00–5:00 (9–11 AM)" for the shopper's area (its cookie).
 * Rendered per request inside <Suspense>; the slot itself is cached a minute.
 * Server-rendered text: no JavaScript.
 */
export async function DeliveryLine({ chip = false }: { chip?: boolean }) {
  const [store, locale, t, delivery] = await Promise.all([
    cookies(),
    getLocale(),
    getTranslations('DeliveryLine'),
    getTranslations('Delivery'),
  ]);
  const zoneId = Number(store.get(DELIVERY_ZONE_COOKIE)?.value);
  let next: Awaited<ReturnType<typeof getCachedNextDelivery>> | null = null;
  try {
    next = Number.isSafeInteger(zoneId) && zoneId > 0 ? await getCachedNextDelivery(zoneId, locale) : null;
  } catch (error) {
    // A failed read leaves the line empty instead of failing the page (it is in every header).
    unstable_rethrow(error);
    logError('delivery line', error);
    return <DeliveryLineSkeleton chip={chip} />;
  }

  // Plain text, no link: the area is chosen at checkout (a link here would be a small tap target).
  if (!next) return <Line chip={chip}>{t('chooseAreaLater')}</Line>;
  if (!next.slot) return <Line chip={chip}>{t('none', { area: next.zoneName })}</Line>;

  // Worked out with the (cached) slot: no clock read while the page is prerendered.
  const { today } = next;
  const day =
    next.slot.date === today
      ? t('today')
      : next.slot.date === addDays(today, 1)
        ? t('tomorrow')
        : dateNames(next.slot.date, locale).weekday;
  return (
    <Line area={chip ? undefined : next.zoneName} chip={chip}>
      {t('next', { day, time: deliveryTimeText(delivery, locale, next.slot) })}
    </Line>
  );
}

/** Stitch's delivery promise: the truck, and in the header from 1024 px the area's name above the time. */
function Line({ area, chip = false, children }: { area?: string; chip?: boolean; children: string }) {
  return (
    <p className={chip ? chipLine : line}>
      <LocalShippingIcon className="size-4.5 shrink-0 text-primary" />
      <span>
        {area && <span className="block font-label text-label-md text-on-surface max-lg:hidden">{area}</span>}
        {children}
      </span>
    </p>
  );
}
