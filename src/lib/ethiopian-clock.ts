// Delivery times and days as shoppers read them (DESIGN.md §6). Times use the
// Ethiopian clock (client decision): hours count from 6 in the morning, so
// 09:00 international time is 3:00. A time always carries its part of the day,
// so it can't be misread; English also shows the international time in
// brackets. Dates use the Ethiopian calendar in Amharic and Afaan Oromoo and
// the Gregorian calendar in English (decided with the Milestone 3 plan).
// The words come from the message files ("Delivery" in messages/*.json);
// weekday and month names come from Intl. Minutes are Addis Ababa clock
// minutes after midnight (src/lib/addis-time.ts).
import type { LocalDate } from './addis-time.ts';

export type PartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

type Locale = 'am' | 'om' | 'en';

/** How each language writes delivery dates and times. */
export const DELIVERY_TIME_STYLE: Record<Locale, { calendar: 'ethiopic' | 'gregory'; internationalTime: boolean }> = {
  am: { calendar: 'ethiopic', internationalTime: false },
  om: { calendar: 'ethiopic', internationalTime: false },
  en: { calendar: 'gregory', internationalTime: true },
};

const MINUTES_PER_DAY = 24 * 60;

/** 0-1439; 1440 (midnight at the end of the day) is 0. */
function minuteInDay(minuteOfDay: number): number {
  if (!Number.isInteger(minuteOfDay)) throw new RangeError(`Minute of day must be a whole number, got ${minuteOfDay}`);
  return ((minuteOfDay % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
}

/** 06:00-11:59 morning, 12:00-17:59 afternoon, 18:00-23:59 evening, 00:00-05:59 night. */
export function partOfDay(minuteOfDay: number): PartOfDay {
  const hour = Math.floor(minuteInDay(minuteOfDay) / 60);
  if (hour < 6) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}

/** The time on the Ethiopian clock: 09:00 is "3:00", 06:00 and 18:00 are "12:00", 00:30 is "6:30". */
export function ethiopianClockTime(minuteOfDay: number): string {
  const minutes = minuteInDay(minuteOfDay);
  const hour = Math.floor(minutes / 60);
  return `${(hour + 6) % 12 || 12}:${String(minutes % 60).padStart(2, '0')}`;
}

function twelveHour(minuteOfDay: number): { time: string; period: 'AM' | 'PM' } {
  const minutes = minuteInDay(minuteOfDay);
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return {
    time: `${hour % 12 || 12}${minute === 0 ? '' : `:${String(minute).padStart(2, '0')}`}`,
    period: hour < 12 ? 'AM' : 'PM',
  };
}

/** International 12-hour time: "9 AM", "9:05 PM". */
export function internationalTime(minuteOfDay: number): string {
  const { time, period } = twelveHour(minuteOfDay);
  return `${time} ${period}`;
}

/** International 12-hour range: "9–11 AM", "11 AM–1 PM", "9:30–11 AM". */
export function internationalTimeRange(startMinute: number, endMinute: number): string {
  const start = twelveHour(startMinute);
  const end = twelveHour(endMinute);
  return start.period === end.period
    ? `${start.time}–${end.time} ${end.period}`
    : `${start.time} ${start.period}–${end.time} ${end.period}`;
}

/** The messages slotTimeText() needs ("Delivery.time" in the message files). */
export type SlotTimeMessages = {
  partOfDay: Record<PartOfDay, string>;
  /** Both ends in the same part of the day: "{part} {start}–{end}". */
  range: (values: { part: string; start: string; end: string }) => string;
  /** Ends in different parts of the day: "{startPart} {start} – {endPart} {end}". */
  rangeAcross: (values: { startPart: string; start: string; endPart: string; end: string }) => string;
  /** With the international time, for languages that show it: "{time} ({international})". */
  withInternational: (values: { time: string; international: string }) => string;
};

/**
 * A slot's time on the Ethiopian clock with its part of the day: "ጠዋት 3:00–5:00",
 * "Morning 3:00–5:00 (9–11 AM)". The end takes the part of the day of the
 * minute before it, so 10:00–12:00 is "Morning 4:00–6:00", not "... afternoon 6:00".
 */
export function slotTimeText(
  startMinute: number,
  endMinute: number,
  messages: SlotTimeMessages,
  { internationalTime }: { internationalTime: boolean },
): string {
  const startPart = partOfDay(startMinute);
  const endPart = partOfDay(endMinute - 1);
  const start = ethiopianClockTime(startMinute);
  const end = ethiopianClockTime(endMinute);
  const time =
    startPart === endPart
      ? messages.range({ part: messages.partOfDay[startPart], start, end })
      : messages.rangeAcross({
          startPart: messages.partOfDay[startPart],
          start,
          endPart: messages.partOfDay[endPart],
          end,
        });
  return internationalTime
    ? messages.withInternational({ time, international: internationalTimeRange(startMinute, endMinute) })
    : time;
}

/**
 * The weekday, day and month of an Addis Ababa date in a language's calendar,
 * from Intl: 2026-12-10 is Thursday / 10 / December (en), ሐሙስ / 1 / ታኅሣሥ (am).
 * The message file puts them in order ("Delivery.date").
 */
export function dateNames(date: LocalDate, locale: Locale): { weekday: string; day: string; month: string } {
  const [year, month, day] = date.split('-').map(Number);
  // Noon UTC is the same date everywhere, whatever the time zone.
  const instant = new Date(Date.UTC(year, month - 1, day, 12));
  const format = new Intl.DateTimeFormat(`${locale}-u-ca-${DELIVERY_TIME_STYLE[locale].calendar}`, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  const parts: Record<string, string> = {};
  for (const { type, value } of format.formatToParts(instant)) parts[type] = value;
  if (!parts.weekday || !parts.day || !parts.month) throw new Error(`Intl gave no date names for ${locale}`);
  return { weekday: parts.weekday, day: parts.day, month: parts.month };
}
