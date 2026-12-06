import { describe, expect, it } from 'vitest';
import { sizeLabel } from './units';

describe('sizeLabel', () => {
  it.each([
    [250, 'g', { key: 'g', amount: 250 }],
    [999, 'g', { key: 'g', amount: 999 }],
    [1000, 'g', { key: 'kg', amount: 1 }],
    [5000, 'g', { key: 'kg', amount: 5 }],
    [1250, 'g', { key: 'kg', amount: 1.25 }],
    [500, 'ml', { key: 'ml', amount: 500 }],
    [1000, 'ml', { key: 'l', amount: 1 }],
    [1500, 'ml', { key: 'l', amount: 1.5 }],
    [1, 'piece', { key: 'piece', amount: 1 }],
    [1000, 'piece', { key: 'piece', amount: 1000 }],
  ] as const)('%i %s -> %o', (value, unit, expected) => {
    expect(sizeLabel(value, unit)).toEqual(expected);
  });

  it.each([0, -1, 1.5, Number.NaN])('rejects %s', (value) => {
    expect(() => sizeLabel(value, 'g')).toThrow(RangeError);
  });
});
