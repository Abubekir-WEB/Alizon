import { describe, expect, it } from 'vitest';
import { routing } from '@/i18n/routing';
import { chosenLocale, gateNeeded, localeCookieHeader, localeInPath, LOCALES, validLocale } from './locale-choice';

describe('language choice', () => {
  it('is the list next-intl routes', () => {
    expect(routing.locales).toEqual(LOCALES);
  });

  it('accepts only the shop languages', () => {
    expect(validLocale('om')).toBe('om');
    for (const value of ['fr', '', 'OM', undefined, null, 3, 'en; Path=/']) expect(validLocale(value)).toBeNull();
  });

  it('prefers the cookie, then the stored copy', () => {
    expect(chosenLocale({ cookie: 'am', stored: 'om' })).toBe('am');
    expect(chosenLocale({ cookie: undefined, stored: 'om' })).toBe('om');
    expect(chosenLocale({ cookie: 'xx', stored: 'en' })).toBe('en');
    expect(chosenLocale({ cookie: 'xx', stored: 'yy' })).toBeNull();
  });

  it('shows the gate only at the bare address to someone who has not chosen', () => {
    expect(gateNeeded('/', undefined)).toBe(true);
    expect(gateNeeded('/', 'nope')).toBe(true);
    expect(gateNeeded('/', 'om')).toBe(false);
    // Deep links with a language never see it, chosen or not.
    for (const path of ['/am', '/om/products/teff', '/en/t/abc.def', '/am/orders/AB12CD34']) {
      expect(gateNeeded(path, undefined)).toBe(false);
    }
  });

  it('reads the language a path starts with', () => {
    expect(localeInPath('/om/cart')).toBe('om');
    expect(localeInPath('/am')).toBe('am');
    expect(localeInPath('/')).toBeNull();
    expect(localeInPath('/admin')).toBeNull();
  });

  it('keeps the cookie for a year, on the whole site', () => {
    expect(localeCookieHeader('am')).toBe('alizon_locale=am; Path=/; Max-Age=31536000; SameSite=Lax');
  });
});
