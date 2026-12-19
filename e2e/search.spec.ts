import { expect, type Page, test } from '@playwright/test';
import { SEED_CATEGORIES, SEED_PRODUCTS } from '../src/db/seed/data';
import { routing } from '../src/i18n/routing';
import { escape, expectNoSidewaysScroll, messages, translator } from './helpers';

// Search (Milestone 8.6) on the sample catalog: suggestions as you type, close
// spellings, and the page for nothing found, in every language.

const searchBox = (page: Page) => page.locator('[data-tour="search"]').filter({ visible: true });
const suggestions = (page: Page) => page.getByRole('listbox').filter({ visible: true });
const tomatoes = SEED_PRODUCTS.find((product) => product.slug === 'tomatoes-1kg')!;
const vegetables = SEED_CATEGORIES.find((category) => category.slug === 'vegetables')!;
// What a shopper types for tomatoes: the start of the name in each language.
const typed = { en: 'Tomat', am: 'ቲማቲ', om: 'Timaa' } as const;

for (const locale of routing.locales) {
  test.describe(locale, () => {
    test('suggestions as you type, chosen with the keyboard', async ({ page }) => {
      const t = translator(locale);
      await page.goto(`/${locale}`);
      await searchBox(page).pressSequentially(typed[locale], { delay: 50 });
      const list = suggestions(page);
      await expect(list).toBeVisible();
      await expect(searchBox(page)).toHaveAttribute('aria-expanded', 'true');
      const option = list.getByRole('option', { name: new RegExp(escape(tomatoes.names[locale])) });
      await expect(option).toBeVisible();
      await expect(list.getByRole('group', { name: t('Suggest.products') })).toBeVisible();
      // Rows are at least 48 px tall (DESIGN.md §5); the list never makes the page scroll sideways.
      expect((await option.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      await expectNoSidewaysScroll(page);

      await searchBox(page).press('ArrowDown');
      await expect(option).toHaveAttribute('aria-selected', 'true');
      await expect(searchBox(page)).toHaveAttribute('aria-activedescendant', (await option.getAttribute('id'))!);
      await searchBox(page).press('Enter');
      await expect(page).toHaveURL(`/${locale}/products/${tomatoes.slug}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(tomatoes.names[locale]);
    });

    test('Escape closes the suggestions; Enter without a choice searches', async ({ page }) => {
      await page.goto(`/${locale}`);
      await searchBox(page).pressSequentially(typed[locale], { delay: 50 });
      await expect(suggestions(page)).toBeVisible();
      await searchBox(page).press('Escape');
      await expect(suggestions(page)).toBeHidden();
      await expect(searchBox(page)).toHaveValue(typed[locale]);
      await searchBox(page).press('Enter');
      await expect(page).toHaveURL(new RegExp(`/${locale}/search\\?q=`));
      await expect(page.getByRole('main').getByRole('link', { name: new RegExp(escape(tomatoes.names[locale])) }).first()).toBeVisible();
    });

    test('a close spelling is offered and said to be close', async ({ page }) => {
      await page.goto(`/${locale}/search?q=tomatos`);
      await expect(page.getByText(messages[locale].SearchPage.closeMatches.replace('{query}', 'tomatos'))).toBeVisible();
      await expect(page.getByRole('main').getByRole('link', { name: new RegExp(escape(tomatoes.names[locale])) }).first()).toBeVisible();
    });

    test('nothing found: categories to browse', async ({ page }) => {
      const t = translator(locale);
      await page.goto(`/${locale}/search?q=qqxxzzww`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('SearchPage.noResults', { query: 'qqxxzzww' }));
      await expect(page.getByRole('heading', { name: t('SearchPage.browseCategories') })).toBeVisible();
      await expect(page.getByRole('link', { name: new RegExp(escape(vegetables.names[locale])) })).toBeVisible();
      await expectNoSidewaysScroll(page);
    });
  });
}

test('a tapped suggestion opens it; categories are suggested too', async ({ page }) => {
  await page.goto('/en');
  await searchBox(page).pressSequentially('veget', { delay: 50 });
  const category = suggestions(page).getByRole('option', { name: vegetables.names.en });
  await expect(category).toBeVisible();
  await category.click();
  await expect(page).toHaveURL(`/en/categories/${vegetables.slug}`);
});

test('before the JavaScript files load, the search field is still a plain search form', async ({ page }) => {
  await page.route('**/_next/static/**/*.js', (route) => route.abort());
  await page.goto('/en');
  await expect(searchBox(page)).not.toHaveAttribute('role', 'combobox');
  await searchBox(page).fill('teff');
  await searchBox(page).press('Enter');
  await expect(page).toHaveURL(/\/en\/search\?q=teff/);
  await expect(page.getByRole('main').getByRole('link', { name: /White teff/ }).first()).toBeVisible();
});
