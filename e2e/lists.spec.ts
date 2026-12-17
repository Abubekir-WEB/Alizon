import { expect, test } from '@playwright/test';
import { routing } from '../src/i18n/routing';
import { formatOrderNumber } from '../src/lib/order-number';
import { DETAILS, type Details, main, placeOrder, sample, setShopper } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, makeRoomInDeliveryTimes } from './test-database';

// Saved lists (Milestone 8.6, step 5): only for a phone proved with "Show my
// past orders"; save an order as a list, change it, "Add all to cart", add
// from a product page, rename and delete.

test.describe.configure({ timeout: 120_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const onions = sample('red-onions-1kg');
const tomatoes = sample('tomatoes-1kg');

for (const locale of routing.locales) {
  test(`${locale}: save an order as a list, change it, add it all to the cart, delete it`, async ({ page, context, baseURL }) => {
    const t = translator(locale);
    const details: Details = { ...DETAILS[locale], phone: `09${String(10_000_000 + Math.floor(Math.random() * 89_000_000))}` };
    await setShopper(context, baseURL!, { cart: [[onions, 2], [tomatoes, 1]], zone: 'jimma-centre' });
    const number = await placeOrder(page, locale, details);

    // Without a proved phone, the lists page says how to get one.
    await page.goto(`/${locale}/lists`);
    await expect(main(page)).toContainText(t('Lists.needPhoneTitle'));
    await main(page).getByRole('link', { name: t('Lists.findOrder') }).click();
    await page.getByLabel(t('OrderLookup.number.label')).fill(number);
    await page.getByLabel(t('OrderLookup.phone.label')).fill(details.phone);
    await page.getByLabel(t('OrderLookup.history.label')).check();
    await page.getByRole('button', { name: t('OrderLookup.submit') }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/orders/${number}$`));

    // Save the order's products as a new list.
    await main(page).getByRole('link', { name: t('OrderPage.saveAsList') }).click();
    await expect(main(page)).toContainText(t('Lists.addOrder', { count: 2, number: formatOrderNumber(number) }));
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'add to a list').toEqual([]);
    await main(page).getByRole('textbox', { name: t('Lists.nameLabel') }).fill('Weekly basket');
    await page.getByRole('button', { name: t('Lists.create') }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Weekly basket');
    await expect(main(page).getByRole('status')).toHaveText(t('Lists.done.created'));
    const items = main(page).getByRole('listitem');
    await expect(items).toHaveCount(2);
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'list page').toEqual([]);

    // One more onion bag, the tomatoes out.
    await main(page).getByRole('button', { name: t('Lists.increase', { name: onions.names[locale] }) }).click();
    await expect(items.filter({ hasText: onions.names[locale] })).toContainText(`${t('Lists.quantityOf', { name: onions.names[locale] })} 3`);
    await main(page).getByRole('button', { name: t('Lists.removeName', { name: tomatoes.names[locale] }) }).click();
    await expect(items).toHaveCount(1);

    // Add all to cart (the order emptied the cart): the cart says what went in.
    await main(page).getByRole('button', { name: t('Lists.addAll') }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/cart$`));
    await expect(main(page).getByRole('status').filter({ hasText: t('Cart.listAdded', { count: 1 }) })).toBeVisible();
    await expect(page.getByRole('banner')).toContainText('3');

    // From a product page: pick the list.
    await page.goto(`/${locale}/products/${tomatoes.slug}`);
    await main(page).getByRole('link', { name: t('Catalog.addToList') }).click();
    await expect(main(page)).toContainText(t('Lists.addProduct', { name: tomatoes.names[locale] }));
    await main(page).getByRole('button', { name: /Weekly basket/ }).click();
    await expect(main(page).getByRole('status')).toHaveText(t('Lists.done.added'));
    await expect(items).toHaveCount(2);

    // Rename, then delete (asked first).
    await main(page).getByRole('textbox', { name: t('Lists.nameLabel') }).fill('Saturday market');
    await page.getByRole('button', { name: t('Lists.save') }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Saturday market');
    await main(page).getByRole('link', { name: t('Lists.delete') }).click();
    await expect(main(page).getByRole('alert')).toContainText(t('Lists.deleteConfirm', { name: 'Saturday market' }));
    await main(page).getByRole('button', { name: t('Lists.deleteYes') }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/lists\\?done=deleted$`));
    await expect(main(page)).toContainText(t('Lists.none'));
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'lists page').toEqual([]);
  });
}
