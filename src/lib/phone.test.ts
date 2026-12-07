import { describe, expect, it } from 'vitest';
import { ETHIOPIAN_MOBILE_PATTERN, formatEthiopianMobile, maskEthiopianMobile, normalizeEthiopianMobile } from './phone';

describe('normalizeEthiopianMobile', () => {
  it.each([
    ['0911234567', '+251911234567'],
    ['0911 23 45 67', '+251911234567'],
    ['0911-234-567', '+251911234567'],
    ['911234567', '+251911234567'],
    ['+251911234567', '+251911234567'],
    ['+251 911 234 567', '+251911234567'],
    ['251911234567', '+251911234567'],
    ['00251911234567', '+251911234567'],
    ['+251 0911 234 567', '+251911234567'],
    ['(0911) 234 567', '+251911234567'],
    ['0712345678', '+251712345678'],
    ['+251712345678', '+251712345678'],
  ])('reads %s as %s', (input, expected) => {
    const phone = normalizeEthiopianMobile(input);
    expect(phone).toBe(expected);
    expect(phone).toMatch(new RegExp(ETHIOPIAN_MOBILE_PATTERN));
  });

  it.each([
    ['a landline (Jimma)', '0471111234'],
    ['too short', '091123456'],
    ['too long', '09112345678'],
    ['letters', '09112345ab'],
    ['another country code', '+254711234567'],
    ['empty', ''],
    ['only a country code', '+251'],
  ])('rejects %s', (_, input) => {
    expect(normalizeEthiopianMobile(input)).toBeNull();
  });
});

describe('displaying a phone number', () => {
  it('writes it the local way', () => {
    expect(formatEthiopianMobile('+251911234567')).toBe('0911 234 567');
    expect(formatEthiopianMobile('+251712345678')).toBe('0712 345 678');
  });

  it('masks all but the last three digits', () => {
    expect(maskEthiopianMobile('+251911234567')).toBe('09•• ••• 567');
  });
});
