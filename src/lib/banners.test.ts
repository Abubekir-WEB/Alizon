import { describe, expect, it } from 'vitest';
import {
  addisDateTimeToUtc,
  addisInputValue,
  calendarLines,
  type BannerTiming,
  chooseBanner,
  displayStatus,
  ethiopianDate,
  isShowing,
  MOON_SIGHTED,
  NEXT_YEAR_RULE,
  nextChangeAt,
  overlaps,
  pickText,
  sameDayNextYear,
  bannerCacheLife,
} from './banners';

// Addis Ababa is UTC+3 all year: 00:00 there is 21:00 UTC the day before.
const addis = (text: string) => {
  const instant = addisDateTimeToUtc(text);
  if (!instant) throw new Error(text);
  return instant;
};

let nextId = 1;
function banner(overrides: Partial<BannerTiming> = {}): BannerTiming {
  return {
    id: nextId++,
    placement: 'home_hero',
    status: 'scheduled',
    override: 'none',
    priority: 0,
    startsAt: addis('2026-09-11T00:00'),
    endsAt: addis('2026-09-12T00:00'),
    ...overrides,
  };
}

describe('Addis Ababa times typed by staff', () => {
  it('reads the shop clock, not UTC', () => {
    expect(addis('2026-09-11T00:00').toISOString()).toBe('2026-09-10T21:00:00.000Z');
    expect(addis('2026-09-11T06:30').toISOString()).toBe('2026-09-11T03:30:00.000Z');
    expect(addis('2026-12-31T23:59').toISOString()).toBe('2026-12-31T20:59:00.000Z');
  });

  it('refuses times that are not on the calendar', () => {
    for (const text of ['2026-02-30T10:00', '2026-09-11T24:00', '2026-09-11T10:60', '2026-09-11', '11/09/2026 10:00', '']) {
      expect(addisDateTimeToUtc(text), text).toBeNull();
    }
  });
});

describe('when a banner shows', () => {
  const live = banner();

  it('starts exactly at its start time, Addis Ababa clock', () => {
    expect(isShowing(live, new Date(addis('2026-09-11T00:00').getTime() - 1))).toBe(false);
    expect(isShowing(live, addis('2026-09-11T00:00'))).toBe(true);
    // 22:00 UTC on 10 Sept is already 01:00 on 11 Sept in Addis Ababa.
    expect(isShowing(live, new Date('2026-09-10T22:00:00Z'))).toBe(true);
  });

  it('hides exactly at its end time', () => {
    expect(isShowing(live, new Date(addis('2026-09-12T00:00').getTime() - 1))).toBe(true);
    expect(isShowing(live, addis('2026-09-12T00:00'))).toBe(false);
    // 23:00 UTC on 11 Sept is 02:00 on 12 Sept in Addis Ababa: over.
    expect(isShowing(live, new Date('2026-09-11T23:00:00Z'))).toBe(false);
  });

  it('never shows a draft or an archived banner, even forced on', () => {
    const now = addis('2026-09-11T12:00');
    expect(isShowing(banner({ status: 'draft' }), now)).toBe(false);
    expect(isShowing(banner({ status: 'archived', override: 'force_on' }), now)).toBe(false);
    expect(isShowing(banner({ status: 'draft', override: 'force_on' }), now)).toBe(false);
  });

  it('follows the owner: forced on outside its dates, forced off inside them', () => {
    const before = addis('2026-09-01T12:00');
    const during = addis('2026-09-11T12:00');
    expect(isShowing(banner({ override: 'force_on' }), before)).toBe(true);
    expect(isShowing(banner({ override: 'force_off' }), during)).toBe(false);
  });
});

describe('the five statuses staff see', () => {
  it('works out live and ended from the clock', () => {
    const b = banner();
    expect(displayStatus(b, addis('2026-09-10T23:59'))).toBe('scheduled');
    expect(displayStatus(b, addis('2026-09-11T00:00'))).toBe('live');
    expect(displayStatus(b, addis('2026-09-12T00:00'))).toBe('ended');
    expect(displayStatus(banner({ status: 'draft' }), addis('2026-09-11T10:00'))).toBe('draft');
    expect(displayStatus(banner({ status: 'archived' }), addis('2026-09-11T10:00'))).toBe('archived');
    expect(displayStatus(banner({ override: 'force_on' }), addis('2026-09-20T10:00'))).toBe('live');
  });
});

