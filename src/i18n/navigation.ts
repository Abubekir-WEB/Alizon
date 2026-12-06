import type { Locale } from 'next-intl';
import { redirect as nextRedirect } from 'next/navigation';
import { getPathname, type LocalizedHref } from './pathname';

// Locale-aware replacements for next/link and next/navigation, for Server
// Components. Use these instead of the Next.js originals so links keep the
// current language.
// They are our own, not next-intl/navigation: importing anything from it ships
// next-intl's client Link and message code (about 10 KB gzipped) to every phone.
// next-intl's client hooks (usePathname, useRouter) are left out for the same
// reason: they need NextIntlClientProvider in the layout.
export { Link } from './link';
export { getPathname, type LocalizedHref } from './pathname';

/** next/navigation's redirect() to an address in the given language. */
export function redirect(args: { href: LocalizedHref; locale: Locale }, type?: Parameters<typeof nextRedirect>[1]): never {
  return nextRedirect(getPathname(args), type);
}
