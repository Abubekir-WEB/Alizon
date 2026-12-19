import { expect, type Page, test } from '@playwright/test';
import { SEED_CATEGORIES, SEED_PRODUCTS, SEED_ZONES } from '../src/db/seed/data';
import { routing } from '../src/i18n/routing';
import { formatEtb } from '../src/lib/money';
import { expectNoSidewaysScroll, translator } from './helpers';
import { closeTestDatabase, zoneIds } from './test-database';

// Browse (Milestone 8.6): sort, filters, the filters in use as chips, and
// "Show more", all plain links and a GET form (no client JavaScript).

test.afterAll(closeTestDatabase);

const main = (page: Page) => page.getByRole('main');
const cardNames = (page: Page) => main(page).getByRole('list').last().getByRole('heading', { level: 2 });
const category = SEED_CATEGORIES.find((c) => c.slug === 'oil-sugar-salt')!;
const inCategory = SEED_PRODUCTS.filter((p) => p.category === category.slug);

for (const locale of routing.locales) {
  test(`a category sorted by price, lowest first (${locale})`, async ({ page }) => {
    const t = translator(locale);
    await page.goto(`/${locale}/categories/${category.slug}`);
    await main(page).getByText(t('Browse.sortCurrent', { name: t('Browse.sort.shop') }), { exact: true }).click();
    await main(page).getByRole('link', { name: t('Browse.sort.price_asc') }).click();
    await expect(page).toHaveURL(`/${locale}/products?sort=price_asc&cat=${category.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(category.names[locale]);
    const cheapestFirst = inCategory.toSorted((a, b) => a.priceSantim - b.priceSantim).map((p) => p.names[locale]);
    await expect(cardNames(page)).toHaveText(cheapestFirst);
    await expectNoSidewaysScroll(page);
  });
}

test('filters work before any script loads: a chip removes one, "Clear all" removes all', async ({ page }) => {
  const t = translator('en');
  await page.route('**/_next/static/**/*.js', (route) => route.abort());
  await page.goto('/en/products');
  await main(page).getByText(t('Browse.filter'), { exact: true }).click();
  await main(page).getByRole('checkbox', { name: new RegExp(`^${t('Browse.unit.volume').replace(/[()]/g, '\\$&')}`) }).check();
  await main(page).getByRole('textbox', { name: t('Browse.max') }).fill('500');
  await main(page).getByRole('button', { name: t('Browse.apply') }).click();
  // A plain form sends its empty fields too; the links the page makes leave them out.
  await expect(page).toHaveURL('/en/products?min=&max=500&unit=volume');

  const shown = SEED_PRODUCTS.filter((p) => p.unit === 'ml' && p.priceSantim <= 50_000);
  await expect(cardNames(page)).toHaveCount(shown.length);
  await expect(main(page).getByText(t('Browse.count', { count: shown.length }), { exact: true })).toBeVisible();
  const chips = main(page).getByRole('list', { name: t('Browse.applied') });
  const priceChip = t('Browse.priceTo', { max: formatEtb(50_000) });
  await expect(chips.getByRole('link', { name: t('Browse.remove', { name: priceChip }) })).toBeVisible();

  await chips.getByRole('link', { name: t('Browse.remove', { name: priceChip }) }).click();
  await expect(page).toHaveURL('/en/products?unit=volume');
  await expect(cardNames(page)).toHaveCount(SEED_PRODUCTS.filter((p) => p.unit === 'ml').length);
  await main(page).getByRole('link', { name: t('Browse.clearAll') }).first().click();
  await expect(page).toHaveURL('/en/products');
});

test('"Show more" adds the next products, with the count in the address', async ({ page }) => {
  const t = translator('en');
  await page.goto('/en/products');
  await expect(cardNames(page)).toHaveCount(24);
  const showMore = main(page).getByRole('link', { name: t('Browse.showMore') });
  // Until the last page: products other tests add can make more pages than the sample catalog's two.
  for (let show = 48; (await showMore.count()) > 0; show += 24) {
    await showMore.click();
    // A dynamic page: slow from a PC far from the database.
    await expect(page).toHaveURL(`/en/products?show=${show}`, { timeout: 30_000 });
  }
  expect(await cardNames(page).count()).toBeGreaterThanOrEqual(SEED_PRODUCTS.length);
});

test('the home hero (from 1024 px also the header) promises the next delivery for the chosen area, in every language', async ({ page, baseURL }) => {
  const hero = main(page).locator('[data-tour="delivery-promise"]');
  await page.goto('/en');
  await expect(hero).toHaveText(translator('en')('DeliveryLine.chooseAreaLater'));
  await expect(page.getByRole('banner').getByText(translator('en')('DeliveryLine.chooseAreaLater'))).toBeHidden();

  const zone = SEED_ZONES[0].slug;
  const ids = await zoneIds([zone]);
  await page.context().addCookies([{ name: 'alizon_zone', value: String(ids[zone]), url: baseURL! }]);
  for (const locale of routing.locales) {
    const t = translator(locale);
    await page.goto(`/${locale}`);
    // "Next delivery: Tomorrow, Morning 3:00–5:00": the day and time depend on the clock.
    const before = t('DeliveryLine.next', { day: '§', time: '' }).split('§')[0];
    await expect(hero.getByText(before)).toBeVisible();
    await expectNoSidewaysScroll(page);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole('banner').getByText(SEED_ZONES[0].names.en)).toBeVisible();
});
