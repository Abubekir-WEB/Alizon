import { defineRouting } from 'next-intl/routing';
import { LOCALES } from '../lib/locale-choice';

/**
 * Supported languages. English is the default (client decision, DESIGN.md §6).
 * URLs are always prefixed: /am/..., /om/..., /en/...
 *
 * The bare home address (/) is the language gate (DESIGN.md §10, src/proxy.ts):
 * a visitor who chose goes to their language, anyone else picks one. So
 * next-intl neither guesses from the phone's settings (`localeDetection`) nor
 * keeps its own cookie, which it would write on every visit, deep links too
 * (the choice lives in src/lib/locale-choice.ts).
 */
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: 'en',
  localeDetection: false,
  localeCookie: false,
});
