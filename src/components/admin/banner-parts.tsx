import { getTranslations } from 'next-intl/server';
import { addisInputValue, type BannerDisplayStatus, type CalendarWords, calendarLines } from '@/lib/banners';

// Small pieces shared by the seasonal banner pages of the admin.

/** The words for dates in both calendars (src/lib/banners.ts calendarLines). */
export async function calendarWords(): Promise<CalendarWords> {
  const t = await getTranslations('Admin.banners.calendar');
  const delivery = await getTranslations('Delivery.time.partOfDay');
  return {
    partOfDay: { morning: delivery('morning'), afternoon: delivery('afternoon'), evening: delivery('evening'), night: delivery('night') },
    gregorian: t.raw('gregorian') as string,
    ethiopian: t.raw('ethiopian') as string,
  };
}

/** An instant in both calendars, on two lines. */
export function BothCalendars({ instant, locale, words }: { instant: Date; locale: string; words: CalendarWords }) {
  const lines = calendarLines(addisInputValue(instant), locale, words);
  if (!lines) return null;
  return (
    <span className="flex flex-col">
      <span>{lines.gregorian}</span>
      <span className="text-on-surface-variant">{lines.ethiopian}</span>
    </span>
  );
}

/** A banner's status as a word in a frame (never color alone): live is filled. */
export async function BannerStatus({ status }: { status: BannerDisplayStatus }) {
  const t = await getTranslations('Admin.banners.status');
  const style =
    status === 'live'
      ? 'border-primary bg-primary text-white'
      : status === 'scheduled'
        ? 'border-primary text-primary-container'
        : 'border-outline text-on-surface';
  return <span className={`shrink-0 rounded-md border-2 px-2 text-sm font-semibold ${style}`}>{t(status)}</span>;
}
