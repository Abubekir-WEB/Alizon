import { describe, expect, it, vi } from 'vitest';
import { Link } from './link';

// The page's language, as next-intl reports it on the server.
vi.mock('next-intl', () => ({ useLocale: () => 'en' }));

describe('Link', () => {
  it('adds the language of the page to the address', () => {
    expect(Link({ href: '/categories/vegetables' }).props.href).toBe('/en/categories/vegetables');
  });

  it('links the home page as /{locale}', () => {
    expect(Link({ href: '/' }).props.href).toBe('/en');
  });

  it('keeps the search query', () => {
    const link = Link({ href: { pathname: '/search', query: { q: 'ጤፍ' } } });
    expect(link.props.href).toBe(`/en/search?q=${encodeURIComponent('ጤፍ')}`);
  });

  it('links the same page in another language without prefetching it', () => {
    const link = Link({ href: '/products/white-teff-1kg', locale: 'am' });
    expect(link.props.href).toBe('/am/products/white-teff-1kg');
    expect(link.props.prefetch).toBe(false);
  });

  it('keeps the default prefetching and passes other props through in the same language', () => {
    const link = Link({ href: '/', locale: 'en', className: 'wordmark', translate: 'no', children: 'Alizon' });
    expect(link.props).toMatchObject({ href: '/en', className: 'wordmark', translate: 'no', children: 'Alizon' });
    expect(link.props.prefetch).toBeUndefined();
  });
});
