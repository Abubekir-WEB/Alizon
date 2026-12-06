import { describe, expect, it } from 'vitest';
import { routing } from './routing';

describe('routing', () => {
  it('supports Amharic, Afaan Oromoo and English, with English as default', () => {
    expect(routing.locales).toEqual(['am', 'om', 'en']);
    expect(routing.defaultLocale).toBe('en');
  });

  it('does not pick the language from the phone setting on the bare home address', () => {
    expect(routing.localeDetection).toBe(false);
  });
});
