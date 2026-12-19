import { unstable_rethrow } from 'next/navigation';
import { connection } from 'next/server';
import { type Locale, useTranslations } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { DeliveryTimesSkeleton } from '@/components/shop/skeletons';
import { AlertIcon } from '@/components/ui/icons';
import { outlineButton } from '@/components/ui/styles';
import { deliveryDayText, deliveryTimeText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { localDate } from '@/lib/addis-time';
import { type DeliveryOptions, getDeliveryOptions } from '@/server/delivery';
import { logError } from '@/server/log-error';
import { type SlotDay, SlotPicker } from './slot-picker';

const TITLE_ID = 'delivery-time-title';

/** "Only 3 places left" from this many down. */
const FEW_PLACES = 3;

/**
 * The delivery time on the checkout page (data-tour="delivery-slot"), inside
 * the order form: the times the shopper's area can still get, streamed in on
 * their own, with loading, empty and error states.
 */
export function DeliveryTimes({ zoneId, locale, chosen }: { zoneId: number; locale: Locale; chosen?: number }) {
  const t = useTranslations('Delivery');
  return (
    <section data-tour="delivery-slot" aria-labelledby={TITLE_ID}>
      <h2 id={TITLE_ID} className="mb-3 text-xl font-semibold text-primary-container">
        {t('timeTitle')}
      </h2>
      <Suspense fallback={<DeliveryTimesSkeleton />}>
        <DeliveryTimeChoices zoneId={zoneId} locale={locale} chosen={chosen} />
      </Suspense>
    </section>
  );
}

async function DeliveryTimeChoices({ zoneId, locale, chosen }: { zoneId: number; locale: Locale; chosen?: number }) {
  // Per request: places fill up and times close all the time.
  await connection();
  const t = await getTranslations({ locale, namespace: 'Delivery' });
  let options: DeliveryOptions | null;
  try {
    options = await getDeliveryOptions({ zoneId }, { locale });
  } catch (error) {
    unstable_rethrow(error);
    logError('delivery times', error);
    return <Problem>{t('timesError')}</Problem>;
  }
  // The area stopped being served since the page read it.
  if (!options) return <Problem>{t('areaAnswer.gone')}</Problem>;
  // No time to choose: the way on is another area. data-no-times also hides
  // the bar with "Place order" (src/components/checkout/checkout-form.tsx),
  // which could only answer "choose a time" here.
  if (options.slots.length === 0) {
    return (
      <div data-no-times className="flex flex-col items-start gap-3">
        <p>{t('noTimes')}</p>
        <Link href="/checkout?area=change#delivery-area" replace className={outlineButton}>
          {t('chooseOtherArea')}
        </Link>
      </div>
    );
  }

  const today = localDate(new Date());
  const days: SlotDay[] = [];
  for (const slot of options.slots) {
    let day = days.at(-1);
    if (day?.date !== slot.date) {
      day = { date: slot.date, label: deliveryDayText(t, locale, slot.date, today), slots: [] };
      days.push(day);
    }
    day.slots.push({
      id: slot.id,
      time: deliveryTimeText(t, locale, slot),
      note: slot.placesLeft <= FEW_PLACES ? t('placesLeft', { count: slot.placesLeft }) : undefined,
    });
  }
  return <SlotPicker days={days} labelledBy={TITLE_ID} moreDays={t('moreDays')} chosen={chosen} />;
}

function Problem({ children }: { children: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-md border-2 border-error bg-surface p-3">
      <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
      {children}
    </p>
  );
}
