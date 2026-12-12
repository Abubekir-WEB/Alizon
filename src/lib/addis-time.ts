// Dates and clock times in Addis Ababa, where every delivery happens. Times
// are stored in UTC (timestamptz); the dates, weekdays and clock times that
// shoppers see and that slot templates use are Addis Ababa's (CLAUDE.md "Money
// and time"). Ethiopia has no daylight saving time (UTC+3 all year), but these
// conversions ask the time zone database anyway instead of assuming +3.
// No imports: the seed and jobs scripts run this file with Node.

export const SHOP_TIME_ZONE = 'Africa/Addis_Ababa';

/** A calendar date in Addis Ababa, "YYYY-MM-DD" (Gregorian, as stored and computed). */
export type LocalDate = string;

const MINUTES_PER_DAY = 24 * 60;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: SHOP_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

type DateParts = { year: number; month: number; day: number };
type LocalParts = DateParts & { hour: number; minute: number; second: number };

function localParts(instant: Date): LocalParts {
  if (Number.isNaN(instant.getTime())) throw new RangeError('Invalid date');
  const parts: Record<string, string> = {};
  for (const { type, value } of partsFormat.formatToParts(instant)) parts[type] = value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

const pad = (value: number, length = 2) => String(value).padStart(length, '0');

function formatDate({ year, month, day }: DateParts): LocalDate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

function parseDate(date: LocalDate): DateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const parts = match && { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
  // Date.UTC rolls 2026-02-30 over to March; a real date comes back unchanged.
  if (!parts || formatDate(utcDateParts(Date.UTC(parts.year, parts.month - 1, parts.day))) !== date) {
    throw new RangeError(`Not a date (YYYY-MM-DD): "${date}"`);
  }
  return parts;
}

function utcDateParts(time: number): DateParts {
  const date = new Date(time);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate() };
}

/** The Addis Ababa date of an instant: 2026-12-09T21:30Z is "2026-12-10" (00:30 there). */
export function localDate(instant: Date): LocalDate {
  return formatDate(localParts(instant));
}

/** Minutes after midnight on the Addis Ababa clock (0-1439): 06:00Z is 540 (09:00). */
export function localMinuteOfDay(instant: Date): number {
  const { hour, minute } = localParts(instant);
  return hour * 60 + minute;
}

/** The date `days` days after `date` (before it, when negative). */
export function addDays(date: LocalDate, days: number): LocalDate {
  const { year, month, day } = parseDate(date);
  return formatDate(utcDateParts(Date.UTC(year, month - 1, day + days)));
}

/** Whole days from one date to another: 1 when `to` is the day after `from`. */
export function daysBetween(from: LocalDate, to: LocalDate): number {
  const a = parseDate(from);
  const b = parseDate(to);
  return Math.round((Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / 86_400_000);
}

/** ISO weekday of a date: 1 = Monday ... 7 = Sunday. */
export function isoWeekday(date: LocalDate): number {
  const { year, month, day } = parseDate(date);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
}

/** How many minutes Addis Ababa's clock is ahead of UTC at an instant (180). */
function offsetMinutes(time: number): number {
  const local = localParts(new Date(time));
  const localAsUtc = Date.UTC(local.year, local.month - 1, local.day, local.hour, local.minute, local.second);
  return Math.round((localAsUtc - Math.floor(time / 1000) * 1000) / 60_000);
}

/**
 * The instant when Addis Ababa's clock shows `minuteOfDay` on `date`. 1440 is
 * the midnight at the end of that day (a slot that ends at midnight).
 */
export function localTimeToUtc(date: LocalDate, minuteOfDay: number): Date {
  if (!Number.isInteger(minuteOfDay) || minuteOfDay < 0 || minuteOfDay > MINUTES_PER_DAY) {
    throw new RangeError(`Minute of day must be 0-${MINUTES_PER_DAY}, got ${minuteOfDay}`);
  }
  const { year, month, day } = parseDate(date);
  const asUtc = Date.UTC(year, month - 1, day, 0, minuteOfDay);
  // Twice, for time zones whose offset differs between the guess and the answer.
  const guess = asUtc - offsetMinutes(asUtc) * 60_000;
  return new Date(asUtc - offsetMinutes(guess) * 60_000);
}

/**
 * The end of a time range as minutes after midnight on its start's day: an
 * end at midnight is 1440, not 0, so "22:00-24:00" stays in order.
 */
export function localEndMinute(startsAt: Date, endsAt: Date): number {
  const minute = localMinuteOfDay(endsAt);
  return minute === 0 && localDate(endsAt) !== localDate(startsAt) ? MINUTES_PER_DAY : minute;
}
