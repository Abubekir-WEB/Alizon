import type { Locale } from 'next-intl';

/** An address inside the site, without the language prefix: '/categories/teff' or { pathname: '/search', query: { q } }. */
export type LocalizedHref = string | { pathname: string; query?: Record<string, string | string[]> };

/**
 * The address in one language: '/categories/teff' becomes '/am/categories/teff',
 * '/' becomes '/am', and the query is encoded. Addresses that don't start with
 * '/' (other sites, links within the page) are returned unchanged.
 *
 * Gives the same result as next-intl's getPathname for this shop's routing
 * (language prefix always, no translated pathnames; pathname.test.ts compares
 * the two). Importing anything from next-intl/navigation, even getPathname alone,
 * ships next-intl's client Link with its message code to every phone: about
 * 10 KB gzipped (DESIGN.md §8).
 */
export function getPathname({ href, locale }: { href: LocalizedHref; locale: Locale }): string {
  const path = typeof href === 'string' ? href : href.pathname + queryString(href.query);
  if (!path.startsWith('/')) return path;
  // The home page has no trailing slash: '/' -> '/am', '/?q=x' -> '/am?q=x'.
  return `/${locale}${/^\/(\?|$)/.test(path) ? path.slice(1) : path}`;
}

function queryString(query: Record<string, string | string[]> = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of typeof value === 'string' ? [value] : value) params.append(key, item);
  }
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}