describe('one banner per place', () => {
  const now = addis('2026-09-11T12:00');

  it('shows the highest priority, then the latest start, then the newest', () => {
    const low = banner({ priority: 10 });
    const high = banner({ priority: 50 });
    const later = banner({ priority: 50, startsAt: addis('2026-09-11T06:00') });
    expect(chooseBanner([low, high], 'home_hero', now)).toBe(high);
    expect(chooseBanner([low, high, later], 'home_hero', now)).toBe(later);
    const twin = { ...later, id: later.id + 100 };
    expect(chooseBanner([later, twin], 'home_hero', now)).toBe(twin);
  });

  it('puts a banner forced on first, whatever its priority', () => {
    const forced = banner({ priority: 0, override: 'force_on', startsAt: addis('2026-10-01T00:00'), endsAt: addis('2026-10-02T00:00') });
    expect(chooseBanner([banner({ priority: 100 }), forced], 'home_hero', now)).toBe(forced);
  });

  it('keeps places apart and skips banners not showing', () => {
    const cart = banner({ placement: 'cart', priority: 100 });
    const hidden = banner({ priority: 100, override: 'force_off' });
    const draft = banner({ priority: 100, status: 'draft' });
    const shown = banner({ priority: 1 });
    expect(chooseBanner([cart, hidden, draft, shown], 'home_hero', now)).toBe(shown);
    expect(chooseBanner([cart, hidden, draft, shown], 'checkout_side', now)).toBeNull();
  });

  it('finds approved banners of one place whose times overlap', () => {
    const a = banner();
    expect(overlaps(a, banner({ startsAt: addis('2026-09-11T23:00'), endsAt: addis('2026-09-13T00:00') }))).toBe(true);
    // Touching ends don't overlap: one ends at the instant the other starts.
    expect(overlaps(a, banner({ startsAt: addis('2026-09-12T00:00'), endsAt: addis('2026-09-13T00:00') }))).toBe(false);
    expect(overlaps(a, banner({ placement: 'cart' }))).toBe(false);
    expect(overlaps(a, a)).toBe(false);
  });
});

describe('when the shown banner can next change', () => {
  it('is the nearest future start or end of a banner the clock decides', () => {
    const a = banner();
    const b = banner({ startsAt: addis('2026-09-11T08:00'), endsAt: addis('2026-09-20T00:00') });
    expect(nextChangeAt([a, b], addis('2026-09-10T12:00'))).toEqual(addis('2026-09-11T00:00'));
    expect(nextChangeAt([a, b], addis('2026-09-11T00:00'))).toEqual(addis('2026-09-11T08:00'));
    expect(nextChangeAt([a, b], addis('2026-09-11T09:00'))).toEqual(addis('2026-09-12T00:00'));
    expect(nextChangeAt([a, b], addis('2026-09-25T00:00'))).toBeNull();
  });

  it('ignores drafts and banners the owner forced on or off', () => {
    const now = addis('2026-09-10T12:00');
    expect(nextChangeAt([banner({ status: 'draft' }), banner({ override: 'force_on' }), banner({ override: 'force_off' })], now)).toBeNull();
  });
});

describe('a missing translation', () => {
  const en = { title: 'Fresh for the new year', subtitle: null, buttonText: 'See groceries', imageAlt: null };
  const am = { title: 'ለአዲስ ዓመት ትኩስ', subtitle: null, buttonText: 'ግሮሰሪ ይመልከቱ', imageAlt: null };

  it('shows the language when it has text', () => {
    expect(pickText({ en, am }, 'am')).toEqual({ ...am, lang: 'am' });
  });

  it('falls back to English, marked as English', () => {
    expect(pickText({ en, am }, 'om')).toEqual({ ...en, lang: 'en' });
  });

  it('shows nothing without English', () => {
    expect(pickText({ am }, 'om')).toBeNull();
  });
});

