/**
 * The visitor's language choice (language gate, DESIGN.md §10): the one place
 * the proxy, the gate, the header menu and (Milestone 8) the voice assistant
 * read and save it. No imports, so client code that saves a choice stays tiny.
 *
 * The cookie is what the server reads (the bare address / goes straight to the
 * chosen language). localStorage keeps a copy, so a cleared cookie can be put
 * back. next-intl's own cookie is off: it is written on every visit, deep links
 * too, so it can't tell whether someone chose.
 */

export const LOCALES = ['am', 'om', 'en'] as const;
export type ChoosableLocale = (typeof LOCALES)[number];

export const LOCALE_COOKIE = 'alizon_locale';
export const LOCALE_STORAGE_KEY = 'alizon.locale';
export const LOCALE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function validLocale(value: unknown): ChoosableLocale | null {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value) ? (value as ChoosableLocale) : null;
}

/** The language a path starts with ('/om/cart' -> 'om'), or null. */
export function localeInPath(pathname: string): ChoosableLocale | null {
  return validLocale(pathname.split('/')[1]);
}

/** The visitor's choice: the cookie first, then the stored copy. */
export function chosenLocale({ cookie, stored }: { cookie?: unknown; stored?: unknown }): ChoosableLocale | null {
  return validLocale(cookie) ?? validLocale(stored);
}

/** Only the bare address shows the gate, and only to someone who hasn't chosen. */
export function gateNeeded(pathname: string, cookie: unknown): boolean {
  return pathname === '/' && validLocale(cookie) === null;
}

export function localeCookieHeader(locale: ChoosableLocale): string {
  return `${LOCALE_COOKIE}=${locale}; Path=/; Max-Age=${LOCALE_COOKIE_MAX_AGE_SECONDS}; SameSite=Lax`;
}

/** Remembers a choice made in the browser (gate tap, header menu). */
export function saveLocaleChoice(locale: ChoosableLocale): void {
  document.cookie = localeCookieHeader(locale);
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Storage can be off (private mode, some in-app browsers): the cookie is enough.
  }
}
