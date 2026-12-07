import { describe, expect, it } from 'vitest';
import {
  cartItemCount,
  MAX_CART_LINES,
  parseCart,
  quantityInCart,
  serializeCart,
  withQuantity,
} from './cart-cookie';

describe('cart cookie', () => {
  it('round-trips product IDs and quantities', () => {
    const lines = [
      { productId: 12, quantity: 2 },
      { productId: 7, quantity: 99 },
    ];
    expect(serializeCart(lines)).toBe('v1.12x2.7x99');
    expect(parseCart(serializeCart(lines))).toEqual(lines);
  });

  it('writes an empty value for an empty cart (the cookie is deleted)', () => {
    expect(serializeCart([])).toBe('');
    expect(parseCart('')).toEqual([]);
    expect(parseCart(undefined)).toEqual([]);
  });

  it('reads a URL-encoded value', () => {
    expect(parseCart('v1.12x2%2E7x1')).toEqual([
      { productId: 12, quantity: 2 },
      { productId: 7, quantity: 1 },
    ]);
  });

  it.each([
    ['another version', 'v2.12x2'],
    ['no version', '12x2.7x1'],
    ['broken escaping', 'v1.12x2%'],
    ['garbage', '<script>alert(1)</script>'],
  ])('ignores %s', (_, value) => {
    expect(parseCart(value)).toEqual([]);
  });

  it('drops lines with a quantity of zero, too large, negative or not a whole number', () => {
    expect(parseCart('v1.1x0.2x100.3x5000.4x-3.5x1,5.6x2e1.7x3')).toEqual([{ productId: 7, quantity: 3 }]);
  });

  it('drops product IDs that are zero, negative or not numbers', () => {
    expect(parseCart('v1.0x1.-4x1.abcx1.9x1.1234567890x1')).toEqual([{ productId: 9, quantity: 1 }]);
  });

  it('keeps the first line when a product appears twice', () => {
    expect(parseCart('v1.5x1.5x9')).toEqual([{ productId: 5, quantity: 1 }]);
  });

  it(`keeps at most ${MAX_CART_LINES} lines`, () => {
    const value = `v1.${Array.from({ length: 60 }, (_, i) => `${i + 1}x1`).join('.')}`;
    const lines = parseCart(value);
    expect(lines).toHaveLength(MAX_CART_LINES);
    expect(lines.at(-1)).toEqual({ productId: MAX_CART_LINES, quantity: 1 });
  });

  it('counts packs and finds a product’s quantity', () => {
    const lines = parseCart('v1.12x2.7x3');
    expect(cartItemCount(lines)).toBe(5);
    expect(quantityInCart(lines, 7)).toBe(3);
    expect(quantityInCart(lines, 99)).toBe(0);
  });

  it('sets, adds and removes lines without changing the order of the others', () => {
    const lines = parseCart('v1.12x2.7x3');
    expect(withQuantity(lines, 7, 5)).toEqual([
      { productId: 12, quantity: 2 },
      { productId: 7, quantity: 5 },
    ]);
    expect(withQuantity(lines, 3, 1)).toEqual([...lines, { productId: 3, quantity: 1 }]);
    expect(withQuantity(lines, 12, 0)).toEqual([{ productId: 7, quantity: 3 }]);
    expect(withQuantity(lines, 99, 0)).toEqual(lines);
  });
});
