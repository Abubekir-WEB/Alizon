import { describe, expect, it } from 'vitest';
import { etbInputText, formatEtb, formatEtbInText, lineTotalSantim, MAX_INPUT_SANTIM, parseEtbInput, sumSantim } from './money';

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

describe('formatEtbInText', () => {
  it('joins the currency and the amount with a no-break space', () => {
    expect(formatEtbInText(20000)).toBe('ETB 200.00');
    expect(formatEtbInText(-2550)).toBe('-ETB 25.50');
    expect(formatEtbInText(123456789)).toBe('ETB 1,234,567.89');
  });

  it('rejects amounts that are not whole santim', () => {
    expect(() => formatEtbInText(1.5)).toThrow(TypeError);
  });
});

describe('lineTotalSantim', () => {
  it('multiplies the unit price by the quantity in whole santim', () => {
    expect(lineTotalSantim(9500, 3)).toBe(28500);
    expect(lineTotalSantim(105000, 8)).toBe(840000);
    expect(lineTotalSantim(4000, 0)).toBe(0);
  });

  it.each([12.5, 0.1 + 0.2, Number.NaN])('rejects a unit price of %s santim', (price) => {
    expect(() => lineTotalSantim(price, 1)).toThrow(TypeError);
  });

  it.each([1.5, -1, Number.POSITIVE_INFINITY])('rejects a quantity of %s', (quantity) => {
    expect(() => lineTotalSantim(9500, quantity)).toThrow(RangeError);
  });

  it('refuses a total too large to stay exact', () => {
    expect(() => lineTotalSantim(Number.MAX_SAFE_INTEGER, 2)).toThrow(TypeError);
  });
});

describe('sumSantim', () => {
  it('adds amounts in whole santim', () => {
    expect(sumSantim([])).toBe(0);
    expect(sumSantim([28500, 840000, 5000])).toBe(873500);
  });

  it('rejects amounts that are not whole santim', () => {
    expect(() => sumSantim([100, 0.5])).toThrow(TypeError);
  });

  it('refuses a sum too large to stay exact', () => {
    expect(() => sumSantim([Number.MAX_SAFE_INTEGER, 1])).toThrow(TypeError);
  });
});

describe('reading an amount an admin typed', () => {
  it('reads birr and santim exactly, with or without separators', () => {
    expect(parseEtbInput('1250')).toBe(125000);
    expect(parseEtbInput('1,250')).toBe(125000);
    expect(parseEtbInput('1250.5')).toBe(125050);
    expect(parseEtbInput('1250.05')).toBe(125005);
    expect(parseEtbInput(' ETB 1,250.00 ')).toBe(125000);
    expect(parseEtbInput('0.10')).toBe(10);
    // 0.1 + 0.2 style float errors can't happen: digits are read as text.
    expect(parseEtbInput('1234567.89')).toBe(123456789);
  });

  it('refuses anything that is not a plain amount', () => {
    for (const text of ['', ' ', '-5', '1.234', '1,25', '12,50.00', 'abc', '1e3', '0x10', '1.', '.5', '١٢٣']) {
      expect(parseEtbInput(text), JSON.stringify(text)).toBeNull();
    }
  });

  it('refuses amounts above ETB 10,000,000', () => {
    expect(parseEtbInput('10,000,000')).toBe(MAX_INPUT_SANTIM);
    expect(parseEtbInput('10000000.01')).toBeNull();
    expect(parseEtbInput('99999999999999')).toBeNull();
  });
});

describe('etbInputText', () => {
  it('shows santim as an admin types ETB, and reads back the same', () => {
    expect(etbInputText(125050)).toBe('1250.50');
    expect(etbInputText(5)).toBe('0.05');
    expect(etbInputText(0)).toBe('0.00');
    for (const santim of [1, 99, 100, 123456789]) expect(parseEtbInput(etbInputText(santim))).toBe(santim);
    expect(() => etbInputText(1.5)).toThrow(RangeError);
    expect(() => etbInputText(-1)).toThrow(RangeError);
  });
});
