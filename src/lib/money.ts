// Money is always an integer number of santim (1 ETB = 100 santim). This file
// holds the one shared display formatter (CLAUDE.md "Money and time",
// DESIGN.md §7) and the integer arithmetic for totals. Never parse the
// formatter's output back into money. No imports: the browser and the
// database schema use this file too.

function assertSantim(value: number, what: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`${what} must be an integer number of santim, got ${value}`);
  }
}

/** Price of `quantity` packs: unit price x quantity, checked to stay an exact integer. */
export function lineTotalSantim(unitPriceSantim: number, quantity: number): number {
  assertSantim(unitPriceSantim, 'Unit price');
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`Quantity must be a whole number of packs, got ${quantity}`);
  }
  const total = unitPriceSantim * quantity;
  assertSantim(total, 'Line total');
  return total;
}

/** Sum of amounts in santim, checked to stay an exact integer. */
export function sumSantim(amounts: readonly number[]): number {
  let total = 0;
  for (const amount of amounts) {
    assertSantim(amount, 'Amount');
    total += amount;
    assertSantim(total, 'Total');
  }
  return total;
}

/**
 * Formats santim for display: 125000 -> "ETB 1,250.00", the same in every
 * language. Western digits, comma thousands separator, always two decimals.
 * Integer math only, so no floating-point rounding can creep in.
 *
 * The space is a normal space (safe in SMS and plain text). In HTML, keep the
 * price on one line with `whitespace-nowrap`.
 */
export function formatEtb(santim: number): string {
  if (!Number.isSafeInteger(santim)) {
    throw new TypeError(`formatEtb expects an integer number of santim, got ${santim}`);
  }
  const sign = santim < 0 ? '-' : '';
  const abs = Math.abs(santim);
  const cents = abs % 100;
  const birr = (abs - cents) / 100; // exact: abs - cents is a multiple of 100
  const grouped = String(birr).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}ETB ${grouped}.${String(cents).padStart(2, '0')}`;
}

/**
 * formatEtb for a price inside a sentence on a page ("Minimum order ETB
 * 200.00"): a no-break space keeps "ETB" and the amount on one line where the
 * sentence wraps. Not for SMS or plain text.
 */
export function formatEtbInText(santim: number): string {
  return formatEtb(santim).replace(' ', ' ');
}
