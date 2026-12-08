// Pack sizes. Stored as an integer in a base unit (grams, millilitres,
// pieces or packs) so 1 kg is 1000 g and 1 L is 1000 ml. No imports: the database
// schema and the seed script (run directly by Node) use this file too.

export const SIZE_UNITS = ['g', 'ml', 'piece', 'pack'] as const;
export type SizeUnit = (typeof SIZE_UNITS)[number];

/** Message key under `Size` in messages/*.json, plus the number to show. */
export type SizeLabel = { key: 'g' | 'kg' | 'ml' | 'l' | 'piece' | 'pack'; amount: number };

/**
 * Picks the unit to display: 500 g stays "500 g", 1000 g or more becomes kg
 * ("1.5 kg"), and the same for ml and L. Pieces and packs are never converted.
 */
export function sizeLabel(value: number, unit: SizeUnit): SizeLabel {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`Pack size must be a positive integer, got ${value}`);
  }
  if (unit === 'piece' || unit === 'pack') return { key: unit, amount: value };
  if (value < 1000) return { key: unit, amount: value };
  return { key: unit === 'g' ? 'kg' : 'l', amount: value / 1000 };
}
