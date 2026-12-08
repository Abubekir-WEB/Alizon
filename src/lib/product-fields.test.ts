import { describe, expect, it } from 'vitest';
import {
  checkCategoryText,
  checkProductText,
  parseSize,
  parseStock,
  type ProductText,
  sizeForInput,
  slugify,
  stockChange,
} from './product-fields';

const valid: ProductText = {
  slug: '',
  nameEn: '  White  teff ',
  nameAm: 'ነጭ ጤፍ',
  nameOm: '',
  descriptionEn: 'Clean.\r\n\r\n\r\nFrom Gojjam.  ',
  descriptionAm: '',
  descriptionOm: '',
  sizeAmount: '1.5',
  unit: 'kg',
  price: '1,250.50',
  oldPrice: '',
  aliases: 'tef,  teff',
};

describe('parseSize', () => {
  it('stores kg and litres as grams and millilitres without floating point', () => {
    expect(parseSize('1.5', 'kg')).toEqual({ sizeValue: 1500, sizeUnit: 'g' });
    expect(parseSize('0.25', 'l')).toEqual({ sizeValue: 250, sizeUnit: 'ml' });
    expect(parseSize('2,125', 'kg')).toEqual({ sizeValue: 2125, sizeUnit: 'g' });
    expect(parseSize('500', 'g')).toEqual({ sizeValue: 500, sizeUnit: 'g' });
    expect(parseSize('6', 'piece')).toEqual({ sizeValue: 6, sizeUnit: 'piece' });
    expect(parseSize('1', 'pack')).toEqual({ sizeValue: 1, sizeUnit: 'pack' });
  });

  it('refuses 0, fractions of grams or pieces, too many decimals and words', () => {
    expect(parseSize('0', 'kg')).toBeNull();
    expect(parseSize('0.000', 'kg')).toBeNull();
    expect(parseSize('1.5', 'g')).toBeNull();
    expect(parseSize('1.5', 'piece')).toBeNull();
    expect(parseSize('1.2345', 'kg')).toBeNull();
    expect(parseSize('-1', 'kg')).toBeNull();
    expect(parseSize('one', 'kg')).toBeNull();
    expect(parseSize('99999', 'kg')).toBeNull();
  });

  it('shows stored sizes the way they were typed', () => {
    expect(sizeForInput(1500, 'g')).toEqual({ amount: '1.5', unit: 'kg' });
    expect(sizeForInput(1000, 'ml')).toEqual({ amount: '1', unit: 'l' });
    expect(sizeForInput(1025, 'g')).toEqual({ amount: '1.025', unit: 'kg' });
    expect(sizeForInput(250, 'g')).toEqual({ amount: '250', unit: 'g' });
    expect(sizeForInput(12, 'piece')).toEqual({ amount: '12', unit: 'piece' });
    for (const [value, unit] of [
      [1500, 'g'],
      [1025, 'ml'],
      [999, 'g'],
      [4, 'pack'],
    ] as const) {
      const shown = sizeForInput(value, unit);
      expect(parseSize(shown.amount, shown.unit)).toEqual({ sizeValue: value, sizeUnit: unit });
    }
  });
});

describe('checkProductText', () => {
  it('cleans the text and turns prices into santim', () => {
    const result = checkProductText(valid);
    expect(result).toEqual({
      ok: true,
      values: {
        slug: 'white-teff',
        names: { en: 'White teff', am: 'ነጭ ጤፍ', om: null },
        descriptions: { en: 'Clean.\n\nFrom Gojjam.', am: null, om: null },
        sizeValue: 1500,
        sizeUnit: 'g',
        priceSantim: 125050,
        oldPriceSantim: null,
        aliases: 'tef, teff',
      },
    });
  });

  it('names each problem', () => {
    const result = checkProductText({
      ...valid,
      slug: 'Not A Slug',
      nameEn: '',
      sizeAmount: '1.5',
      unit: 'g',
      price: '12.345',
      oldPrice: '10',
      descriptionOm: 'Ibsa',
    });
    expect(result).toEqual({
      ok: false,
      fieldErrors: { nameEn: 'required', slug: 'slug_invalid', size: 'size_invalid', price: 'amount_invalid', nameOm: 'required' },
    });
  });

  it('wants an earlier price above the price, and refuses a price of 0', () => {
    expect(checkProductText({ ...valid, price: '100', oldPrice: '100' })).toMatchObject({
      ok: false,
      fieldErrors: { oldPrice: 'old_price_not_above' },
    });
    expect(checkProductText({ ...valid, price: '100', oldPrice: '120' })).toMatchObject({
      ok: true,
      values: { priceSantim: 10000, oldPriceSantim: 12000 },
    });
    expect(checkProductText({ ...valid, price: '0' })).toMatchObject({ ok: false, fieldErrors: { price: 'amount_invalid' } });
    expect(checkProductText({ ...valid, unit: 'tons' })).toMatchObject({ ok: false, fieldErrors: { unit: 'unit_invalid' } });
  });

  it('refuses text that is too long', () => {
    expect(checkProductText({ ...valid, nameAm: 'ጤ'.repeat(121), aliases: 'a'.repeat(501) })).toMatchObject({
      ok: false,
      fieldErrors: { nameAm: 'too_long', aliases: 'too_long' },
    });
  });
});

describe('checkCategoryText', () => {
  it('makes the slug from the English name', () => {
    expect(checkCategoryText({ slug: '', nameEn: 'Grains & Flour', nameAm: '', nameOm: 'Midhaan' })).toEqual({
      ok: true,
      values: { slug: 'grains-flour', names: { en: 'Grains & Flour', am: null, om: 'Midhaan' } },
    });
    expect(checkCategoryText({ slug: '', nameEn: 'ጥራጥሬ', nameAm: '', nameOm: '' })).toEqual({
      ok: false,
      fieldErrors: { slug: 'slug_invalid' },
    });
  });
});

describe('slugify', () => {
  it('keeps letters and digits, joined by single hyphens', () => {
    expect(slugify('  Café  Latte -- 1kg! ')).toBe('cafe-latte-1kg');
    expect(slugify('ጤፍ')).toBe('');
  });
});

describe('stock', () => {
  it('reads whole numbers of packs only', () => {
    expect(parseStock('12')).toBe(12);
    expect(parseStock(' 0 ')).toBe(0);
    expect(parseStock('1.5')).toBeNull();
    expect(parseStock('-3')).toBeNull();
    expect(parseStock('100001')).toBeNull();
  });

  it('adds, takes away or sets the count, never below 0', () => {
    expect(stockChange(10, 'add', 5)).toEqual({ change: 5, after: 15 });
    expect(stockChange(10, 'remove', 3)).toEqual({ change: -3, after: 7 });
    expect(stockChange(10, 'set', 4)).toEqual({ change: -6, after: 4 });
    expect(stockChange(10, 'remove', 11)).toEqual({ problem: 'below_zero' });
    expect(stockChange(10, 'set', 10)).toEqual({ problem: 'no_change' });
    expect(stockChange(10, 'add', 0)).toEqual({ problem: 'no_change' });
    expect(stockChange(99_999, 'add', 5)).toEqual({ problem: 'stock_invalid' });
    expect(stockChange(1, 'add', 1.5)).toEqual({ problem: 'stock_invalid' });
  });
});
