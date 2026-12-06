// Money is always an integer number of santim (1 ETB = 100 santim). This file
// holds the one shared display formatter (CLAUDE.md "Money and time",
// DESIGN.md §7). Never parse its output back into money.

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
