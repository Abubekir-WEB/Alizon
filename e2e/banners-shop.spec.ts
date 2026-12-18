import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { main, sample, setShopper } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, createAdmin, makeRoomInDeliveryTimes, type TestAdmin } from './test-database';

// Seasonal banners in the shop (step 3), run after every other spec (see
// playwright.config.ts): the owner puts one live banner in each place through
// the admin, as in real use (which refreshes the cached pages), and each shows
// on home, a category, the cart and checkout in am, om and en: one at most,
// English where a language has no text, the holiday delivery line from real
// delivery times, nothing sideways, tap targets of 44 px.

test.describe.configure({ mode: 'serial', timeout: 240_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const t = translator('en');
const run = randomUUID().slice(0, 6);
const titles = {
  home_hero: `Holiday home ${run}`,
  category_top: `Holiday aisle ${run}`,
  cart: `Holiday cart ${run}`,
  checkout_side: `Holiday checkout ${run}`,
} as const;
type Place = keyof typeof titles;

/** "YYYY-MM-DDTHH:mm" on the Addis Ababa clock (UTC+3, no daylight saving), `hours` from now. */
function addisInput(hours: number): string {
  return new Date(Date.now() + (3 + hours) * 3_600_000).toISOString().slice(0, 16);
}

async function signIn(page: Page, admin: TestAdmin) {
  await page.goto('/en/admin/login');
  await page.getByLabel(t('Admin.login.email')).fill(admin.email);
  await page.getByLabel(t('Admin.login.password')).fill(admin.password);
  await page.getByRole('button', { name: t('Admin.login.submit') }).click();
  await expect(page.getByRole('button', { name: t('Admin.sending') })).toHaveCount(0, { timeout: 60_000 });
}

/** Clicks a form's button and waits for the answer (a save takes a while with other tests running). */
async function submit(page: Page, name: string) {
  await page.getByRole('button', { name }).click();
  await expect(page.getByRole('button', { name: t('Admin.sending') })).toHaveCount(0, { timeout: 60_000 });
}

/** Writes and approves a banner showing now (the owner may approve their own). */
async function addLiveBanner(page: Page, place: Place, theme: string, extra: { am?: string; deliverBy?: boolean }) {
  await page.goto('/en/admin/banners/new');
  await page.locator('[name=occasion]').selectOption('custom');
  await page.locator('[name=placement]').selectOption(place);
  await page.locator(`[name=theme][value=${theme}]`).check();
  await page.locator('[name=startsAt]').fill(addisInput(-1));
  await page.locator('[name=endsAt]').fill(addisInput(48));
  if (extra.deliverBy) await page.locator('[name=deliverBy]').fill(addisInput(24).slice(0, 10));
  await page.locator('[name=linkKind][value=collection]').check();
  await page.locator('[name=linkQuery]').fill('/products?sort=best');
  await page.locator('[name=titleEn]').fill(titles[place]);
  await page.locator('[name=subtitleEn]').fill('Vegetables, spices and coffee for the holiday');
  await page.locator('[name=buttonEn]').fill('See holiday groceries');
  if (extra.am) {
    await page.locator('[name=titleAm]').fill(extra.am);
    await page.locator('[name=buttonAm]').fill('የበዓል ሸቀጦችን ይመልከቱ');
  }
  await submit(page, t('Admin.banners.form.create'));
  await expect(page.getByText(t('Admin.banners.done.created'))).toBeVisible();
  await submit(page, t('Admin.banners.approve'));
  await expect(page.getByText(t('Admin.banners.done.approve'))).toBeVisible();
}

const banner = (page: Page, title: string) => main(page).getByRole('region', { name: title });

test('the owner puts a live banner in each place', async ({ page }) => {
  await signIn(page, await createAdmin('owner'));
  await addLiveBanner(page, 'home_hero', 'coffee', { am: 'የበዓል ገበያ', deliverBy: true });
  await addLiveBanner(page, 'category_top', 'indigo', {});
  await addLiveBanner(page, 'cart', 'teff', {});
  await addLiveBanner(page, 'checkout_side', 'sky', { deliverBy: true });
});

for (const locale of ['am', 'om', 'en'] as const) {
  test(`${locale}: one banner in each place, fitting a phone`, async ({ page, context, baseURL }) => {
    // Home, before an area is chosen: the line asks for one.
    await page.goto(`/${locale}`);
    const homeTitle = locale === 'am' ? 'የበዓል ገበያ' : titles.home_hero;
    const home = banner(page, homeTitle);
    await expect(home).toBeVisible();
    // No Oromo text: the English one, marked as English for screen readers.
    await expect(home).toHaveAttribute('lang', locale === 'om' ? 'en' : locale);
    await expect(main(page).getByRole('region', { name: /Holiday|የበዓል/ })).toHaveCount(1);
    if (locale === 'en') await expect(home).toContainText('Choose your area at checkout');
    await expect(home.getByRole('link')).toHaveAttribute('href', `/${locale}/products?sort=best`);
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'home with a banner').toEqual([]);
    await page.screenshot({ path: `test-results/banners/shop-${locale}-home.png`, fullPage: true });

    // A category: its own banner, no delivery line (the page is fully static).
    const category = await main(page).locator('a[href*="/categories/"]').first().getAttribute('href');
    await page.goto(category!);
    await expect(banner(page, titles.category_top)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: `test-results/banners/shop-${locale}-category.png` });

    // With an area and a cart: the cart's strip, then checkout's above the order summary.
    await setShopper(context, baseURL!, { cart: [[sample('red-onions-1kg'), 2]], zone: 'jimma-centre' });
    await page.goto(`/${locale}/cart`);
    await expect(banner(page, titles.cart)).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'cart with a banner').toEqual([]);
    await page.screenshot({ path: `test-results/banners/shop-${locale}-cart.png` });

    await page.goto(`/${locale}/checkout`);
    const strip = banner(page, titles.checkout_side);
    await expect(strip).toBeVisible();
    if (locale === 'en') await expect(strip).toContainText(/for delivery by|no delivery times left/);
    await expectNoSidewaysScroll(page);
    await page.screenshot({ path: `test-results/banners/shop-${locale}-checkout.png` });

    // Home with an area: the last delivery time before the holiday, from the real times.
    await page.goto(`/${locale}`);
    if (locale === 'en') await expect(banner(page, titles.home_hero)).toContainText(/for delivery by|no delivery times left/);
  });
}
