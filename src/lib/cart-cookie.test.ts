import { describe, expect, it } from 'vitest';
import {
  cartItemCount,
  MAX_CART_LINES,
  MAX_SAVED_LINES,
  parseCart,
  parseRemovedLine,
  quantityInCart,
  serializeCart,
  serializeRemovedLine,
  withLineAt,
  withQuantity,
} from './cart-cookie';

describe('cart cookie', () => {
  it('round-trips product IDs and quantities', () => {
    const lines = [
      { productId: 12, quantity: 2 },
      { productId: 7, quantity: 99 },
    ];
    expect(serializeCart(lines)).toBe('v2.12x2.7x99');
    expect(parseCart(serializeCart(lines))).toEqual(lines);
  });

  it('round-trips the replace-if-it-runs-out choice, and still reads v1 carts', () => {
    const lines = [
      { productId: 12, quantity: 2, replace: true },
      { productId: 7, quantity: 1 },
    ];
    expect(serializeCart(lines)).toBe('v2.12x2r.7x1');
    expect(parseCart('v2.12x2r.7x1')).toEqual(lines);
    expect(parseCart('v1.12x2.7x1')).toEqual([
      { productId: 12, quantity: 2 },
      { productId: 7, quantity: 1 },
    ]);
    // Other flags, a flag on its own and other versions are not lines.
    expect(parseCart('v2.12x2f.7xr.8x1rr.9x1')).toEqual([{ productId: 9, quantity: 1 }]);
    expect(parseCart('v3.12x2')).toEqual([]);
  });

  it('keeps the choice when the quantity changes', () => {
    expect(withQuantity([{ productId: 12, quantity: 2, replace: true }], 12, 5)).toEqual([
      { productId: 12, quantity: 5, replace: true },
    ]);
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
    ['another version', 'v9.12x2'],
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
    // The saved-for-later cookie uses the same format with its own limit.
    expect(parseCart(value, MAX_SAVED_LINES)).toHaveLength(MAX_SAVED_LINES);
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

describe('putting a removed line back ("Undo")', () => {
  const lines = [
    { productId: 7, quantity: 3 },
    { productId: 12, quantity: 1 },
  ];

  it('puts the line where it was, or at the end when the cart got shorter', () => {
    expect(withLineAt(lines, 5, 2, 0)).toEqual([{ productId: 5, quantity: 2 }, ...lines]);
    expect(withLineAt(lines, 5, 2, 1)).toEqual([lines[0], { productId: 5, quantity: 2 }, lines[1]]);
    expect(withLineAt(lines, 5, 2, 9)).toEqual([...lines, { productId: 5, quantity: 2 }]);
    expect(withLineAt([], 5, 2, 3)).toEqual([{ productId: 5, quantity: 2 }]);
    // A product already in the cart moves there with the new quantity: never two lines.
    expect(withLineAt(lines, 12, 4, 0)).toEqual([{ productId: 12, quantity: 4 }, lines[0]]);
  });

  it('round-trips the removed line through its cookie', () => {
    const line = { productId: 12, quantity: 3, index: 4 };
    expect(serializeRemovedLine(line)).toBe('v1.12x3@4');
    expect(parseRemovedLine(serializeRemovedLine(line))).toEqual(line);
  });

  it('ignores a removed-line cookie that is not as written', () => {
    for (const value of [undefined, null, '', 'v1.12x3', 'v2.12x3@4', 'v1.0x3@4', 'v1.12x0@4', 'v1.12x100@4', `v1.12x3@${MAX_CART_LINES}`, 'v1.12x3@4.5', 'v1.-1x3@4']) {
      expect(parseRemovedLine(value), String(value)).toBeNull();
    }
  });
});
