import { type Browser, expect, type Page, test } from '@playwright/test';
import { formatEtb } from '../src/lib/money';
import { formatOrderNumber } from '../src/lib/order-number';
import { DETAILS, main, placeOrder, sample, setShopper, visibleTour } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, createAdmin, makeRoomInDeliveryTimes, type TestAdmin } from './test-database';

// Order tracking and messages (Milestone 6): an order placed in Afaan Oromoo,
// moved along by staff, followed by its tracking link and by number and phone in
// fresh browsers, and the link stopped. Customer messages wait in the admin for
// staff to send by hand, in the customer's language.

test.describe.configure({ timeout: 180_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const onions = sample('red-onions-1kg');
const TOTAL = 3 * onions.priceSantim + 3000;
const en = translator('en');
const om = translator('om');

async function signIn(page: Page, admin: TestAdmin) {
  await page.goto('/en/admin/login');
  await page.getByLabel(en('Admin.login.email')).fill(admin.email);
  await page.getByLabel(en('Admin.login.password')).fill(admin.password);
  await page.getByRole('button', { name: en('Admin.login.submit') }).click();
  await expect(page.getByRole('button', { name: en('Admin.sending') })).toHaveCount(0, { timeout: 60_000 });
  await expect(page).toHaveURL(/\/en\/admin$/);
}

/** A page in a new browser: no cookies, no access to any order. */
async function freshPage(browser: Browser, baseURL: string): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  return context.newPage();
}

const message = (page: Page, event: string) => main(page).locator(`[data-message-event="${event}"]`);

test('an order is followed by its tracking link and by number and phone, and the link can be stopped', async ({
  page,
  context,
  baseURL,
  browser,
}) => {
  const phone = `09${String(10_000_000 + Math.floor(Math.random() * 89_000_000))}`;
  await setShopper(context, baseURL!, { cart: [[onions, 3]], zone: 'jimma-centre' });
  const number = await placeOrder(page, 'om', { ...DETAILS.om, phone });
  await expect(visibleTour(page, 'order-number')).toContainText(formatOrderNumber(number));
  await expect(visibleTour(page, 'order-status')).toContainText(om('OrderPage.timelinePlaced'));

  // Staff see the customer's message in Afaan Oromoo, ready to send by hand.
  await signIn(page, await createAdmin('owner'));
  await page.goto(`/en/admin/orders/${number}`);
  const placed = message(page, 'order_placed').and(page.locator('[data-message-status="ready"]'));
  await expect(placed).toContainText('Alizon: ajajni keessan');
  const share = new URL((await placed.getByRole('link', { name: en('Admin.messages.openTelegram') }).getAttribute('href'))!);
  const trackingLink = share.searchParams.get('url')!;
  expect(trackingLink).toMatch(/\/om\/t\/[0-9a-z]+\.[\w-]{43}$/);
  await placed.getByRole('button', { name: en('Admin.messages.markSent') }).click();
  await expect(page).toHaveURL(/done=message_sent/);
  await expect(message(page, 'order_placed').first()).toHaveAttribute('data-message-status', 'sent');

  // Paid, packed and on its way: one message for "paid" and one for "on the way".
  await main(page).getByText(en('Admin.order.markPaid')).click();
  await page.getByLabel(en('Admin.order.amount')).fill(formatEtb(TOTAL).replace('ETB ', ''));
  await page.getByLabel(en('Admin.order.reference')).fill(`FT${Date.now()}`);
  await page.getByRole('button', { name: en('Admin.order.confirmPaid') }).click();
  await expect(page).toHaveURL(/done=paid/);
  for (const step of ['packing', 'out_for_delivery'] as const) {
    await main(page).getByRole('button', { name: en(`Admin.order.moveTo.${step}`) }).click();
    await expect(page).toHaveURL(/done=status/);
  }
  await expect(message(page, 'bank_transfer_confirmed')).toContainText(`${formatOrderNumber(number)}`);
  await expect(message(page, 'out_for_delivery')).toContainText('karaa irra jira');

  // The tracking link, in a new browser: the order in its language, with no name, phone or address asked.
  const linkPage = await freshPage(browser, baseURL!);
  await linkPage.goto(trackingLink);
  await expect(linkPage).toHaveURL(`/om/orders/${number}`);
  await expect(visibleTour(linkPage, 'order-status')).toContainText(om('OrderPage.status.out_for_delivery'));
  await expect(visibleTour(linkPage, 'order-status')).toContainText(om('OrderPage.timelineTitle'));
  await expect(main(linkPage).getByText(om('OrderPage.contact.title'))).toBeVisible();
  await expectNoSidewaysScroll(linkPage);
  expect(await smallTapTargets(linkPage), 'order page from the link').toEqual([]);

  // By number and phone, in another new browser.
  const lookupPage = await freshPage(browser, baseURL!);
  await lookupPage.goto('/om/orders');
  await expect(visibleTour(lookupPage, 'track-order')).toBeVisible();
  await lookupPage.getByLabel(om('OrderLookup.number.label'), { exact: true }).fill(number);
  await lookupPage.getByLabel(om('OrderLookup.phone.label'), { exact: true }).fill(phone);
  await lookupPage.getByRole('button', { name: om('OrderLookup.submit') }).click();
  await expect(lookupPage).toHaveURL(`/om/orders/${number}`);
  await expect(visibleTour(lookupPage, 'order-status')).toContainText(om('OrderPage.status.out_for_delivery'));

  // Staff stop the links: the old link now says so and offers the lookup.
  await main(page).getByRole('button', { name: en('Admin.messages.tracking.revoke') }).click();
  await expect(page).toHaveURL(/done=links_revoked/);
  const stoppedPage = await freshPage(browser, baseURL!);
  await stoppedPage.goto(trackingLink);
  await expect(stoppedPage).toHaveURL('/om/orders/link/invalid');
  await expect(main(stoppedPage).getByText(om('TrackLink.invalid'))).toBeVisible();
  await expect(visibleTour(stoppedPage, 'track-order')).toBeVisible();
  await expectNoSidewaysScroll(stoppedPage);
});

test('a made-up tracking link opens nothing', async ({ page }) => {
  await page.goto('/en/t/1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA');
  await expect(page).toHaveURL('/en/orders/link/invalid');
  await expect(main(page).getByText(en('TrackLink.invalid'))).toBeVisible();
});
