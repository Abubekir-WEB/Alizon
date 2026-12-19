import { expect, test } from '@playwright/test';
import { hydrated, main } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';

// The Stitch shell (docs/stitch-home-step1.md): the home page's cart bar (count and Checkout, below
// 1024 px, only while the cart has something in it). The language buttons: catalog.spec.ts.

for (const locale of ['en', 'am'] as const) {
  test(`${locale}: adding from the home page shows the cart bar, which counts and leads to checkout`, async ({ page }) => {
    const t = translator(locale);
    await page.goto(`/${locale}`);
    const checkout = page.getByRole('link', { name: t('Checkout.title'), exact: true });
    await expect(checkout).toHaveCount(0);

    const card = main(page).getByRole('region', { name: t('Browse.bestSellers') }).getByRole('listitem').first();
    await (await hydrated(card.getByRole('button').first())).click();
    const bar = checkout.locator('..');
    await expect(bar).toContainText(t('Header.cartCount', { count: 1 }));

    await card.getByRole('group').getByRole('button').last().click();
    await expect(bar).toContainText(t('Header.cartCount', { count: 2 }));
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page)).toEqual([]);

    await checkout.click();
    await expect(page).toHaveURL(`/${locale}/checkout`);
  });
}
