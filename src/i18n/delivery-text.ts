import type { Locale } from 'next-intl';
import type { getTranslations } from 'next-intl/server';
import { addDays, type LocalDate } from '@/lib/addis-time';
import { DELIVERY_TIME_STYLE, dateNames, slotTimeText } from '@/lib/ethiopian-clock';

// Delivery days and times in the shopper's language (DESIGN.md §6), for the
// checkout's time picker and the order page: the words come from the
// "Delivery" messages, the clock and calendar from src/lib/ethiopian-clock.ts.

export type DeliveryTranslate = Awaited<ReturnType<typeof getTranslations<'Delivery'>>>;

/** "Morning 3:00–5:00 (9–11 AM)" in English, "ጠዋት 3:00–5:00" in Amharic. */
export function deliveryTimeText(
  t: DeliveryTranslate,
  locale: Locale,
  { startMinute, endMinute }: { startMinute: number; endMinute: number },
): string {
  return slotTimeText(
    startMinute,
    endMinute,
    {
      partOfDay: {
        morning: t('time.partOfDay.morning'),
        afternoon: t('time.partOfDay.afternoon'),
        evening: t('time.partOfDay.evening'),
        night: t('time.partOfDay.night'),
      },
      range: (values) => t('time.range', values),
      rangeAcross: (values) => t('time.rangeAcross', values),
      withInternational: (values) => t('time.withInternational', values),
    },
    DELIVERY_TIME_STYLE[locale],
  );
}

/**
 * "Thursday 10 December" (English), "ሐሙስ፣ ታኅሣሥ 1" (Amharic, Ethiopian
 * calendar). With `today` (an Addis Ababa date), today and tomorrow say so:
 * "Today, Thursday 10 December".
 */
export function deliveryDayText(t: DeliveryTranslate, locale: Locale, date: LocalDate, today?: LocalDate): string {
  const text = t('date', dateNames(date, locale));
  if (today === undefined) return text;
  if (date === today) return t('today', { date: text });
  if (date === addDays(today, 1)) return t('tomorrow', { date: text });
  return text;
}
