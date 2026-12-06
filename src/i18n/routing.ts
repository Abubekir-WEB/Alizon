import { defineRouting } from 'next-intl/routing';

/**
 * Supported languages. Amharic is the default (DESIGN.md §1).
 * URLs are always prefixed: /am/..., /om/..., /en/...
 */
export const routing = defineRouting({
  locales: ['am', 'om', 'en'],
  defaultLocale: 'am',
});
