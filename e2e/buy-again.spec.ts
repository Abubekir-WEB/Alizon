import { expect, test } from '@playwright/test';
import { routing } from '../src/i18n/routing';
import { formatOrderNumber } from '../src/lib/order-number';
import { maskEthiopianMobile, normalizeEthiopianMobile } from '../src/lib/phone';
import { DETAILS, type Details, main, placeOrder, sample, setShopper } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, makeRoomInDeliveryTimes, setOrderStatus } from './test-database';

// Returning customers (Milestone 8.6, step 5): "Order again" from an order
// page, Buy again on the home page and the cart, and "Show my past orders"
// (order number + phone) in a browser that never placed the order.

test.describe.configure({ timeout: 120_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const onions = sample('red-onions-1kg');
const tomatoes = sample('tomatoes-1kg');

for (const locale of routing.locales) {
  test(`${locale}: order again, Buy again, and past orders shown in another browser`, async ({ page, context, baseURL, browser }) => {
    const t = translator(locale);
    const details: Details = { ...DETAILS[locale], phone: `09${String(10_000_000 + Math.floor(Math.random() * 89_000_000))}` };
    await setShopper(context, baseURL!, { cart: [[onions, 2], [tomatoes, 1]], zone: 'jimma-centre' });
    const number = await placeOrder(page, locale, details);

    // Order again: the (now empty) cart gets both products, and says so.
    await page.getByRole('button', { name: t('OrderPage.reorder') }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/cart$`));
    const notice = main(page).getByRole('status').filter({ hasText: formatOrderNumber(number) });
    await expect(notice).toContainText(t('Cart.reorderAdded', { count: 2, number: formatOrderNumber(number) }));
    await expect(main(page).getByRole('link', { name: onions.names[locale] }).first()).toBeVisible();
    await expect(page.getByRole('banner')).toContainText('3');
    await expectNoSidewaysScroll(page);

    // An unpaid order is not something "bought": no Buy again yet. Once paid, it shows.
    await page.goto(`/${locale}`);
    await expect(main(page).getByRole('region', { name: t('BuyAgain.title') })).toHaveCount(0);
    await setOrderStatus(number, 'paid');
    await page.reload();
    const shelf = main(page).getByRole('region', { name: t('BuyAgain.title') });
    await expect(shelf).toContainText(onions.names[locale]);
    await expect(shelf).toContainText(tomatoes.names[locale]);
    await expect(main(page).getByRole('region', { name: t('Browse.bestSellers') })).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'home with Buy again').toEqual([]);

    // The cart lists only what isn't in it: take the tomatoes out, then add them back from Buy again.
    await page.goto(`/${locale}/cart`);
    await main(page).getByRole('button', { name: t('Cart.removeName', { name: tomatoes.names[locale] }) }).click();
    const cartShelf = main(page).getByRole('region', { name: t('BuyAgain.title') });
    await expect(cartShelf).toContainText(tomatoes.names[locale]);
    await expect(cartShelf).not.toContainText(onions.names[locale]);
    await cartShelf.getByRole('button', { name: t('AddToCart.addName', { name: tomatoes.names[locale] }) }).click();
    await expect(cartShelf).toHaveCount(0);
    await expect(page.getByRole('banner')).toContainText('3');
    expect(await smallTapTargets(page), 'cart with Buy again').toEqual([]);

    // Another browser: nothing, until the order is found with its number and phone and the box is ticked.
    const other = await browser.newContext({ baseURL });
    const second = await other.newPage();
    try {
      await second.goto(`/${locale}`);
      await expect(main(second).getByRole('region', { name: t('BuyAgain.title') })).toHaveCount(0);
      await second.goto(`/${locale}/orders`);
      await second.getByLabel(t('OrderLookup.number.label')).fill(number);
      await second.getByLabel(t('OrderLookup.phone.label')).fill(details.phone);
      await second.getByLabel(t('OrderLookup.history.label')).check();
      await second.getByRole('button', { name: t('OrderLookup.submit') }).click();
      await expect(second).toHaveURL(new RegExp(`/${locale}/orders/${number}$`));

      await second.goto(`/${locale}`);
      const phone = maskEthiopianMobile(normalizeEthiopianMobile(details.phone)!);
      const secondShelf = main(second).getByRole('region', { name: t('BuyAgain.title') });
      await expect(secondShelf).toContainText(t('BuyAgain.historyFor', { phone }));
      await expect(secondShelf).toContainText(onions.names[locale]);

      // Forget the phone: this browser still has the order it found, so Buy again stays, without the phone.
      await secondShelf.getByRole('button', { name: t('BuyAgain.forget') }).click();
      await expect(main(second).getByText(t('BuyAgain.historyFor', { phone }))).toHaveCount(0);
      await expect(main(second).getByRole('region', { name: t('BuyAgain.title') })).toContainText(onions.names[locale]);
    } finally {
      await other.close();
    }
  });
}
