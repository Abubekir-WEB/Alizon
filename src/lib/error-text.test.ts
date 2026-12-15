import { describe, expect, it } from 'vitest';
import am from '../../messages/am.json';
import en from '../../messages/en.json';
import om from '../../messages/om.json';
import { GLOBAL_ERROR_TEXT } from './error-text';

describe('global error page text', () => {
  it('is the same as the Errors messages in every language', () => {
    for (const [locale, messages] of Object.entries({ am, om, en })) {
      const { title, text, retry } = messages.Errors;
      expect(GLOBAL_ERROR_TEXT[locale as keyof typeof GLOBAL_ERROR_TEXT]).toEqual({ title, text, retry });
    }
  });
});
