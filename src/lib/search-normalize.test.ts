import { describe, expect, it } from 'vitest';
import { buildSearchText, normalizeForSearch, searchTokens } from './search-normalize';

const same = (a: string, b: string) => expect(normalizeForSearch(a)).toBe(normalizeForSearch(b));

describe('normalizeForSearch', () => {
  it('lowercases, trims and turns punctuation into single spaces', () => {
    expect(normalizeForSearch('  Red   ONIONS ')).toBe('red onions');
    expect(normalizeForSearch('Oil, sugar & salt')).toBe('oil sugar salt');
    expect(normalizeForSearch('ዘይት፣ ስኳርና ጨው።')).toBe('ዘይት ስኳርና ጨው');
    expect(normalizeForSearch('ቅመማ፡ቅመም')).toBe('ቅመማ ቅመም');
  });

  it('removes accents', () => {
    expect(normalizeForSearch('Café')).toBe('cafe');
  });

  it('ignores Afaan Oromoo apostrophe variants and missing apostrophes', () => {
    same("Mi'eessituu", 'Mi’eessituu');
    same("Mi'eessituu", 'Miʼeessituu');
    same("Mi'eessituu", 'Mieessituu');
  });

  it('matches long vowels and double consonants typed single', () => {
    same('Qullubbii', 'qulubi');
    same('Xaafii adii', 'xafi adi');
    expect(normalizeForSearch('coffee')).toBe('cofe');
  });

  it('folds Amharic letters that sound the same', () => {
    same('ሐበሻ', 'ሀበሻ'); // ሐ = ሀ
    same('ኃይል', 'ሀይል'); // ኃ = ሃ = ሀ
    same('ሠላም', 'ሰላም'); // ሠ = ሰ
    same('ዐይን', 'አይን'); // ዐ = አ
    same('ዓመት', 'አመት'); // ዓ = ኣ = አ
    same('ፀሐይ', 'ጸሀይ'); // ፀ = ጸ
  });

  it('keeps different Amharic letters apart', () => {
    expect(normalizeForSearch('ጤፍ')).not.toBe(normalizeForSearch('ቴፍ'));
  });

  it('leaves only letters, digits and spaces (safe in a LIKE pattern)', () => {
    expect(normalizeForSearch("100% teff_flour \\ 'x'")).toMatch(/^[\p{L}\p{N} ]*$/u);
    expect(normalizeForSearch('%_\\')).toBe('');
  });
});

describe('searchTokens', () => {
  it('returns distinct normalized words, at most six', () => {
    expect(searchTokens(' Teff  TEFF  white ')).toEqual(['tef', 'white']);
    expect(searchTokens('teff rice oil salt milk eggs bread tea')).toHaveLength(6);
    expect(searchTokens('  ,  ')).toEqual([]);
  });

  it('skips one-letter words, which would match almost every product', () => {
    expect(searchTokens('zzzz')).toEqual([]); // collapses to "z"
    expect(searchTokens('x teff')).toEqual(['tef']);
    expect(searchTokens('ጨው')).toEqual(['ጨው']); // two Ethiopic letters are a word
  });
});

describe('buildSearchText', () => {
  it('joins names and aliases in all languages, skipping empty parts', () => {
    expect(buildSearchText(['Red onions', 'ቀይ ሽንኩርት', 'Qullubbii diimaa', null, 'shinkurt, onion'])).toBe(
      'red onions ቀይ ሽንኩርት qulubi dima shinkurt onion',
    );
  });
});
