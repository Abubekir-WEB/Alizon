import { describe, expect, it } from 'vitest';
import { weekdayText } from './delivery-text';

describe('weekdayText', () => {
  it('names ISO weekdays from Monday (1) to Sunday (7)', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((day) => weekdayText('en', day))).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);
  });

  it('gives seven different names in Amharic and Afaan Oromoo', () => {
    for (const locale of ['am', 'om'] as const) {
      const names = [1, 2, 3, 4, 5, 6, 7].map((day) => weekdayText(locale, day));
      expect(new Set(names).size).toBe(7);
      expect(names.every((name) => name.length > 0 && !/[A-Z]{3}|\d/.test(name))).toBe(true);
    }
    expect(weekdayText('am', 1)).toBe('ሰኞ');
  });
});
