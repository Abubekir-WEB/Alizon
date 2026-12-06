// Text normalization for product search. The same function runs on the stored
// search text (all translations + aliases) and on what the shopper types, so
// spelling variants still match. No imports: the seed script uses this file.

const ETHIOPIC_FOLDS = new Map<string, string>();

function foldSeries(from: number, to: number, count: number) {
  for (let i = 0; i < count; i++) {
    ETHIOPIC_FOLDS.set(String.fromCodePoint(from + i), String.fromCodePoint(to + i));
  }
}

// Amharic letters that sound the same are spelled either way in everyday
// writing (ሀ/ሐ/ኀ, ሰ/ሠ, አ/ዐ, ጸ/ፀ). Each series has its vowel forms in order.
foldSeries(0x1210, 0x1200, 8); // ሐ ሑ ሒ … -> ሀ ሁ ሂ …
foldSeries(0x1280, 0x1200, 8); // ኀ ኁ ኂ … -> ሀ ሁ ሂ …
foldSeries(0x1220, 0x1230, 8); // ሠ ሡ ሢ … -> ሰ ሱ ሲ …
foldSeries(0x12d0, 0x12a0, 7); // ዐ ዑ ዒ … -> አ ኡ ኢ …
foldSeries(0x1340, 0x1338, 8); // ፀ ፁ ፂ … -> ጸ ጹ ጺ …
// The first and fourth forms of ሀ and አ are pronounced the same (ሃ = ሀ, ኣ = አ).
ETHIOPIC_FOLDS.set('ሃ', 'ሀ');
ETHIOPIC_FOLDS.set('ኣ', 'አ');

function foldEthiopic(char: string): string {
  const once = ETHIOPIC_FOLDS.get(char) ?? char;
  return ETHIOPIC_FOLDS.get(once) ?? once; // e.g. ሓ -> ሃ -> ሀ
}

/**
 * Lowercases, removes accents and apostrophes, folds Amharic homophones,
 * collapses doubled Latin letters and turns punctuation into single spaces.
 *
 * - Afaan Oromoo: "Mi'eessituu", "Mi’eessituu" and "mieesitu" all match
 *   (apostrophe variants, long vowels and double consonants are often typed
 *   differently or left out on phones).
 * - Amharic: "ሐበሻ" matches "ሀበሻ", "ፀሐይ" matches "ጸሀይ".
 *
 * The result contains only letters, digits and single spaces, so it is safe
 * to use inside a SQL LIKE pattern without escaping.
 */
export function normalizeForSearch(text: string): string {
  const lower = text.normalize('NFKC').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const noApostrophes = lower.replace(/['‘’ʼʻ`´]/g, '');
  const folded = Array.from(noApostrophes, foldEthiopic).join('');
  return folded
    .replace(/([a-z])\1+/g, '$1')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

// A one-letter word matches almost every product, e.g. "zzzz", which collapses to "z".
const MIN_WORD_LENGTH = 2;

/** Splits a query into at most `max` distinct normalized words, skipping one-letter words. */
export function searchTokens(query: string, max = 6): string[] {
  const words = normalizeForSearch(query)
    .split(' ')
    .filter((word) => Array.from(word).length >= MIN_WORD_LENGTH);
  return [...new Set(words)].slice(0, max);
}

/** Builds a product's stored search text from its names and aliases. */
export function buildSearchText(parts: readonly (string | null | undefined)[]): string {
  return normalizeForSearch(parts.filter(Boolean).join(' '));
}
