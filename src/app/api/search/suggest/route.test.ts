import { createTranslator } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';

// /api/search/suggest with a stand-in catalog: other sites and bad input are
// refused, the limit holds, and what was typed never reaches the logs.

const fake = vi.hoisted(() => ({ allowed: true, queries: [] as string[], fail: false }));
vi.mock('next-intl/server', () => ({
  getTranslations: async ({ namespace }: { namespace: never }) => createTranslator({ locale: 'en', messages: en, namespace }),
}));
vi.mock('@/actions/request', () => ({ clientAddress: async () => '10.0.0.1' }));
vi.mock('@/server/rate-limit', () => ({
  RATE_LIMITS: { suggestPerAddress: {} },
  consumeRateLimits: async () => (fake.allowed ? { allowed: true } : { allowed: false, retryAfterSeconds: 60 }),
}));
vi.mock('@/server/catalog-cache', () => ({
  getCachedSuggestions: async (query: string) => {
    fake.queries.push(query);
    if (fake.fail) throw Object.assign(new Error(`Failed query: select … params: ${query}`), { name: 'NeonDbError' });
    return {
      products: [
        { id: 1, slug: 'white-teff-1kg', name: 'White teff', sizeValue: 1000, sizeUnit: 'g', priceSantim: 19500, oldPriceSantim: null, inStock: true, imageKey: 'abc' },
        { id: 2, slug: 'jimma-coffee-green-1kg', name: 'Jimma coffee', sizeValue: 1000, sizeUnit: 'g', priceSantim: 50000, oldPriceSantim: null, inStock: false, imageKey: null },
      ],
      categories: [{ slug: 'grains-flour', name: 'Grains & flour' }],
      closeMatches: false,
    };
  },
}));

const lines: string[] = [];
beforeEach(() => {
  Object.assign(fake, { allowed: true, queries: [], fail: false });
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void lines.push(args.map(String).join(' ')));
  }
});
afterEach(() => {
  vi.restoreAllMocks();
  lines.length = 0;
});

const get = (query: string, site = 'same-origin') =>
  import('./route').then(({ GET }) => GET(new Request(`http://shop.test/api/search/suggest?${query}`, { headers: { 'sec-fetch-site': site } })));

describe('/api/search/suggest', () => {
  it('answers products and categories with ready-made, translated text', async () => {
    const response = await get('locale=en&q=%20Teff%20');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=60');
    expect(fake.queries).toEqual(['tef']); // normalized: "Teff", "teff " and "TEFF" share one cache entry
    expect(await response.json()).toEqual({
      products: [
        { name: 'White teff', size: '1 kg', price: 'ETB 195.00', href: '/en/products/white-teff-1kg', image: '/media/abc-320.webp' },
        { name: 'Jimma coffee', size: '1 kg', price: 'Out of stock', href: '/en/products/jimma-coffee-green-1kg', image: null },
      ],
      categories: [{ name: 'Grains & flour', href: '/en/categories/grains-flour' }],
      labels: { list: 'Suggestions', products: 'Products', categories: 'Categories' },
      status: '3 suggestions',
    });
  });

  it('refuses other sites and unknown languages; ignores empty and one-letter input', async () => {
    expect((await get('locale=en&q=teff', 'cross-site')).status).toBe(403);
    expect((await get('locale=fr&q=teff')).status).toBe(400);
    for (const query of ['locale=en', 'locale=en&q=', 'locale=en&q=x', 'locale=en&q=%25%25', `locale=en&q=${'%27'.repeat(50)}`]) {
      const response = await get(query);
      expect(response.status, query).toBe(200);
      expect(await response.json(), query).toMatchObject({ products: [], categories: [] });
    }
    expect(fake.queries).toEqual([]);
  });

  it('stops at the limit', async () => {
    fake.allowed = false;
    expect((await get('locale=en&q=teff')).status).toBe(429);
    expect(fake.queries).toEqual([]);
  });

  it('never logs what was typed, even when the database fails', async () => {
    fake.fail = true;
    expect((await get('locale=en&q=secretword')).status).toBe(503);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toContain('secretword');
  });
});
