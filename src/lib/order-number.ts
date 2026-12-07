// Order numbers: 8 characters from Crockford's base 32 (digits and capital
// letters without I, L, O and U, which are easily misread), shown in two
// groups of four: 7KQ4-M2XP. Random, 40 bits (about 1.1 trillion
// possibilities), so numbers can't be guessed or counted. No imports: the
// database schema uses this file too.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A stored order number: 8 characters, no dash (also a database CHECK). */
export const ORDER_NUMBER_PATTERN = '^[0-9A-HJKMNP-TV-Z]{8}$';
const ORDER_NUMBER_REGEX = new RegExp(ORDER_NUMBER_PATTERN);

/** Five random bytes from the platform's secure generator (Web Crypto). */
function secureRandomBytes(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(5));
}

/** A new random order number, e.g. "7KQ4M2XP" (stored without the dash). */
export function generateOrderNumber(randomBytes: () => Uint8Array = secureRandomBytes): string {
  const bytes = randomBytes();
  if (bytes.length !== 5) throw new RangeError('An order number needs exactly 5 random bytes (40 bits).');
  let value = 0;
  for (const byte of bytes) value = value * 256 + byte; // < 2^40: exact in a double
  let number = '';
  for (let i = 0; i < 8; i++) {
    number = ALPHABET[value % 32] + number;
    value = Math.floor(value / 32);
  }
  return number;
}

/** "7KQ4M2XP" -> "7KQ4-M2XP", easier to read aloud and copy. */
export function formatOrderNumber(number: string): string {
  return `${number.slice(0, 4)}-${number.slice(4)}`;
}

/**
 * What a customer typed -> the stored form, or null if it can't be an order
 * number. Accepts lowercase, spaces, dashes and a leading "#", and reads the
 * look-alikes O as 0 and I or L as 1 (Crockford's rule).
 */
export function normalizeOrderNumber(input: string): string | null {
  const number = input
    .toUpperCase()
    .replace(/[\s\-_.#]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return ORDER_NUMBER_REGEX.test(number) ? number : null;
}
