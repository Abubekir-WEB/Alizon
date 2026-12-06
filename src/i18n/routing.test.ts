import { describe, expect, it } from 'vitest';
import { routing } from './routing';

describe('routing', () => {
  it('supports Amharic, Afaan Oromo and English, with Amharic as default', () => {
    expect(routing.locales).toEqual(['am', 'om', 'en']);
    expect(routing.defaultLocale).toBe('am');
  });
});
