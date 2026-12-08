import { describe, expect, it } from 'vitest';
import {
  dateNames,
  ethiopianClockTime,
  internationalTime,
  internationalTimeRange,
  partOfDay,
  type SlotTimeMessages,
  slotTimeText,
} from './ethiopian-clock';

const h = (hour: number, minute = 0) => hour * 60 + minute;

// The English wording from messages/en.json ("Delivery.time").
const english: SlotTimeMessages = {
  partOfDay: { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening', night: 'Night' },
  range: ({ part, start, end }) => `${part} ${start}–${end}`,
  rangeAcross: ({ startPart, start, endPart, end }) => `${startPart} ${start} – ${endPart} ${end}`,
  withInternational: ({ time, international }) => `${time} (${international})`,
};

describe('the Ethiopian clock', () => {
  it.each([
    [h(0), '6:00', 'night'],
    [h(5, 59), '11:59', 'night'],
    [h(6), '12:00', 'morning'],
    [h(7), '1:00', 'morning'],
    [h(9), '3:00', 'morning'],
    [h(11, 59), '5:59', 'morning'],
    [h(12), '6:00', 'afternoon'],
    [h(15), '9:00', 'afternoon'],
    [h(17, 59), '11:59', 'afternoon'],
    [h(18), '12:00', 'evening'],
    [h(23, 30), '5:30', 'evening'],
    [h(24), '6:00', 'night'],
  ])('shows %i minutes after midnight as %s, %s', (minute, time, part) => {
    expect(ethiopianClockTime(minute)).toBe(time);
    expect(partOfDay(minute)).toBe(part);
  });

  it('writes the international time in brackets the short way', () => {
    expect(internationalTimeRange(h(9), h(11))).toBe('9–11 AM');
    expect(internationalTimeRange(h(15), h(17))).toBe('3–5 PM');
    expect(internationalTimeRange(h(11), h(13))).toBe('11 AM–1 PM');
    expect(internationalTimeRange(h(9, 30), h(11))).toBe('9:30–11 AM');
    expect(internationalTimeRange(h(12), h(14))).toBe('12–2 PM');
    expect(internationalTimeRange(h(22), h(24))).toBe('10 PM–12 AM');
  });

  it('writes one international time with its half of the day', () => {
    expect(internationalTime(h(9))).toBe('9 AM');
    expect(internationalTime(h(21, 5))).toBe('9:05 PM');
    expect(internationalTime(h(0, 30))).toBe('12:30 AM');
    expect(internationalTime(h(12))).toBe('12 PM');
  });
});

describe('delivery slot times', () => {
  const ethiopicOnly = { internationalTime: false };
  const withInternational = { internationalTime: true };

  it('show the part of the day once when both ends are in it', () => {
    expect(slotTimeText(h(9), h(11), english, ethiopicOnly)).toBe('Morning 3:00–5:00');
    expect(slotTimeText(h(9), h(11), english, withInternational)).toBe('Morning 3:00–5:00 (9–11 AM)');
    expect(slotTimeText(h(15), h(17), english, withInternational)).toBe('Afternoon 9:00–11:00 (3–5 PM)');
  });

  it('end a range in the part of the day it closes: 10:00–12:00 is morning, 15:00–18:00 afternoon', () => {
    expect(slotTimeText(h(10), h(12), english, ethiopicOnly)).toBe('Morning 4:00–6:00');
    expect(slotTimeText(h(15), h(18), english, ethiopicOnly)).toBe('Afternoon 9:00–12:00');
  });

  it('name both parts of the day when a range crosses 6 AM, noon or 6 PM', () => {
    expect(slotTimeText(h(17), h(19), english, withInternational)).toBe('Afternoon 11:00 – Evening 1:00 (5–7 PM)');
    expect(slotTimeText(h(11), h(13), english, ethiopicOnly)).toBe('Morning 5:00 – Afternoon 7:00');
    expect(slotTimeText(h(5), h(7), english, ethiopicOnly)).toBe('Night 11:00 – Morning 1:00');
  });

  it('end a slot at midnight in the evening', () => {
    expect(slotTimeText(h(22), h(24), english, withInternational)).toBe('Evening 4:00–6:00 (10 PM–12 AM)');
  });
});

describe('delivery dates', () => {
  it('use the Gregorian calendar in English and the Ethiopian calendar in Amharic and Afaan Oromoo', () => {
    // Thursday 10 December 2026 is Tahsas 1, 2019 in the Ethiopian calendar.
    expect(dateNames('2026-12-10', 'en')).toEqual({ weekday: 'Thursday', day: '10', month: 'December' });
    expect(dateNames('2026-12-10', 'am')).toEqual({ weekday: 'ሐሙስ', day: '1', month: 'ታኅሣሥ' });
    expect(dateNames('2026-12-10', 'om')).toEqual({ weekday: 'Kamisa', day: '1', month: 'Mudde' });
  });

  it('give the weekday of the Addis Ababa date, whatever the server’s time zone', () => {
    expect(dateNames('2026-12-13', 'en').weekday).toBe('Sunday');
    expect(dateNames('2026-12-14', 'en').weekday).toBe('Monday');
  });
});
