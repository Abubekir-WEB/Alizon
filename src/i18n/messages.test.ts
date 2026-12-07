import { describe, expect, it } from 'vitest';
import am from '../../messages/am.json';
import en from '../../messages/en.json';
import om from '../../messages/om.json';

type Messages = { [key: string]: string | Messages };

// Unreviewed am/om strings are listed under `_review` in their own message
// file, at the same key path, with exactly this value (CLAUDE.md "Languages").
const REVIEW_KEY = '_review';
const REVIEW_MARK = 'needs native review';

function flatten(messages: Messages, prefix = ''): Record<string, string> {
  return Object.entries(messages).reduce<Record<string, string>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...acc, [path]: value } : { ...acc, ...flatten(value, path) };
  }, {});
}

function split(file: Messages) {
  const { [REVIEW_KEY]: review, ...messages } = file;
  return {
    messages: flatten(messages),
    review: review && typeof review === 'object' ? flatten(review) : {},
  };
}

const files = { am: split(am), om: split(om), en: split(en) };
const englishKeys = Object.keys(files.en.messages).sort();
const locales = Object.keys(files) as (keyof typeof files)[];

describe('message files', () => {
  it.each(['am', 'om'] as const)('%s has exactly the same keys as en', (locale) => {
    expect(Object.keys(files[locale].messages).sort()).toEqual(englishKeys);
  });

  it.each(locales)('%s has no empty messages', (locale) => {
    const empty = Object.entries(files[locale].messages).filter(([, value]) => value.trim() === '');
    expect(empty).toEqual([]);
  });

  it('en has no review marks (English is the source text)', () => {
    expect(files.en.review).toEqual({});
  });

  // `{name}` and `{count, plural, …}` arguments must be the same in every
  // language, or a translated sentence silently loses its number or name. So
  // must `<tag>` markup (t.rich): the code fills in exactly the English tags.
  it.each(['am', 'om'] as const)('%s uses the same {placeholders} and <tags> as en', (locale) => {
    const argumentNames = (message: string) =>
      [...message.matchAll(/\{\s*(\w+)\s*[,}]|<(\w+)>/g)].map((match) => match[1] ?? `<${match[2]}>`).sort();
    for (const [key, english] of Object.entries(files.en.messages)) {
      expect(argumentNames(files[locale].messages[key]), key).toEqual(argumentNames(english));
    }
  });

  it.each(['am', 'om'] as const)('%s review marks point at real keys and use the exact mark', (locale) => {
    for (const [key, mark] of Object.entries(files[locale].review)) {
      expect(files[locale].messages, `review mark for missing key "${key}"`).toHaveProperty([key]);
      expect(mark).toBe(REVIEW_MARK);
    }
  });
});
