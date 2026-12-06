import NextLink from 'next/link';
import { type Locale, useLocale } from 'next-intl';
import type { ComponentProps } from 'react';
import { getPathname, type LocalizedHref } from './pathname';

type LinkProps = Omit<ComponentProps<typeof NextLink>, 'href' | 'locale'> & {
  href: LocalizedHref;
  /** Link to the same address in another language (the language menu). */
  locale?: Locale;
};

/**
 * next/link with the language prefix added on the server: href="/categories/teff"
 * becomes /en/categories/teff on an English page.
 *
 * Used instead of next-intl's Link, a client component that brings next-intl's
 * message formatting code (about 10 KB gzipped) to every phone (DESIGN.md §8).
 * This Link runs on the server only (it reads the language with next-intl's
 * server useLocale), so use it in Server Components.
 *
 * Links to another language are not prefetched: they load a different root
 * layout (<html lang>), which is a full page load anyway.
 */
export function Link({ href, locale, prefetch, ...rest }: LinkProps) {
  const currentLocale = useLocale();
  const targetLocale = locale ?? currentLocale;
  return (
    <NextLink
      href={getPathname({ href, locale: targetLocale })}
      prefetch={targetLocale === currentLocale ? prefetch : false}
      {...rest}
    />
  );
}
