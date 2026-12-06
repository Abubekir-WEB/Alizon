import { expect, test } from '@playwright/test';
import am from '../messages/am.json';
import en from '../messages/en.json';
import om from '../messages/om.json';
import { routing } from '../src/i18n/routing';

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
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      messages[locale].HomePage.comingSoon,
    );

    const sidewaysScroll = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sidewaysScroll, 'page must not scroll sideways').toBeLessThanOrEqual(0);
  });
}

test('unknown pages return 404', async ({ page }) => {
  const response = await page.goto(`/${routing.defaultLocale}/does-not-exist`);
  expect(response?.status()).toBe(404);
});
