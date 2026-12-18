// `.ts` imports and no `@/` alias: the schema (src/db/schema/banners.ts) loads this file under plain Node.
import { type LocalDate, localDate, localMinuteOfDay, localTimeToUtc } from './addis-time.ts';
import { ethiopianClockTime, internationalTime, type PartOfDay, partOfDay } from './ethiopian-clock.ts';

/** The banner text every banner must have (the source text; other languages fall back to it). */
export const BANNER_SOURCE_LOCALE = 'en';

// Seasonal banners: which one a place shows, and when that next changes
// (docs/seasonal-banners-plan.md §5). Plain functions of the banners and the
// clock, so the shop, the admin and the tests share the same rules. Times are
// instants (UTC); staff type and read them in Addis Ababa time.

export const BANNER_PLACEMENTS = ['home_hero', 'category_top', 'cart', 'checkout_side'] as const;
export type BannerPlacement = (typeof BANNER_PLACEMENTS)[number];
export const BANNER_THEMES = ['coffee', 'indigo', 'teff', 'sky'] as const;
export type BannerTheme = (typeof BANNER_THEMES)[number];
export const BANNER_OCCASIONS = [
  'enkutatash',
  'meskel',
  'genna',
  'fasika',
  'eid_al_fitr',
  'eid_al_adha',
  'mawlid',
  'ramadan',
  'irreecha',
  'fasting_season',
  'custom',
] as const;
export type BannerOccasion = (typeof BANNER_OCCASIONS)[number];
/** Dates set by moon sighting: staff enter them after the official announcement; never suggested. */
export const MOON_SIGHTED: ReadonlySet<BannerOccasion> = new Set(['eid_al_fitr', 'eid_al_adha', 'mawlid', 'ramadan']);
export const BANNER_OVERRIDES = ['none', 'force_on', 'force_off'] as const;
export type BannerOverride = (typeof BANNER_OVERRIDES)[number];

export const BANNER_STATUSES = ['draft', 'scheduled', 'archived'] as const;

export type BannerTiming = {
  id: number;
  placement: BannerPlacement;
  status: (typeof BANNER_STATUSES)[number];
  override: BannerOverride;
  priority: number;
  startsAt: Date;
  endsAt: Date;
};

/** The five statuses staff see; "live" and "ended" come from the clock. */
export type BannerDisplayStatus = 'draft' | 'scheduled' | 'live' | 'ended' | 'archived';

/** Shown now: approved, not forced off, and forced on or within [start, end). */
export function isShowing(banner: BannerTiming, now: Date): boolean {
  if (banner.status !== 'scheduled' || banner.override === 'force_off') return false;
  if (banner.override === 'force_on') return true;
  return banner.startsAt <= now && now < banner.endsAt;
}

export function displayStatus(banner: BannerTiming, now: Date): BannerDisplayStatus {
  if (banner.status !== 'scheduled') return banner.status;
  if (isShowing(banner, now)) return 'live';
  return now >= banner.endsAt ? 'ended' : 'scheduled';
}

/** One banner per place: forced on first, then the highest priority, then the latest start, then the newest. */
export function chooseBanner<T extends BannerTiming>(banners: T[], placement: BannerPlacement, now: Date): T | null {
  let best: T | null = null;
  for (const banner of banners) {
    if (banner.placement !== placement || !isShowing(banner, now)) continue;
    if (!best || outranks(banner, best)) best = banner;
  }
  return best;
}

export function outranks(a: BannerTiming, b: BannerTiming): boolean {
  const forced = Number(a.override === 'force_on') - Number(b.override === 'force_on');
  if (forced !== 0) return forced > 0;
  if (a.priority !== b.priority) return a.priority > b.priority;
  if (a.startsAt.getTime() !== b.startsAt.getTime()) return a.startsAt > b.startsAt;
  return a.id > b.id;
}

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Next refuses a cached part shorter than this on a fully static page (ensureStatic 'navigation': the category pages). */
const MIN_EXPIRE = 300;

/**
 * The cache lifetime (seconds, for Next's cacheLife) of a place's banner, read
 * at `now`, when it can next change at `next` (docs/seasonal-banners-plan.md
 * §13). Rebuilt at that change: until then the cached copy is right. `stale`
 * is how long a phone keeps a prefetched page (30 s, Next's least). With the
 * change under 5 minutes away, expire can't follow it: one visit soon after
 * the change may still get the copy from before (Next serves it while it
 * rebuilds). Admin changes expire the copy at once (refreshBanners).
 */
export function bannerCacheLife(next: Date | null, now: Date): { stale: number; revalidate: number; expire: number } {
  if (!next) return { stale: 30, revalidate: HOUR, expire: DAY };
  const seconds = Math.max(1, Math.ceil((next.getTime() - now.getTime()) / 1000));
  return { stale: 30, revalidate: Math.min(seconds, HOUR), expire: Math.max(seconds + 1, MIN_EXPIRE) };
}

/**
 * The next instant after `now` when what these banners show can change (a
 * start or an end of an approved banner the clock still decides), or null.
 * The shop's cached banners expire then (src/server/banners-cache.ts).
 */
export function nextChangeAt(banners: BannerTiming[], now: Date): Date | null {
  let next: Date | null = null;
  for (const banner of banners) {
    if (banner.status !== 'scheduled' || banner.override !== 'none') continue;
    for (const time of [banner.startsAt, banner.endsAt]) {
      if (time > now && (!next || time < next)) next = time;
    }
  }
  return next;
}

