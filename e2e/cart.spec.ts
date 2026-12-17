import { expect, type Page, test } from '@playwright/test';
import { routing } from '../src/i18n/routing';
import { formatEtb, formatEtbInText } from '../src/lib/money';
import { main, sample, setShopper } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { addDeliveryZoneWithoutTimes, closeTestDatabase, removeDeliveryZone, setFreeDelivery } from './test-database';

// The cart's extras (Milestone 8.6, step 4): "if it runs out", "Save for
// later" and free delivery. Each test uses an area of its own with free
// delivery from ETB 300, so other tests' fees don't change.

test.describe.configure({ timeout: 90_000 });
test.afterAll(closeTestDatabase);

const onions = sample('red-onions-1kg'); // ETB 95.00, stock not counted
const tomatoes = sample('tomatoes-1kg'); // ETB 80.00, stock not counted
const FREE_FROM = 30000;
const FEE = 9000; // addDeliveryZoneWithoutTimes()

async function withFreeDeliveryArea(run: (slug: string) => Promise<void>) {
  const slug = await addDeliveryZoneWithoutTimes('Cart test area');
  try {
    await setFreeDelivery(slug, FREE_FROM);
    await run(slug);
  } finally {
    await removeDeliveryZone(slug);
  }
}

const summary = (page: Page) => main(page).getByRole('heading', { level: 2 }).first().locator('..');

for (const locale of routing.locales) {
  test(`${locale}: save for later, move back, replace if it runs out, and free delivery`, async ({ page, context, baseURL }) => {
    const t = translator(locale);
    await withFreeDeliveryArea(async (zone) => {
      // ETB 190 + ETB 160 = ETB 350: over ETB 300, so delivery is free.
      await setShopper(context, baseURL!, { cart: [[onions, 2], [tomatoes, 2]], zone });
      await page.goto(`/${locale}/cart`);
      await expect(main(page).getByText(t('Cart.freeDeliveryReached'))).toBeVisible();
      await expect(summary(page)).toContainText(t('Cart.free'));
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'cart with its extras').toEqual([]);

      // Saved for later: out of the cart, so ETB 190 is ETB 110 short and the fee is back.
      const tomatoName = tomatoes.names[locale];
      await main(page).getByRole('button', { name: t('Cart.saveForLaterName', { name: tomatoName }) }).click();
      const saved = main(page).getByRole('region', { name: t('Cart.savedTitle') });
      await expect(saved).toContainText(tomatoName);
      await expect(main(page).getByText(t('Cart.freeDeliveryShortfall', { shortfall: formatEtbInText(FREE_FROM - 19000) }))).toBeVisible();
      await expect(main(page).getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(Math.floor((19000 * 100) / FREE_FROM)));
      await expect(summary(page)).toContainText(formatEtb(FEE));
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'cart with a saved line').toEqual([]);

      // Back in the cart with its quantity: free again.
      await saved.getByRole('button', { name: t('Cart.moveToCartName', { name: tomatoName }) }).click();
      await expect(saved).toHaveCount(0);
      await expect(main(page).getByText(t('Cart.freeDeliveryReached'))).toBeVisible();
      await expect(page.getByRole('banner')).toContainText('4');

      // "If it runs out": off (refund) by default; on, it stays on.
      const replace = main(page).getByRole('button', { name: t('Cart.replaceIfOutName', { name: onions.names[locale] }) });
      await expect(replace).toHaveAttribute('aria-pressed', 'false');
      await replace.click();
      await expect(replace).toHaveAttribute('aria-pressed', 'true');
      await page.reload();
      await expect(replace).toHaveAttribute('aria-pressed', 'true');
    });
  });
}

test.describe('before the JavaScript files load', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/_next/static/**/*.js', (route) => route.abort());
  });

  test('save for later, move to cart and the replace choice still work', async ({ page, context, baseURL }) => {
    const t = translator('en');
    await withFreeDeliveryArea(async (zone) => {
      await setShopper(context, baseURL!, { cart: [[onions, 1], [tomatoes, 1]], zone });
      await page.goto('/en/cart');
      await main(page).getByRole('button', { name: t('Cart.saveForLaterName', { name: tomatoes.names.en }) }).click();
      await expect(page).toHaveURL('/en/cart');
      const saved = main(page).getByRole('region', { name: t('Cart.savedTitle') });
      await expect(saved).toContainText(tomatoes.names.en);
      await saved.getByRole('button', { name: t('Cart.moveToCartName', { name: tomatoes.names.en }) }).click();
      await expect(saved).toHaveCount(0);
      const replace = main(page).getByRole('button', { name: t('Cart.replaceIfOutName', { name: tomatoes.names.en }) });
      await replace.click();
      await expect(page).toHaveURL('/en/cart');
      await expect(replace).toHaveAttribute('aria-pressed', 'true');
    });
  });
});
