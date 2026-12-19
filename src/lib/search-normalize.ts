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

const ETHIOPIC = /\p{Script=Ethiopic}/u;

// Amharic written in Latin letters, the way people type it on a phone ("ጤፍ" ->
// "tef", "ድንች" -> "dnch" and "dinich"). Each Ethiopic row of 8 code points is one
// consonant in its vowel orders: ä, u, i, a, e, ə (left out), o, wa.
const CONSONANTS: Record<number, string> = {
  0x1200: 'h', 0x1208: 'l', 0x1210: 'h', 0x1218: 'm', 0x1220: 's', 0x1228: 'r', 0x1230: 's', 0x1238: 'sh',
  0x1240: 'q', 0x1250: 'q', 0x1260: 'b', 0x1268: 'v', 0x1270: 't', 0x1278: 'ch', 0x1280: 'h', 0x1290: 'n',
  0x1298: 'ny', 0x12a0: '', 0x12a8: 'k', 0x12b8: 'h', 0x12c8: 'w', 0x12d0: '', 0x12d8: 'z', 0x12e0: 'zh',
  0x12e8: 'y', 0x12f0: 'd', 0x12f8: 'd', 0x1300: 'j', 0x1308: 'g', 0x1318: 'g', 0x1320: 't', 0x1328: 'ch',
  0x1330: 'p', 0x1338: 'ts', 0x1340: 'ts', 0x1348: 'f', 0x1350: 'p',
  // Rows with a w sound (ቈ ኈ ኰ ጐ): kwa, kwe…
  0x1248: 'qw', 0x1288: 'hw', 0x12b0: 'kw', 0x1310: 'gw',
};
const VOWELS = ['e', 'u', 'i', 'a', 'e', '', 'o', 'wa'];
// አ and ዐ only carry a vowel: አበባ "abeba", እንጀራ "injera".
const CARRIER_VOWELS = ['a', 'u', 'i', 'a', 'e', 'i', 'o', 'wa'];

/**
 * Latin spelling of Amharic text; other characters stay as they are. The ə
 * order is left out ("dnch"), or with `sixth: 'i'` written as i except at the
 * end of a word ("dinich", "shiro", "misir"): people type it both ways.
 */
export function latinSpelling(text: string, sixth: '' | 'i' = ''): string {
  const chars = Array.from(text);
  return chars
    .map((char, i) => {
      const code = char.codePointAt(0)!;
      if (code < 0x1200 || code > 0x135a) return char;
      const consonant = CONSONANTS[code & ~7];
      if (consonant === undefined) return '';
      const order = code & 7;
      const atWordEnd = !ETHIOPIC.test(chars[i + 1] ?? '');
      const vowel = order === 5 && consonant && !atWordEnd ? sixth : (consonant ? VOWELS : CARRIER_VOWELS)[order];
      return consonant + vowel;
    })
    .join('');
}

/**
 * Builds a product's (or delivery area's) stored search text from its names
 * and aliases. Amharic words are added in Latin letters too, with ቀ as both q
 * and k ("ቀይ" -> "qey key"), so "tef" finds ጤፍ without anyone typing an alias.
 */
export function buildSearchText(parts: readonly (string | null | undefined)[]): string {
  const text = normalizeForSearch(parts.filter(Boolean).join(' '));
  const words = new Set(text.split(' '));
  const latin = new Set<string>();
  for (const word of words) {
    if (!ETHIOPIC.test(word)) continue;
    for (const sixth of ['', 'i'] as const) {
      const spelled = normalizeForSearch(latinSpelling(word, sixth));
      for (const variant of [spelled, spelled.replaceAll('q', 'k')]) if (variant && !words.has(variant)) latin.add(variant);
    }
  }
  return [text, ...latin].filter(Boolean).join(' ');
}
