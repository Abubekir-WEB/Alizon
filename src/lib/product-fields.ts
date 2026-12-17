// Checks for what an admin types about a product or category (the product
// form, the bulk table and CSV import use the same rules). Plain functions, no
// database: they turn text into stored values (integer santim, pack sizes in
// grams, millilitres, pieces or packs) or name the problem.

import { parseEtbInput } from './money';
import type { SizeUnit } from './units';

/** Units the admin chooses from: kg and L are stored as grams and millilitres. */
export const INPUT_UNITS = ['kg', 'g', 'l', 'ml', 'piece', 'pack'] as const;
export type InputUnit = (typeof INPUT_UNITS)[number];

export const NAME_MAX = 120;
export const DESCRIPTION_MAX = 2000;
export const ALIASES_MAX = 500;
export const SLUG_MAX = 100;
export const BRAND_MAX = 60;
/** Packs in stock (or one stock change) at most. */
export const STOCK_MAX = 100_000;
const SIZE_MAX = 1_000_000;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isInputUnit(value: string): value is InputUnit {
  return (INPUT_UNITS as readonly string[]).includes(value);
}

/**
 * A pack size from the form: "1.5" kg is 1500 g, "500" g is 500 g, "6" pieces.
 * kg and L take up to 3 decimals; the other units whole numbers. Integer math
 * only. Returns null if the text is not such a number or is 0.
 */
export function parseSize(amount: string, unit: InputUnit): { sizeValue: number; sizeUnit: SizeUnit } | null {
  const text = amount.trim().replace(',', '.');
  const thousands = unit === 'kg' || unit === 'l';
  const match = (thousands ? /^(\d{1,4})(?:\.(\d{1,3}))?$/ : /^(\d{1,7})$/).exec(text);
  if (!match) return null;
  const value = thousands ? Number(match[1]) * 1000 + Number((match[2] ?? '').padEnd(3, '0')) : Number(match[1]);
  if (value <= 0 || value > SIZE_MAX) return null;
  const sizeUnit: SizeUnit = unit === 'kg' ? 'g' : unit === 'l' ? 'ml' : unit;
  return { sizeValue: value, sizeUnit };
}

/** The form's amount and unit for a stored pack size: 1500 g is "1.5" kg, 250 g stays "250" g. */
export function sizeForInput(sizeValue: number, sizeUnit: SizeUnit): { amount: string; unit: InputUnit } {
  if ((sizeUnit === 'g' || sizeUnit === 'ml') && sizeValue >= 1000) {
    const whole = Math.floor(sizeValue / 1000);
    const rest = String(sizeValue % 1000).padStart(3, '0').replace(/0+$/, '');
    return { amount: rest ? `${whole}.${rest}` : String(whole), unit: sizeUnit === 'g' ? 'kg' : 'l' };
  }
  return { amount: String(sizeValue), unit: sizeUnit };
}

/** A whole number of packs, 0 to STOCK_MAX, or null. */
export function parseStock(text: string): number | null {
  const match = /^\d{1,6}$/.exec(text.trim());
  if (!match) return null;
  const value = Number(match[0]);
  return value <= STOCK_MAX ? value : null;
}

/** Lowercase words joined by hyphens: "White teff 1kg" becomes "white-teff-1kg". */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');
}

export function isSlug(text: string): boolean {
  return text.length <= SLUG_MAX && SLUG.test(text);
}

export type ProductFieldProblem =
  | 'required'
  | 'too_long'
  | 'slug_invalid'
  | 'size_invalid'
  | 'unit_invalid'
  | 'amount_invalid'
  | 'old_price_not_above'
  | 'stock_invalid';

/** What the product form and CSV rows give, all as text. */
export type ProductText = {
  slug: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
  descriptionEn: string;
  descriptionAm: string;
  descriptionOm: string;
  sizeAmount: string;
  unit: string;
  price: string;
  oldPrice: string;
  aliases: string;
};

export type ProductValues = {
  slug: string;
  names: { en: string; am: string | null; om: string | null };
  descriptions: { en: string | null; am: string | null; om: string | null };
  sizeValue: number;
  sizeUnit: SizeUnit;
  priceSantim: number;
  oldPriceSantim: number | null;
  aliases: string;
};

export type ProductFieldName =
  | 'slug'
  | 'nameEn'
  | 'nameAm'
  | 'nameOm'
  | 'descriptionEn'
  | 'descriptionAm'
  | 'descriptionOm'
  | 'size'
  | 'unit'
  | 'price'
  | 'oldPrice'
  | 'aliases';

export type ProductFieldErrors = Partial<Record<ProductFieldName, ProductFieldProblem>>;

