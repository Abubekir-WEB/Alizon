import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import am from '../messages/am.json';
import en from '../messages/en.json';
import om from '../messages/om.json';
import { SEED_CATEGORIES, SEED_PRODUCTS } from '../src/db/seed/data';
import { routing } from '../src/i18n/routing';
import { CART_COOKIE } from '../src/lib/cart-cookie';
import { closeTestDatabase, productIds } from './test-database';

const messages = { am, om, en };
const defaultLocaleUrl = new RegExp(`/${routing.defaultLocale}$`);

test('the bare home address opens in the default language', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(defaultLocaleUrl);
});

test.describe('on a phone set to Amharic', () => {
  test.use({ locale: 'am-ET' });

  test('the bare home address still opens in the default language', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(defaultLocaleUrl);
  });
});

for (const locale of routing.locales) {
  test(`${locale}: home page renders correctly at 390x844`, async ({ page }) => {
    await page.goto(`/${locale}`);

    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page).toHaveTitle('Alizon');
    await expect(page.getByText('Alizon', { exact: true })).toBeVisible();
    // Browser translation must not change the shop's name.
    await expect(page.getByRole('link', { name: messages[locale].Header.home })).toHaveAttribute('translate', 'no');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages[locale].HomePage.title);
    await expect(page.locator('[data-tour="search"]')).toBeVisible();

    // Every sample category has a tile, in order, in this language.
    const tiles = page.getByRole('main').getByRole('listitem');
    await expect(tiles).toHaveCount(SEED_CATEGORIES.length);
    await expect(tiles.first()).toContainText(SEED_CATEGORIES[0].names[locale]);

    const sidewaysScroll = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sidewaysScroll, 'page must not scroll sideways').toBeLessThanOrEqual(0);
  });

  test(`${locale}: unknown pages return 404 with the translated not-found page`, async ({ page }) => {
    const response = await page.goto(`/${locale}/does-not-exist`);
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages[locale].NotFound.title);
    await expect(page).toHaveTitle(`${messages[locale].NotFound.title} · Alizon`);
  });
}

test('the address bar takes the header color from globals.css', async ({ page }) => {
  const surface = readFileSync('src/app/globals.css', 'utf8').match(/--color-surface:\s*(#[0-9a-f]{6})\b/i)?.[1];
  await page.goto(`/${routing.defaultLocale}`);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', surface!);
});

test('/favicon.ico exists for browsers that ask for it', async ({ request }) => {
  const response = await request.get('/favicon.ico');
  expect(response.status()).toBe(200);
  expect(response.headers()['content-type']).toMatch(/^image\//);
});

// DESIGN.md §8: JS on first load per route <= 150 KB gzipped, total first view <= 500 KB.
// Measured with one product in the cart, so the cart and checkout pages load their forms.
const category = SEED_CATEGORIES[0];
const product = SEED_PRODUCTS.find((p) => p.category === category.slug)!;
const budgetPaths = ['', `/categories/${category.slug}`, `/products/${product.slug}`, '/search?q=teff', '/cart', '/checkout', '/orders'];
test.afterAll(closeTestDatabase);
for (const path of budgetPaths) {
  test(`/${routing.defaultLocale}${path} stays within the data budget (DESIGN.md §8)`, async ({ page, context, baseURL }) => {
    const ids = await productIds([product.slug]);
    await context.addCookies([{ name: CART_COOKIE, value: `v1.${ids[product.slug]}x1`, url: baseURL! }]);
    const bodySizes: Promise<{ type: string; bytes: number }>[] = [];
    page.on('response', (response) => {
      const request = response.request();
      bodySizes.push(request.sizes().then((sizes) => ({ type: request.resourceType(), bytes: sizes.responseBodySize })));
    });
    await page.goto(`/${routing.defaultLocale}${path}`, { waitUntil: 'networkidle' });

    const responses = await Promise.all(bodySizes);
    const kb = (list: typeof responses) => list.reduce((sum, r) => sum + r.bytes, 0) / 1024;
    const scriptKb = kb(responses.filter((r) => r.type === 'script'));
    expect(scriptKb, `JavaScript on first load: ${scriptKb.toFixed(1)} KB`).toBeLessThanOrEqual(150);
    expect(kb(responses), 'total transfer on first view').toBeLessThanOrEqual(500);
  });
}
