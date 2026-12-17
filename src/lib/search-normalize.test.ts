import { describe, expect, it } from 'vitest';
import { buildSearchText, latinSpelling, normalizeForSearch, searchTokens } from './search-normalize';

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
      'red onions ቀይ ሽንኩርት qulubi dima shinkurt onion qey key shnkurt shinikurit',
    );
  });

  it('adds Amharic names in Latin letters once, so a Latin search finds them', () => {
    expect(buildSearchText(['Teff', 'ጤፍ'])).toBe('tef ጤፍ'); // "tef" is already there
    expect(buildSearchText(['Potatoes', 'ድንች'])).toBe('potatoes ድንች dnch dinich');
    expect(buildSearchText(['Rice', 'ሩዝ', 'Ruuzii'])).toBe('rice ሩዝ ruzi ruz');
    expect(buildSearchText(['Salt', null, ''])).toBe('salt');
  });
});

describe('latinSpelling', () => {
  it('spells Amharic the way it is typed on a phone', () => {
    const spelled = (word: string) => [latinSpelling(word), latinSpelling(word, 'i')];
    expect(spelled('ጤፍ')).toEqual(['tef', 'tef']);
    expect(spelled('ቡና')).toEqual(['buna', 'buna']);
    expect(spelled('በርበሬ')).toEqual(['berbere', 'beribere']);
    expect(spelled('ሽሮ')).toEqual(['shro', 'shiro']);
    expect(spelled('ምስር')).toEqual(['msr', 'misir']);
    expect(spelled('እንጀራ')).toEqual(['injera', 'inijera']); // አ only carries the vowel
    expect(spelled('አበባ')).toEqual(['abeba', 'abeba']);
    expect(spelled('ስኳር')).toEqual(['skwar', 'sikwar']); // a w row
    expect(spelled('ጨው')).toEqual(['chew', 'chew']);
  });

  it('keeps other letters, digits and spaces as they are', () => {
    expect(latinSpelling('ቡና 500g')).toBe('buna 500g');
    expect(latinSpelling('Mi’eessituu')).toBe('Mi’eessituu');
    expect(latinSpelling('፩፪')).toBe('፩፪'); // Ethiopic digits are not letters
  });
});
