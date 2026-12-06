import { describe, expect, it } from 'vitest';
import { formatEtb } from './money';

describe('formatEtb', () => {
  it.each([
    [0, 'ETB 0.00'],
    [5, 'ETB 0.05'],
    [99, 'ETB 0.99'],
    [100, 'ETB 1.00'],
    [9500, 'ETB 95.00'],
    [100000, 'ETB 1,000.00'],
    [125000, 'ETB 1,250.00'],
    [123456789, 'ETB 1,234,567.89'],
    [Number.MAX_SAFE_INTEGER, 'ETB 90,071,992,547,409.91'],
  ])('formats %i santim as %s', (santim, expected) => {
    expect(formatEtb(santim)).toBe(expected);
  });

  it('puts the minus sign before the currency', () => {
    expect(formatEtb(-2550)).toBe('-ETB 25.50');
    expect(formatEtb(-0)).toBe('ETB 0.00');
  });

  it.each([1.5, 0.1 + 0.2, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])(
    'rejects %s, which is not a safe integer number of santim',
    (value) => {
      expect(() => formatEtb(value)).toThrow(TypeError);
    },
  );
});
