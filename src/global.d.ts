import type { routing } from '@/i18n/routing';
import type messages from '../messages/en.json';

// Type-safe locales and message keys: using a key that does not exist in
// messages/en.json is a type error. am.json and om.json must have the same keys
// (checked by src/i18n/messages.test.ts).
declare module 'next-intl' {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof messages;
  }
}
