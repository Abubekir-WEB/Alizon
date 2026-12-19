import { describe, expect, it } from 'vitest';
import { parseReorderSummary, type ReorderSummary, serializeReorderSummary } from './reorder-summary';

const summary: ReorderSummary = {
  orderNumber: 'ABCD2345',
  added: 3,
  limited: [12],
  unavailable: [7, 9],
  changed: [
    { productId: 12, oldPriceSantim: 42050 },
    { productId: 4, oldPriceSantim: 100 },
  ],
  cartFull: [],
};

describe('reorder summary cookie', () => {
  it('round-trips', () => {
    const value = serializeReorderSummary(summary);
    expect(value).toBe('v1.ABCD2345.3.12.7-9.12x42050-4x100.');
    expect(parseReorderSummary(value)).toEqual(summary);
  });

  it('has no order number for a saved list', () => {
    const fromList = { ...summary, orderNumber: null, changed: [] };
    expect(serializeReorderSummary(fromList)).toBe('v1..3.12.7-9..');
    expect(parseReorderSummary(serializeReorderSummary(fromList))).toEqual(fromList);
  });

  it('keeps empty lists empty', () => {
    const empty = { ...summary, added: 0, limited: [], unavailable: [], changed: [], cartFull: [5] };
    expect(parseReorderSummary(serializeReorderSummary(empty))).toEqual(empty);
  });

  it('caps the lists', () => {
    const many = { ...summary, unavailable: Array.from({ length: 80 }, (_, i) => i + 1) };
    expect(parseReorderSummary(serializeReorderSummary(many))?.unavailable).toHaveLength(50);
  });

  it.each([
    undefined,
    '',
    'v2.ABCD2345.3....',
    'v1.abcd2345.3....', // lower case: not an order number
    'v1.ABCD2345.3.1,2...', // wrong separator
    'v1.ABCD2345.3.1..2y5.', // wrong price form
    'v1.ABCD2345.100....', // more lines than a cart holds
    'v1.ABCD2345.3.....', // a part too many
  ])('rejects %j', (value) => {
    expect(parseReorderSummary(value)).toBeNull();
  });
});
