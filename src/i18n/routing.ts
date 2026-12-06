import { defineRouting } from 'next-intl/routing';

/**
 * Supported languages. English is the default (client decision, DESIGN.md §6).
 * URLs are always prefixed: /am/..., /om/..., /en/...
 *
 * `localeDetection: false`: the bare home address (/) always opens in the
 * default language. The phone's language setting and earlier choices are not
 * used there; links inside the site keep the chosen language. The planned
 * language gate (DESIGN.md §10) will replace this first-visit behavior.
 */
export const routing = defineRouting({
  locales: ['am', 'om', 'en'],
  defaultLocale: 'en',
  localeDetection: false,
});
