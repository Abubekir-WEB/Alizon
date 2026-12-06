import { describe, expect, it } from 'vitest';
import { routing } from '@/i18n/routing';
import { SIZE_UNITS } from '@/lib/units';
import { localeEnum, sizeUnitEnum } from './enums';

describe('database enums', () => {
  it('locale has exactly the site languages', () => {
    expect([...localeEnum.enumValues].sort()).toEqual([...routing.locales].sort());
  });

  it('size_unit has exactly the units the app can display', () => {
    expect(sizeUnitEnum.enumValues).toEqual(SIZE_UNITS);
  });
});
