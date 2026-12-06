import { describe, expect, it } from 'vitest';
import am from '../../messages/am.json';
import en from '../../messages/en.json';
import om from '../../messages/om.json';

type Messages = { [key: string]: string | Messages };

function flatten(messages: Messages, prefix = ''): Record<string, string> {
  return Object.entries(messages).reduce<Record<string, string>>((acc, [key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === 'string' ? { ...acc, [path]: value } : { ...acc, ...flatten(value, path) };
  }, {});
}

const locales = { am: flatten(am), om: flatten(om), en: flatten(en) };
const englishKeys = Object.keys(locales.en).sort();

describe('message files', () => {
  it.each(['am', 'om'] as const)('%s has exactly the same keys as en', (locale) => {
    expect(Object.keys(locales[locale]).sort()).toEqual(englishKeys);
  });

  it.each(Object.keys(locales) as (keyof typeof locales)[])('%s has no empty messages', (locale) => {
    const empty = Object.entries(locales[locale]).filter(([, value]) => value.trim() === '');
    expect(empty).toEqual([]);
  });
});
