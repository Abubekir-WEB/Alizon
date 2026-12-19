import { expect, test } from '@playwright/test';
import { sample, visibleTour, hydrated, main } from './checkout-helpers';
import { expectNoSidewaysScroll, translator } from './helpers';

// The Stitch product card (docs/stitch-home-step1.md): "Add to cart", then a − qty + stepper that
// reads the cart cookie; − at 1 takes the product out and Add comes back.

const onions = sample('red-onions-1kg');

for (const locale of ['en', 'om'] as const) {
  test(`${locale}: a card's Add becomes a stepper, and − at 1 takes the product out`, async ({ page }) => {
    const t = translator(locale);
    const name = onions.names[locale];
    const card = main(page).getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) });
    const cartButton = visibleTour(page, 'cart');
    await page.goto(`/${locale}/categories/vegetables`);

    await (await hydrated(card.getByRole('button', { name: t('AddToCart.addName', { name }) }))).click();
    const stepper = card.getByRole('group', { name: t('Cart.quantityOf', { name }) });
    await expect(stepper).toContainText('1');
    await expect(cartButton).toContainText(t('Header.cartCount', { count: 1 }));

    await card.getByRole('button', { name: t('Cart.increase', { name }) }).click();
    await expect(stepper).toContainText('2');
    await expect(cartButton).toContainText(t('Header.cartCount', { count: 2 }));

    await card.getByRole('button', { name: t('Cart.decrease', { name }) }).click();
    await expect(stepper).toContainText('1');
    await card.getByRole('button', { name: t('Cart.decrease', { name }) }).click();
    await expect(card.getByRole('button', { name: t('AddToCart.addName', { name }) })).toBeVisible();
    await expect(stepper).toHaveCount(0);
    await expect(cartButton).not.toContainText(t('Header.cartCount', { count: 1 }));
    await expectNoSidewaysScroll(page);
  });
}