/** Approved banners of one place whose shown times overlap: one of them hides the other then. */
export function overlaps(a: BannerTiming, b: BannerTiming): boolean {
  return a.id !== b.id && a.placement === b.placement && a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

export type BannerText = {
  title: string;
  subtitle: string | null;
  buttonText: string | null;
  imageAlt: string | null;
};

/**
 * The banner's text in `locale`, or in English when that language has none
 * yet (English is required). `lang` tells the page which language it is, so a
 * screen reader reads English words as English.
 */
export function pickText<T extends BannerText>(
  texts: Partial<Record<string, T>>,
  locale: string,
): (T & { lang: string }) | null {
  const own = texts[locale];
  if (own) return { ...own, lang: locale };
  const fallback = texts[BANNER_SOURCE_LOCALE];
  return fallback ? { ...fallback, lang: BANNER_SOURCE_LOCALE } : null;
}

const LOCAL_DATE_TIME = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/;

/** "2026-09-11T06:00" typed on the Addis Ababa clock → the instant; null if malformed. */
export function addisDateTimeToUtc(text: string): Date | null {
  const match = LOCAL_DATE_TIME.exec(text.trim());
  if (!match) return null;
  const [, date, hour, minute] = match;
  const hours = Number(hour);
  const minutes = Number(minute);
  if (hours > 23 || minutes > 59) return null;
  const [year, month, day] = date.split('-').map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return localTimeToUtc(date as LocalDate, hours * 60 + minutes);
}

/** How "copy to next year" moves a fixed holiday: by the Ethiopian or the Gregorian calendar. Others get no suggestion. */
export const NEXT_YEAR_RULE: Partial<Record<BannerOccasion, 'ethiopian' | 'gregorian'>> = {
  // Meskerem 1 and Meskerem 17: same Ethiopian day (11 or 12 September, 27 or 28 September).
  enkutatash: 'ethiopian',
  meskel: 'ethiopian',
  // Genna keeps its Gregorian day: the same Ethiopian day would drift a day after an Ethiopian leap year.
  genna: 'gregorian',
};

const ethiopicParts = new Intl.DateTimeFormat('en-u-ca-ethiopic', {
  timeZone: 'UTC',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** An Addis Ababa date in the Ethiopian calendar: 2026-09-11 is year 2019, month 1 (Meskerem), day 1. */
export function ethiopianDate(date: LocalDate): { year: number; month: number; day: number } {
  const [year, month, day] = date.split('-').map(Number);
  const parts: Record<string, string> = {};
  for (const { type, value } of ethiopicParts.formatToParts(new Date(Date.UTC(year, month - 1, day, 12)))) parts[type] = value;
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

function addDaysTo(date: LocalDate, days: number): LocalDate {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10) as LocalDate;
}

/**
 * The same holiday's date a year later, by `rule`; null if that day doesn't
 * exist then (Pagume 6, or 29 February). Staff check and approve it.
 */
export function sameDayNextYear(date: LocalDate, rule: 'ethiopian' | 'gregorian'): LocalDate | null {
  if (rule === 'gregorian') {
    const [year, month, day] = date.split('-').map(Number);
    const next = `${year + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return addDaysTo(next as LocalDate, 0) === next ? (next as LocalDate) : null;
  }
  const from = ethiopianDate(date);
  for (let days = 360; days <= 370; days++) {
    const candidate = addDaysTo(date, days);
    const to = ethiopianDate(candidate);
    if (to.year === from.year + 1 && to.month === from.month && to.day === from.day) return candidate;
  }
  return null;
}

/** An instant as staff type it on the Addis Ababa clock: "2026-09-11T06:00" (for datetime-local fields). */
export function addisInputValue(instant: Date): string {
  const minute = localMinuteOfDay(instant);
  return `${localDate(instant)}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

/** The words calendarLines() needs, from the message files ("Admin.banners.calendar"). */
export type CalendarWords = {
  partOfDay: Record<PartOfDay, string>;
  /** "{date}, {time}" */
  gregorian: string;
  /** "{date}, {part} {time}" (Ethiopian clock) */
  ethiopian: string;
};

function dateText(date: LocalDate, locale: string, calendar: 'gregory' | 'ethiopic'): string {
  const [year, month, day] = date.split('-').map(Number);
  // Intl gives Afaan Oromoo Gregorian month names in the Ethiopian calendar ("Fulbaana 1"): use the Latin Ethiopian names.
  const language = calendar === 'ethiopic' && locale !== 'am' ? 'en' : locale;
  const format = new Intl.DateTimeFormat(`${language}-u-ca-${calendar}`, {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const instant = new Date(Date.UTC(year, month - 1, day, 12));
  // The weekday is the same in both calendars: keep it in the page's language.
  const weekday = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'long' }).format(instant);
  return format
    .formatToParts(instant)
    .filter((part) => part.type !== 'era')
    .map((part) => (part.type === 'weekday' ? weekday : part.value))
    .join('')
    .trim();
}

/**
 * A moment typed on the Addis Ababa clock ("2026-09-11T06:00") in both
 * calendars, for the admin's date fields: "Friday, September 11, 2026, 6 AM"
 * and "Friday, Meskerem 1, 2019, morning 12:00" (Ethiopian clock). Null if
 * the text is not such a moment. Runs in the browser too (no server code).
 */
export function calendarLines(value: string, locale: string, words: CalendarWords): { gregorian: string; ethiopian: string } | null {
  const instant = addisDateTimeToUtc(value);
  if (!instant) return null;
  const date = localDate(instant);
  const minute = localMinuteOfDay(instant);
  return {
    gregorian: words.gregorian.replace('{date}', dateText(date, locale, 'gregory')).replace('{time}', internationalTime(minute)),
    ethiopian: words.ethiopian
      .replace('{date}', dateText(date, locale, 'ethiopic'))
      .replace('{part}', words.partOfDay[partOfDay(minute)])
      .replace('{time}', ethiopianClockTime(minute)),
  };
}