/** Collapses runs of spaces and trims; '' stays ''. */
function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A description keeps its line breaks but loses trailing spaces and empty lines at the ends. */
function cleanDescription(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Checks a product's fields. English name, size, unit and price are required;
 * Amharic and Afaan Oromoo names and the descriptions are optional (the shop
 * shows English when one is missing). An old price must be above the price.
 * The slug is made from the English name when left empty.
 */
export function checkProductText(
  input: ProductText,
): { ok: true; values: ProductValues } | { ok: false; fieldErrors: ProductFieldErrors } {
  const errors: ProductFieldErrors = {};
  const nameEn = clean(input.nameEn);
  const nameAm = clean(input.nameAm);
  const nameOm = clean(input.nameOm);
  if (!nameEn) errors.nameEn = 'required';
  for (const [field, value] of [
    ['nameEn', nameEn],
    ['nameAm', nameAm],
    ['nameOm', nameOm],
  ] as const) {
    if (value.length > NAME_MAX) errors[field] = 'too_long';
  }
  const descriptions = {
    en: cleanDescription(input.descriptionEn),
    am: cleanDescription(input.descriptionAm),
    om: cleanDescription(input.descriptionOm),
  };
  if (descriptions.en.length > DESCRIPTION_MAX) errors.descriptionEn = 'too_long';
  if (descriptions.am.length > DESCRIPTION_MAX) errors.descriptionAm = 'too_long';
  if (descriptions.om.length > DESCRIPTION_MAX) errors.descriptionOm = 'too_long';
  // A description is shown with its language's name: one without the other is a mistake.
  if (descriptions.am && !nameAm) errors.nameAm = 'required';
  if (descriptions.om && !nameOm) errors.nameOm = 'required';

  const slug = clean(input.slug).toLowerCase() || slugify(nameEn);
  if (!slug) errors.slug = nameEn ? 'slug_invalid' : 'required';
  else if (!isSlug(slug)) errors.slug = 'slug_invalid';

  const unit = clean(input.unit).toLowerCase();
  let size: ReturnType<typeof parseSize> = null;
  if (!isInputUnit(unit)) errors.unit = 'unit_invalid';
  else if (!clean(input.sizeAmount)) errors.size = 'required';
  else {
    size = parseSize(input.sizeAmount, unit);
    if (!size) errors.size = 'size_invalid';
  }

  let priceSantim: number | null = null;
  if (!clean(input.price)) errors.price = 'required';
  else {
    priceSantim = parseEtbInput(input.price);
    if (priceSantim === null || priceSantim <= 0) errors.price = 'amount_invalid';
  }
  let oldPriceSantim: number | null = null;
  if (clean(input.oldPrice)) {
    oldPriceSantim = parseEtbInput(input.oldPrice);
    if (oldPriceSantim === null || oldPriceSantim <= 0) errors.oldPrice = 'amount_invalid';
    else if (priceSantim !== null && oldPriceSantim <= priceSantim) errors.oldPrice = 'old_price_not_above';
  }
  const aliases = clean(input.aliases);
  if (aliases.length > ALIASES_MAX) errors.aliases = 'too_long';

  if (Object.keys(errors).length > 0 || !size || priceSantim === null) {
    return { ok: false, fieldErrors: errors };
  }
  return {
    ok: true,
    values: {
      slug,
      names: { en: nameEn, am: nameAm || null, om: nameOm || null },
      descriptions: {
        en: descriptions.en || null,
        am: descriptions.am || null,
        om: descriptions.om || null,
      },
      sizeValue: size.sizeValue,
      sizeUnit: size.sizeUnit,
      priceSantim,
      oldPriceSantim,
      aliases,
    },
  };
}

/** A category's names: English required, the others optional. */
export function checkCategoryText(input: {
  slug: string;
  nameEn: string;
  nameAm: string;
  nameOm: string;
}):
  | { ok: true; values: { slug: string; names: { en: string; am: string | null; om: string | null } } }
  | { ok: false; fieldErrors: Partial<Record<'slug' | 'nameEn' | 'nameAm' | 'nameOm', ProductFieldProblem>> } {
  const errors: Partial<Record<'slug' | 'nameEn' | 'nameAm' | 'nameOm', ProductFieldProblem>> = {};
  const names = { en: clean(input.nameEn), am: clean(input.nameAm), om: clean(input.nameOm) };
  if (!names.en) errors.nameEn = 'required';
  if (names.en.length > NAME_MAX) errors.nameEn = 'too_long';
  if (names.am.length > NAME_MAX) errors.nameAm = 'too_long';
  if (names.om.length > NAME_MAX) errors.nameOm = 'too_long';
  const slug = clean(input.slug).toLowerCase() || slugify(names.en);
  if (!slug) errors.slug = names.en ? 'slug_invalid' : 'required';
  else if (!isSlug(slug)) errors.slug = 'slug_invalid';
  if (Object.keys(errors).length > 0) return { ok: false, fieldErrors: errors };
  return { ok: true, values: { slug, names: { en: names.en, am: names.am || null, om: names.om || null } } };
}

/** How a stock change is typed: packs added, packs taken away, or the counted total. */
export type StockChangeMode = 'add' | 'remove' | 'set';

/**
 * The change in packs for a stock form: add 10, remove 3, or set the counted
 * total (the difference from the current stock). Null when the amount is not a
 * whole number in range, the result would be below 0, or nothing changes.
 */
export function stockChange(
  current: number,
  mode: StockChangeMode,
  amount: number,
): { change: number; after: number } | { problem: 'below_zero' | 'no_change' | 'stock_invalid' } {
  if (!Number.isSafeInteger(amount) || amount < 0 || amount > STOCK_MAX) return { problem: 'stock_invalid' };
  const after = mode === 'add' ? current + amount : mode === 'remove' ? current - amount : amount;
  if (after < 0) return { problem: 'below_zero' };
  if (after > STOCK_MAX) return { problem: 'stock_invalid' };
  if (after === current) return { problem: 'no_change' };
  return { change: after - current, after };
}
