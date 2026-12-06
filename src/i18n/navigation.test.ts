import { describe, expect, it } from 'vitest';
import { redirect } from './navigation';

describe('redirect', () => {
  it('redirects to the address in the given language', () => {
    let digest = '';
    try {
      redirect({ href: { pathname: '/search', query: { q: 'ጤፍ' } }, locale: 'am' });
    } catch (error) {
      // Next.js signals a redirect by throwing; the digest carries the target address.
      digest = (error as { digest?: string }).digest ?? '';
    }
    expect(digest).toContain(`;/am/search?q=${encodeURIComponent('ጤፍ')};`);
  });
});
