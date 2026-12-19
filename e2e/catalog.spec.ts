import { expect, type Page, test } from '@playwright/test';
import en from '../messages/en.json';
import { SEED_CATEGORIES, SEED_PRODUCTS } from '../src/db/seed/data';
import { routing } from '../src/i18n/routing';
import { LOCALE_COOKIE } from '../src/lib/locale-choice';
import { formatEtb } from '../src/lib/money';
import { escape, expectNoSidewaysScroll, messages, smallTapTargets } from './helpers';

// Runs against the sample catalog in the test database (npm run db:test:setup).
const category = SEED_CATEGORIES[0];
const product = SEED_PRODUCTS.find((p) => p.category === category.slug)!;
// Next.js keeps visited pages in the DOM, hidden (Cache Components + React
// Activity), so a CSS locator can also match a hidden copy: keep the visible one.
const searchBox = (page: Page) => page.locator('[data-tour="search"]').filter({ visible: true });

for (const locale of routing.locales) {
  test.describe(locale, () => {
    test('home -> category -> product', async ({ page }) => {
      await page.goto(`/${locale}`);
      await page.getByRole('link', { name: new RegExp(escape(category.names[locale])) }).click();

      await expect(page).toHaveURL(`/${locale}/categories/${category.slug}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(category.names[locale]);
      await expect(page).toHaveTitle(`${category.names[locale]} · Alizon`);
      await expectNoSidewaysScroll(page);

      await page.getByRole('link', { name: new RegExp(escape(product.names[locale])) }).first().click();

      await expect(page).toHaveURL(`/${locale}/products/${product.slug}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(product.names[locale]);
      await expect(page).toHaveTitle(`${product.names[locale]} · Alizon`);
      await expect(page.getByRole('main').getByText(formatEtb(product.priceSantim), { exact: true })).toBeVisible();
      await expect(searchBox(page)).toBeVisible();
      await expectNoSidewaysScroll(page);
    });

    test('search finds a product by its name in another language', async ({ page }) => {
      await page.goto(`/${locale}`);
      await searchBox(page).fill('ሽንኩርት'); // "onion" in Amharic: red onions and garlic
      await searchBox(page).press('Enter');

      await expect(page).toHaveURL(new RegExp(`/${locale}/search\\?q=`));
      await expect(searchBox(page)).toHaveValue('ሽንኩርት');
      const onions = SEED_PRODUCTS.filter((p) => p.slug === 'red-onions-1kg' || p.slug === 'garlic-250g');
      await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(
        onions.map((p) => p.names[locale]),
      );
      await expectNoSidewaysScroll(page);
    });

    test('search explains when nothing is found', async ({ page }) => {
      await page.goto(`/${locale}/search?q=zzzz`);
      await expect(page.getByText(messages[locale].SearchPage.noResultsHint)).toBeVisible();
    });

    test('a long search query wraps instead of making the page scroll sideways', async ({ page }) => {
      await page.goto(`/${locale}/search?q=${'x'.repeat(100)}`);
      await expect(page.getByText(messages[locale].SearchPage.noResultsHint)).toBeVisible();
      await expectNoSidewaysScroll(page);
    });

    test('unknown products and categories show the translated not-found page', async ({ page }) => {
      for (const path of [`/${locale}/products/no-such-product`, `/${locale}/categories/no-such-category`]) {
        const response = await page.goto(path);
        expect(response?.status(), path).toBe(404);
        await expect(page.getByRole('heading', { level: 1 })).toHaveText(messages[locale].NotFound.title);
        await expect(page).toHaveTitle(`${messages[locale].NotFound.title} · Alizon`);
      }
    });

    test('links, buttons and fields are at least 44x44 px (DESIGN.md §5)', async ({ page }) => {
      for (const path of [`/${locale}`, `/${locale}/categories/${category.slug}`, `/${locale}/products/${product.slug}`]) {
        await page.goto(path);
        expect(await smallTapTargets(page), path).toEqual([]);
      }
    });
  });
}

// The language menu is the desktop header's (phones show the three languages as buttons).
test.describe('from 1024 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('the language menu closes on Escape and on a tap outside it', async ({ page }) => {
    await page.goto('/en');
    const toggle = page.locator('summary[aria-label]');
    const oromo = page.getByRole('banner').getByRole('link', { name: 'Afaan Oromoo' });

    // Keyboard: open with Enter, close with Escape; focus stays on the menu button.
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(oromo).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(oromo).toBeHidden();
    await expect(toggle).toBeFocused();

    // Touch: a tap anywhere else closes it, so it no longer covers the search box.
    // (The open menu covers the middle of the heading, so tap its left end.)
    await toggle.tap();
    await expect(oromo).toBeVisible();
    await page.getByRole('heading', { level: 1 }).tap({ position: { x: 4, y: 4 } });
    await expect(oromo).toBeHidden();
    await expect(searchBox(page)).toBeVisible();
  });
});

test('the skip link leads to the visible page after moving between pages', async ({ page }) => {
  await page.goto('/en');
  await page.getByRole('link', { name: new RegExp(escape(category.names.en)) }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(category.names.en);

  // Next.js keeps the home page in the document, hidden: only the visible page may carry id="main".
  await expect(page.locator('[id="main"]')).toHaveCount(1);
  await expect(page.locator('#main')).toBeVisible();

  await page.getByRole('link', { name: en.Header.skipToContent }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/en/categories/${category.slug}#main$`));
  expect(await page.evaluate(() => document.querySelector(':target')?.checkVisibility())).toBe(true);

  await page.goBack();
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(en.HomePage.heroTitle);
  await expect(page.locator('[id="main"]')).toHaveCount(1);
  await expect(page.locator('#main')).toBeVisible();
});

test('the header\'s language buttons open the same page in another language and keep the choice', async ({ page, context }) => {
  const teff = SEED_PRODUCTS.find((p) => p.slug === 'white-teff-1kg')!;
  await page.goto(`/en/products/${teff.slug}`);
  const oromo = page.getByRole('banner').getByRole('link', { name: 'Afaan Oromoo', exact: true });
  await oromo.click();

  await expect(page).toHaveURL(`/om/products/${teff.slug}`);
  await expect(page.locator('html')).toHaveAttribute('lang', 'om');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(teff.names.om);
  await expect(oromo).toHaveAttribute('aria-current', 'true');
  expect((await context.cookies()).find((cookie) => cookie.name === LOCALE_COOKIE)?.value).toBe('om');
});

test('discounts and stock are shown in words, not only colors', async ({ page }) => {
  await page.goto('/en/products/white-teff-5kg');
  await expect(page.getByText('Was ETB 950.00')).toBeAttached(); // screen-reader text for the struck price
  await expect(page.getByText('Save ETB 30.00')).toBeVisible();

  await page.goto('/en/products/jimma-coffee-green-1kg');
  await expect(page.getByText('Out of stock')).toBeVisible();
});
