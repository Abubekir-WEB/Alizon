import type { Locale } from 'next-intl';
import type { getTranslations } from 'next-intl/server';
import { addDays, type LocalDate, localDate, localMinuteOfDay } from '@/lib/addis-time';
import {
  DELIVERY_TIME_STYLE,
  dateNames,
  ethiopianClockTime,
  internationalTime,
  partOfDay,
  slotTimeText,
} from '@/lib/ethiopian-clock';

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

/**
 * A moment (an order placed, a sign-in) on the Ethiopian clock with its day:
 * "Today, Thursday 10 December, Morning 3:05 (9:05 AM)" in English.
 */
export function momentText(t: DeliveryTranslate, locale: Locale, instant: Date, today?: LocalDate): string {
  const minute = localMinuteOfDay(instant);
  const part = partOfDay(minute);
  const clock = t('time.at', { part: t(`time.partOfDay.${part}`), time: ethiopianClockTime(minute) });
  const time = DELIVERY_TIME_STYLE[locale].internationalTime
    ? t('time.withInternational', { time: clock, international: internationalTime(minute) })
    : clock;
  return t('moment', { date: deliveryDayText(t, locale, localDate(instant), today), time });
}

/** The name of an ISO weekday (1 = Monday) in `locale`: "Monday", "ሰኞ", "Wiixata". */
export function weekdayText(locale: Locale, weekday: number): string {
  // 2024-01-01 was a Monday.
  return dateNames(addDays('2024-01-01', weekday - 1), locale).weekday;
}
