// eslint-disable-next-line no-restricted-imports -- only to compare our getPathname with next-intl's
import { createNavigation } from 'next-intl/navigation';
import { describe, expect, it } from 'vitest';
import { getPathname, type LocalizedHref } from './pathname';
import { routing } from './routing';

describe('getPathname', () => {
  it('adds the language to addresses inside the site', () => {
    expect(getPathname({ href: '/categories/vegetables', locale: 'om' })).toBe('/om/categories/vegetables');
  });

  it('links the home page as /{locale}, without a trailing slash', () => {
    expect(getPathname({ href: '/', locale: 'am' })).toBe('/am');
    expect(getPathname({ href: { pathname: '/', query: { q: 'x' } }, locale: 'am' })).toBe('/am?q=x');
  });

  it('encodes the query', () => {
    expect(getPathname({ href: { pathname: '/search', query: { q: 'ጤፍ ቡና' } }, locale: 'en' })).toBe(
      `/en/search?q=${encodeURIComponent('ጤፍ')}+${encodeURIComponent('ቡና')}`,
    );
  });

  it('leaves other sites and links within the page as they are', () => {
    expect(getPathname({ href: 'https://chapa.co/pay', locale: 'en' })).toBe('https://chapa.co/pay');
    expect(getPathname({ href: '#main', locale: 'en' })).toBe('#main');
  });

  // The proxy (src/proxy.ts) uses next-intl's routing, so our addresses must match its own.
  it('gives the same addresses as next-intl for this routing', () => {
    const nextIntl = createNavigation(routing);
    const hrefs: LocalizedHref[] = [
      '/',
      '/categories/vegetables',
      '/products/white-teff-1kg',
      { pathname: '/search' },
      { pathname: '/search', query: {} },
      { pathname: '/search', query: { q: 'ጤፍ' } },
      { pathname: '/search', query: { q: 'red onion & garlic?' } },
      { pathname: '/search', query: { tag: ['a', 'b'], page: '2' } },
      { pathname: '/', query: { q: 'x' } },
      'https://chapa.co/pay',
      '#main',
    ];
    for (const locale of routing.locales) {
      for (const href of hrefs) {
        expect(getPathname({ href, locale }), `${locale} ${JSON.stringify(href)}`).toBe(
          nextIntl.getPathname({ href, locale }),
        );
      }
    }
  });
});
