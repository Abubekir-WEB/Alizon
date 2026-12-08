import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, isoWeekday, localDate, localEndMinute, localMinuteOfDay, localTimeToUtc } from './addis-time';

describe('Addis Ababa dates and clock times', () => {
  it('puts an instant on the Addis Ababa date, not the UTC one, around midnight', () => {
    // 20:59Z is 23:59 in Addis Ababa; 21:00Z is already the next day there.
    expect(localDate(new Date('2026-12-09T20:59:00Z'))).toBe('2026-12-09');
    expect(localDate(new Date('2026-12-09T21:00:00Z'))).toBe('2026-12-10');
    expect(localDate(new Date('2026-12-09T21:30:00Z'))).toBe('2026-12-10');
    // Late at night in UTC is already morning in Addis Ababa.
    expect(localDate(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01-01');
  });

  it('reads the Addis Ababa clock (UTC + 3, no daylight saving time)', () => {
    expect(localMinuteOfDay(new Date('2026-12-10T06:00:00Z'))).toBe(9 * 60);
    expect(localMinuteOfDay(new Date('2026-12-09T21:30:00Z'))).toBe(30);
    expect(localMinuteOfDay(new Date('2026-06-10T06:00:00Z'))).toBe(9 * 60); // same offset in June
  });

  it('turns an Addis Ababa date and clock time into UTC', () => {
    expect(localTimeToUtc('2026-12-14', 9 * 60).toISOString()).toBe('2026-12-14T06:00:00.000Z');
    // 00:30 on the 10th is 21:30 UTC on the 9th.
    expect(localTimeToUtc('2026-12-10', 30).toISOString()).toBe('2026-12-09T21:30:00.000Z');
    // 1440: the midnight that ends the day.
    expect(localTimeToUtc('2026-12-10', 1440).toISOString()).toBe('2026-12-10T21:00:00.000Z');
    expect(() => localTimeToUtc('2026-12-10', 1441)).toThrow(RangeError);
    expect(() => localTimeToUtc('2026-02-30', 0)).toThrow(RangeError);
  });

  it('counts dates and weekdays as calendar days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29'); // leap year
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-09', '2026-12-10')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-07')).toBe(7);
    expect(isoWeekday('2026-12-14')).toBe(1); // Monday
    expect(isoWeekday('2026-12-13')).toBe(7); // Sunday
  });

  it('ends a range at 1440 when it ends at midnight', () => {
    const startsAt = localTimeToUtc('2026-12-10', 22 * 60);
    expect(localEndMinute(startsAt, localTimeToUtc('2026-12-10', 1440))).toBe(1440);
    expect(localEndMinute(startsAt, localTimeToUtc('2026-12-10', 23 * 60))).toBe(23 * 60);
  });
});