describe('copy to next year', () => {
  it('reads Ethiopian calendar dates', () => {
    expect(ethiopianDate('2026-09-11')).toEqual({ year: 2019, month: 1, day: 1 });
    expect(ethiopianDate('2027-09-11')).toEqual({ year: 2019, month: 13, day: 6 });
  });

  it('keeps the Ethiopian day across an Ethiopian leap year (Pagume 6)', () => {
    // Meskerem 1 2019 is 11 September 2026; Meskerem 1 2020 is 12 September 2027.
    expect(sameDayNextYear('2026-09-11', 'ethiopian')).toBe('2027-09-12');
    expect(sameDayNextYear('2027-09-12', 'ethiopian')).toBe('2028-09-11');
    // Meskerem 17: 27 September 2026, 28 September 2027.
    expect(sameDayNextYear('2026-09-27', 'ethiopian')).toBe('2027-09-28');
    // Pagume 6 exists only in a leap year.
    expect(sameDayNextYear('2027-09-11', 'ethiopian')).toBeNull();
  });

  it('keeps the Gregorian day where that is the rule', () => {
    expect(sameDayNextYear('2027-01-07', 'gregorian')).toBe('2028-01-07');
    expect(sameDayNextYear('2028-02-29', 'gregorian')).toBeNull();
  });

  it('never suggests a moon-sighted holiday', () => {
    for (const occasion of MOON_SIGHTED) expect(NEXT_YEAR_RULE[occasion]).toBeUndefined();
  });
});

describe('dates in both calendars', () => {
  const words = {
    partOfDay: { morning: 'morning', afternoon: 'afternoon', evening: 'evening', night: 'night' },
    gregorian: '{date}, {time}',
    ethiopian: '{date}, {part} {time}',
  };

  it('shows a typed Addis Ababa moment in the Gregorian and the Ethiopian calendar and clock', () => {
    expect(calendarLines('2026-09-11T06:00', 'en', words)).toEqual({
      gregorian: 'Friday, September 11, 2026, 6 AM',
      ethiopian: 'Friday, Meskerem 1, 2019, morning 12:00',
    });
    expect(calendarLines('2026-09-11T21:30', 'am', words)?.ethiopian).toBe('ዓርብ፣ መስከረም 1 2019, evening 3:30');
    expect(calendarLines('2026-09-11T06:00', 'om', words)?.ethiopian).toMatch(/^Jimaata, Meskerem 1, 2019/);
    expect(calendarLines('not a date', 'en', words)).toBeNull();
  });

  it('writes an instant back as the Addis Ababa clock shows it', () => {
    expect(addisInputValue(new Date('2026-09-10T21:00:00Z'))).toBe('2026-09-11T00:00');
    expect(addisInputValue(addis('2026-12-31T23:59'))).toBe('2026-12-31T23:59');
  });
});

describe('bannerCacheLife', () => {
  const now = new Date('2026-09-10T20:00:00Z');
  const later = (seconds: number) => new Date(now.getTime() + seconds * 1000);

  it('expires the cached banner right after the next start or end', () => {
    expect(bannerCacheLife(later(1800), now)).toEqual({ stale: 30, revalidate: 1800, expire: 1801 });
    // Far away: checked hourly, still right until the change.
    expect(bannerCacheLife(later(3 * 86400), now)).toEqual({ stale: 30, revalidate: 3600, expire: 3 * 86400 + 1 });
  });

  it('keeps expire at 5 minutes or more, which fully static pages need', () => {
    expect(bannerCacheLife(later(90), now)).toEqual({ stale: 30, revalidate: 90, expire: 300 });
    expect(bannerCacheLife(later(0.2), now)).toEqual({ stale: 30, revalidate: 1, expire: 300 });
  });

  it('without a coming change: hourly, like the catalog', () => {
    expect(bannerCacheLife(null, now)).toEqual({ stale: 30, revalidate: 3600, expire: 86400 });
  });
});
