import { describe, expect, it } from 'vitest';
import { formatOrderNumber, generateOrderNumber, normalizeOrderNumber, ORDER_NUMBER_PATTERN } from './order-number';

const pattern = new RegExp(ORDER_NUMBER_PATTERN);

describe('generateOrderNumber', () => {
  it('turns 40 random bits into 8 characters', () => {
    expect(generateOrderNumber(() => new Uint8Array([0, 0, 0, 0, 0]))).toBe('00000000');
    expect(generateOrderNumber(() => new Uint8Array([255, 255, 255, 255, 255]))).toBe('ZZZZZZZZ');
    expect(generateOrderNumber(() => new Uint8Array([0, 0, 0, 0, 33]))).toBe('00000011');
  });

  it('uses digits and capital letters without I, L, O and U', () => {
    for (let i = 0; i < 500; i++) {
      const number = generateOrderNumber();
      expect(number).toMatch(pattern);
      expect(number).not.toMatch(/[ILOU]/);
    }
  });

  it('gives different numbers each time', () => {
    const numbers = new Set(Array.from({ length: 1000 }, () => generateOrderNumber()));
    expect(numbers.size).toBe(1000);
  });

  it('needs exactly 5 random bytes', () => {
    expect(() => generateOrderNumber(() => new Uint8Array(4))).toThrow(RangeError);
  });
});

describe('order numbers typed by customers', () => {
  it('shows a number in two groups of four', () => {
    expect(formatOrderNumber('7KQ4M2XP')).toBe('7KQ4-M2XP');
  });

  it.each([
    ['7KQ4-M2XP', '7KQ4M2XP'],
    ['7kq4m2xp', '7KQ4M2XP'],
    [' 7KQ4 M2XP ', '7KQ4M2XP'],
    ['#7KQ4-M2XP', '7KQ4M2XP'],
    ['1O0I-L2XP', '1001-12XP'.replace('-', '')],
  ])('reads %s as %s', (input, expected) => {
    expect(normalizeOrderNumber(input)).toBe(expected);
  });

  it.each(['7KQ4M2X', '7KQ4M2XPQ', '7KQ4-M2XU', '', 'ጤፍ'])('rejects %s', (input) => {
    expect(normalizeOrderNumber(input)).toBeNull();
  });
});
