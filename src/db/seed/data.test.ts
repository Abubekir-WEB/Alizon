import { describe, expect, it } from 'vitest';
import { BANNER_OCCASIONS, MOON_SIGHTED } from '@/lib/banners';
import { collectionQuery } from '@/lib/product-filters';
import { SIZE_UNITS } from '@/lib/units';
import { BUTTON_MAX, SUBTITLE_MAX, TITLE_MAX } from '@/server/admin/banners';
import { SEED_BANNERS, SEED_CATEGORIES, SEED_PRODUCTS } from './data';

// Same rule as the CHECK constraints in src/db/schema/catalog.ts.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const isPositiveInteger = (n: number) => Number.isSafeInteger(n) && n > 0;

describe('sample catalog', () => {
  it('has unique, well-formed slugs', () => {
    for (const slugs of [SEED_CATEGORIES.map((c) => c.slug), SEED_PRODUCTS.map((p) => p.slug)]) {
      expect(new Set(slugs).size).toBe(slugs.length);
      for (const slug of slugs) expect(slug).toMatch(SLUG);
    }
  });

  it('puts every product in a known category, and every category has products', () => {
    const categorySlugs = new Set(SEED_CATEGORIES.map((c) => c.slug));
    for (const product of SEED_PRODUCTS) expect(categorySlugs).toContain(product.category);
    for (const slug of categorySlugs) expect(SEED_PRODUCTS.some((p) => p.category === slug)).toBe(true);
  });

  it('uses integer santim prices, with old prices above current prices', () => {
    for (const product of SEED_PRODUCTS) {
      expect(isPositiveInteger(product.priceSantim), product.slug).toBe(true);
      if (product.oldPriceSantim !== undefined) {
        expect(isPositiveInteger(product.oldPriceSantim), product.slug).toBe(true);
        expect(product.oldPriceSantim, product.slug).toBeGreaterThan(product.priceSantim);
      }
    }
  });

  it('has valid pack sizes and stock counts', () => {
    for (const product of SEED_PRODUCTS) {
      expect(isPositiveInteger(product.size), product.slug).toBe(true);
      expect(SIZE_UNITS).toContain(product.unit);
      if (product.stock !== undefined) {
        expect(Number.isSafeInteger(product.stock) && product.stock >= 0, product.slug).toBe(true);
      }
    }
  });

  it('names every category and product in all three languages', () => {
    for (const item of [...SEED_CATEGORIES, ...SEED_PRODUCTS]) {
      for (const name of Object.values(item.names)) expect(name.trim(), item.slug).not.toBe('');
    }
  });
});

describe('sample banners', () => {
  it('follow the banner rules: fixed holidays only, text in limits, a button exactly when there is a link', () => {
    for (const banner of SEED_BANNERS) {
      expect(BANNER_OCCASIONS).toContain(banner.occasion);
      expect(MOON_SIGHTED.has(banner.occasion), banner.occasion).toBe(false);
      if (banner.linkQuery !== undefined) expect(collectionQuery(`/products?${banner.linkQuery}`)).toBe(banner.linkQuery);
      for (const text of Object.values(banner.text)) {
        expect(text.title.length, text.title).toBeLessThanOrEqual(TITLE_MAX);
        expect((text.subtitle ?? '').length, text.subtitle).toBeLessThanOrEqual(SUBTITLE_MAX);
        expect((text.button ?? '').length, text.button).toBeLessThanOrEqual(BUTTON_MAX);
        expect(Boolean(text.button), banner.occasion).toBe(banner.linkQuery !== undefined);
      }
    }
    expect(new Set(SEED_BANNERS.map((b) => b.placement)).size).toBe(SEED_BANNERS.length);
  });
});
