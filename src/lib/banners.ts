// `.ts` imports and no `@/` alias: the schema (src/db/schema/banners.ts) loads this file under plain Node.
import { type LocalDate, localTimeToUtc } from './addis-time.ts';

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

function outranks(a: BannerTiming, b: BannerTiming): boolean {
  const forced = Number(a.override === 'force_on') - Number(b.override === 'force_on');
  if (forced !== 0) return forced > 0;
  if (a.priority !== b.priority) return a.priority > b.priority;
  if (a.startsAt.getTime() !== b.startsAt.getTime()) return a.startsAt > b.startsAt;
  return a.id > b.id;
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
