import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import type { Locale } from 'next-intl';
import { routing } from '../src/i18n/routing';
import { formatEtb } from '../src/lib/money';
import { formatOrderNumber } from '../src/lib/order-number';
import {
  chooseFirstTime,
  choosePayment,
  DETAILS,
  type Details,
  fillCheckout,
  hydrated,
  main,
  placeOrder,
  type PayMethod,
  sample,
  sampleZone,
  setShopper,
  visibleTour,
} from './checkout-helpers';
import { escape, expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import {
  closeTestDatabase,
  createAdmin,
  makeRoomInDeliveryTimes,
  setCashOnDelivery,
  type TestAdmin,
} from './test-database';
import { E2E_CHAPA_URL } from './test-settings.mts';

// Payments (Milestone 5) on the production build against the test database,
// with a stand-in for Chapa (e2e/mock-chapa.mts, started by the test server):
// pay online and come back, come back without paying, a failed payment tried
// again, signed and unsigned webhooks, an amount that doesn't match, bank
// transfer details, and cash on delivery from the order to "Delivered, cash
// collected". Money is only ever applied after the app has asked the
// stand-in's verify endpoint.

test.describe.configure({ timeout: 120_000 });
test.beforeAll(async () => {
  await makeRoomInDeliveryTimes();
  await setCashOnDelivery(true);
});
// Cash on delivery stays on: the tests of this file run in several workers at
// once, and one worker's afterAll would switch it off under the others. The
// next run's test database setup switches it off again.
test.afterAll(closeTestDatabase);

const onions = sample('red-onions-1kg');
/** Three onions and the fee of Jimma centre: what every order here costs. */
const TOTAL = 3 * onions.priceSantim + 3000;
const en = translator('en');

/** A new phone number each time, so no order counts as a repeat customer's. */
const details = (locale: Locale): Details => ({
  ...DETAILS[locale],
  phone: `09${String(10_000_000 + Math.floor(Math.random() * 89_000_000))}`,
});

const mock = (path: string, init?: RequestInit) => fetch(`${E2E_CHAPA_URL}${path}`, init);
type MockPayment = { merchantReference: string; orderNumber: string; amount: number; status: string };
/** The stand-in's payment whose checkout page is open: the one this test started. */
async function lastPayment(page: Page): Promise<MockPayment> {
  const checkout = new URL(page.url()).pathname.match(/^\/checkout\/payment\/([^/]+)$/)?.[1];
  expect(checkout, 'the stand-in checkout page is open').toBeTruthy();
  const answer = await mock(`/_test/last?checkout=${encodeURIComponent(checkout!)}`);
  expect(answer.status).toBe(200);
  return (await answer.json()) as MockPayment;
}
async function change(reference: string, values: Record<string, unknown>) {
  const answer = await mock(`/_test/payment?reference=${reference}`, { method: 'POST', body: JSON.stringify(values) });
  expect(answer.status).toBe(200);
}
/** Has the stand-in send a webhook for the payment to the app; returns the app's HTTP status. */
async function sendWebhook(reference: string, signature: 'good' | 'bad' = 'good'): Promise<number> {
  const answer = await mock(`/_test/webhook?reference=${reference}${signature === 'bad' ? '&signature=bad' : ''}`, {
    method: 'POST',
  });
  return ((await answer.json()) as { appStatus: number }).appStatus;
}

/** Orders three onions, chooses Chapa and lands on the stand-in's checkout page. */
async function startOnlinePayment(page: Page, locale: Locale, context: BrowserContext, baseURL: string) {
  const t = translator(locale);
  await setShopper(context, baseURL, { cart: [[onions, 3]], zone: 'jimma-centre' });
  await page.goto(`/${locale}/checkout`);
  // The payment choice is there, with the first method (Chapa) chosen already.
  await expect(visibleTour(page, 'payment-options')).toBeVisible();
  await expect(main(page).getByRole('radio', { name: t('Checkout.payment.methods.chapa.title') })).toBeChecked();
  await fillCheckout(page, locale, details(locale), 'chapa');
  await chooseFirstTime(page);
  await expectNoSidewaysScroll(page);
  expect(await smallTapTargets(page), 'checkout').toEqual([]);
  await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:4010\/checkout\/payment\//, { timeout: 30_000 });
}

/** Orders three onions and pays by `method` (not online); returns the order number. */
async function orderWith(page: Page, context: BrowserContext, baseURL: string, locale: Locale, method: PayMethod) {
  await setShopper(context, baseURL, { cart: [[onions, 3]], zone: 'jimma-centre' });
  return placeOrder(page, locale, details(locale), method);
}

async function signIn(page: Page, admin: TestAdmin) {
  await page.goto('/en/admin/login');
  await page.getByLabel(en('Admin.login.email')).fill(admin.email);
  await page.getByLabel(en('Admin.login.password')).fill(admin.password);
  await page.getByRole('button', { name: en('Admin.login.submit') }).click();
  // Checking a password takes a while (argon2), longer with other tests running.
  await expect(page.getByRole('button', { name: en('Admin.sending') })).toHaveCount(0, { timeout: 60_000 });
  await expect(page).toHaveURL(/\/en\/admin$/);
}

for (const locale of routing.locales) {
  test(`online payment with Chapa, from checkout to paid (${locale})`, async ({ page, context, baseURL }) => {
    const t = translator(locale);
    await startOnlinePayment(page, locale, context, baseURL!);
    const attempt = await lastPayment(page);
    // Chapa is asked for the server-computed total, not for anything the browser sent.
    expect(attempt.amount).toBe(TOTAL);
    await expect(page.locator('#reference')).toHaveText(attempt.merchantReference);

    // The customer pays; Chapa sends them back, and the app asks Chapa before it believes anything.
    await page.locator('#pay').click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/orders/[0-9A-Z]{8}\\?pay=paid$`), { timeout: 30_000 });
    await expect(main(page).getByText(t('OrderPage.payment.pay.paid.title'))).toBeVisible();
    await expect(page.locator('#order-status').getByText(t('OrderPage.status.paid'), { exact: true })).toBeVisible();
    await expect(main(page).getByText(t('OrderPage.payment.chapa.paid'))).toBeVisible();
    // Nothing more to pay: no payment button.
    await expect(main(page).getByRole('button', { name: t('OrderPage.payment.payNow') })).toHaveCount(0);
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'order page').toEqual([]);
  });
}

test('coming back from Chapa without paying leaves the order unpaid until Chapa confirms', async ({ page, context, baseURL }) => {
  await startOnlinePayment(page, 'en', context, baseURL!);
  const attempt = await lastPayment(page);
  await page.locator('#back').click();
  await expect(page).toHaveURL(/\/en\/orders\/[0-9A-Z]{8}\?pay=pending$/, { timeout: 30_000 });
  await expect(main(page).getByText(en('OrderPage.payment.pay.pending.title'))).toBeVisible();
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.pending_payment'), { exact: true })).toBeVisible();

  // Typing "?pay=paid" into the address proves nothing: the page shows our database.
  await page.goto(`/en/orders/${attempt.orderNumber}?pay=paid`);
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.pending_payment'), { exact: true })).toBeVisible();
  await expect(main(page).getByRole('button', { name: en('OrderPage.payment.payNow') })).toBeVisible();

  // The payment is made later (say, from the Chapa app): "Check my payment" finds it.
  await page.goto(`/en/orders/${attempt.orderNumber}`);
  await change(attempt.merchantReference, { status: 'SUCCESS' });
  await main(page).getByRole('button', { name: en('OrderPage.payment.checkAgain') }).click();
  await expect(page).toHaveURL(/pay=paid/);
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.paid'), { exact: true })).toBeVisible();
});

test('a failed online payment can be tried again, with a new reference', async ({ page, context, baseURL }) => {
  await startOnlinePayment(page, 'en', context, baseURL!);
  const first = await lastPayment(page);
  await page.locator('#fail').click();
  await expect(page).toHaveURL(/\/en\/orders\/[0-9A-Z]{8}\?pay=failed$/, { timeout: 30_000 });
  await expect(main(page).getByText(en('OrderPage.payment.pay.failed.title'))).toBeVisible();
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.pending_payment'), { exact: true })).toBeVisible();

  await main(page).getByRole('button', { name: en('OrderPage.payment.tryAgain') }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:4010\/checkout\/payment\//, { timeout: 30_000 });
  const second = await lastPayment(page);
  expect(second.merchantReference).not.toBe(first.merchantReference);
  await page.locator('#pay').click();
  await expect(page).toHaveURL(/pay=paid/, { timeout: 30_000 });
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.paid'), { exact: true })).toBeVisible();
});

test('the webhook pays an order only with a valid signature, and only after Chapa confirms', async ({ page, context, baseURL, request }) => {
  await startOnlinePayment(page, 'en', context, baseURL!);
  const attempt = await lastPayment(page);
  const orderPage = `/en/orders/${attempt.orderNumber}`;
  const status = (label: string) => page.locator('#order-status').getByText(en(`OrderPage.status.${label}` as 'OrderPage.status.paid'), { exact: true });

  // Unsigned, or signed wrongly: refused, nothing changes.
  const unsigned = await request.post('/api/webhooks/chapa', {
    data: JSON.stringify({ webhook_type: 'payment', event: 'payment.success', mode: 'test', merchant_reference: attempt.merchantReference }),
    headers: { 'content-type': 'application/json' },
  });
  expect(unsigned.status()).toBe(401);
  expect(await sendWebhook(attempt.merchantReference, 'bad')).toBe(401);

  // Signed, but Chapa still says "pending": the app asks Chapa and does not pay.
  expect(await sendWebhook(attempt.merchantReference)).toBe(200);
  await page.goto(orderPage);
  await expect(status('pending_payment')).toBeVisible();

  // Signed, and Chapa confirms: paid. The same webhook again is answered 200 and changes nothing.
  await change(attempt.merchantReference, { status: 'SUCCESS' });
  expect(await sendWebhook(attempt.merchantReference)).toBe(200);
  // The follow-up runs after the answer: wait for it.
  await expect
    .poll(async () => {
      await page.goto(orderPage);
      return page.locator('#order-status').getByText(en('OrderPage.status.paid'), { exact: true }).count();
    }, { timeout: 30_000 })
    .toBe(1);
  expect(await sendWebhook(attempt.merchantReference)).toBe(200);
  await page.goto(orderPage);
  await expect(status('paid')).toBeVisible();
});

test('money that does not match the order goes to review, and the owner sees it', async ({ page, context, baseURL }) => {
  await startOnlinePayment(page, 'en', context, baseURL!);
  const attempt = await lastPayment(page);
  // Chapa reports 1 birr for this 315-birr order.
  await change(attempt.merchantReference, { amount: 100 });
  await page.locator('#pay').click();
  await expect(page).toHaveURL(/\/en\/orders\/[0-9A-Z]{8}\?pay=review$/, { timeout: 30_000 });
  await expect(main(page).getByText(en('OrderPage.payment.pay.review.title'))).toBeVisible();
  // The order is not paid; staff are asked to look.
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.pending_payment'), { exact: true })).toBeVisible();
  await expect(main(page).getByText(en('OrderPage.payment.chapa.review'))).toBeVisible();

  const owner = await createAdmin('owner');
  await signIn(page, owner);
  await page.goto('/en/admin/payments');
  const item = main(page).getByRole('listitem').filter({ hasText: formatOrderNumber(attempt.orderNumber) });
  await expect(item).toContainText(en('Admin.pay.reason.amount_mismatch'));
  await expect(item).toContainText(formatEtb(TOTAL));
  await expect(item).toContainText(formatEtb(100));
  await expectNoSidewaysScroll(page);

  // The owner closes it with a note; the order stays as it was.
  await item.locator('summary', { hasText: en('Admin.review.resolve') }).click();
  await item.getByLabel(en('Admin.review.note')).fill('Refunded in the Chapa dashboard.');
  await item.getByRole('button', { name: en('Admin.review.confirmResolve') }).click();
  await expect(page).toHaveURL(/done=resolved/);
  await expect(main(page).getByRole('status')).toHaveText(en('Admin.review.done'));
  await expect(main(page).getByRole('listitem').filter({ hasText: formatOrderNumber(attempt.orderNumber) })).toHaveCount(0);
  await page.goto(`/en/admin/orders/${attempt.orderNumber}`);
  await expect(main(page)).toContainText(en('Admin.status.pending_payment'));
  await expect(main(page)).toContainText(en('Admin.pay.status.resolved'));
});

for (const locale of routing.locales) {
  test(`bank transfer shows the account and the reference, and stays unpaid (${locale})`, async ({ page, context, baseURL }) => {
    const t = translator(locale);
    const number = await orderWith(page, context, baseURL!, locale, 'bank_transfer');
    const reference = formatOrderNumber(number);
    await expect(main(page).getByText(t('OrderPage.placedByMethod.bank_transfer'))).toBeVisible();
    await expect(main(page).getByText(t('OrderPage.payment.bank.title'))).toBeVisible();
    await expect(main(page).getByText('Test Bank', { exact: true })).toBeVisible();
    await expect(main(page).getByText('1000123456789', { exact: true })).toBeVisible();
    await expect(main(page).getByText(reference, { exact: true }).first()).toBeVisible();
    await expect(page.locator('#order-status').getByText(t('OrderPage.status.pending_payment'), { exact: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'order page').toEqual([]);
  });
}

test('only an admin marks a bank transfer as paid, and the payment panel shows it', async ({ page, context, baseURL }) => {
  const number = await orderWith(page, context, baseURL!, 'en', 'bank_transfer');
  await page.goto(`/en/orders/${number}?pay=paid`);
  // The customer's page never turns "paid" by itself.
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.pending_payment'), { exact: true })).toBeVisible();

  const owner = await createAdmin('owner');
  await signIn(page, owner);
  await page.goto(`/en/admin/orders/${number}`);
  await expect(main(page)).toContainText(en('Admin.pay.status.pending'));
  await main(page).getByText(en('Admin.order.markPaid')).click();
  await page.getByLabel(en('Admin.order.amount')).fill(formatEtb(TOTAL).replace('ETB ', ''));
  await page.getByLabel(en('Admin.order.reference')).fill(`FT${Date.now()}`);
  await page.getByRole('button', { name: en('Admin.order.confirmPaid') }).click();
  await expect(page).toHaveURL(/done=paid/);
  await expect(main(page)).toContainText(en('Admin.pay.status.paid'));
});

for (const locale of routing.locales) {
  test(`cash on delivery is offered, placed, and waits for a phone call (${locale})`, async ({ page, context, baseURL }) => {
    const t = translator(locale);
    await setShopper(context, baseURL!, { cart: [[onions, 3]], zone: 'jimma-centre' });
    await page.goto(`/${locale}/checkout`);
    const cod = main(page).getByRole('radio', { name: t('Checkout.payment.methods.cash_on_delivery.title') });
    await expect(cod).toBeVisible();
    await expect(main(page).getByText(t('Checkout.payment.methods.cash_on_delivery.newCustomer'))).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'checkout').toEqual([]);

    const number = await placeOrder(page, locale, details(locale), 'cash_on_delivery');
    await expect(main(page).getByText(t('OrderPage.placedByMethod.cash_on_delivery'))).toBeVisible();
    await expect(page.locator('#order-status').getByText(t('OrderPage.status.awaiting_delivery_payment'), { exact: true })).toBeVisible();
    await expect(main(page).getByText(t('OrderPage.payment.cod.confirm'))).toBeVisible();
    await expect(main(page).getByText(formatOrderNumber(number)).first()).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'order page').toEqual([]);
  });
}

test('a cash order is confirmed by phone, packed, sent and delivered with the cash recorded', async ({ page, context, baseURL }) => {
  const number = await orderWith(page, context, baseURL!, 'en', 'cash_on_delivery');
  const owner = await createAdmin('owner');
  await signIn(page, owner);
  await page.goto(`/en/admin/orders/${number}`);
  await expect(main(page)).toContainText(en('Admin.status.awaiting_delivery_payment'));

  // A new customer: no packing until someone has phoned.
  await expect(main(page).getByRole('button', { name: en('Admin.order.moveTo.packing') })).toHaveCount(1);
  await main(page).getByRole('button', { name: en('Admin.order.moveTo.packing') }).click();
  await expect(main(page).getByRole('alert')).toHaveText(en('Admin.order.problem.cod_not_confirmed'));
  await main(page).getByRole('button', { name: en('Admin.pay.confirmCod') }).click();
  await expect(page).toHaveURL(/done=cod_confirmed/);

  for (const step of ['packing', 'out_for_delivery'] as const) {
    await main(page).getByRole('button', { name: en(`Admin.order.moveTo.${step}`) }).click();
    await expect(page).toHaveURL(/done=status/);
  }
  // A plain "Mark as delivered" is not offered for cash: only "Delivered, cash collected".
  await expect(main(page).getByRole('button', { name: en('Admin.order.moveTo.delivered') })).toHaveCount(0);
  await main(page).getByText(en('Admin.pay.collectCash'), { exact: true }).click();
  await page.getByLabel(en('Admin.pay.cashAmount')).fill('1');
  await page.getByRole('button', { name: en('Admin.pay.collectCashConfirm') }).click();
  // Not the total: refused, the form stays open.
  await expect(main(page).getByRole('alert')).toContainText(formatEtb(TOTAL));
  await page.getByLabel(en('Admin.pay.cashAmount')).fill(formatEtb(TOTAL).replace('ETB ', ''));
  await page.getByRole('button', { name: en('Admin.pay.collectCashConfirm') }).click();
  await expect(page).toHaveURL(/done=cash_collected/);
  await expect(main(page)).toContainText(en('Admin.status.delivered'));
  await expect(main(page)).toContainText(en('Admin.pay.status.paid'));

  // The customer's page shows the order delivered and the cash received.
  await page.goto(`/en/orders/${number}`);
  await expect(page.locator('#order-status').getByText(en('OrderPage.status.delivered'), { exact: true })).toBeVisible();
  await expect(main(page).getByText(en('OrderPage.payment.cod.paid'))).toBeVisible();
});

test('the payment choice and the delivery time stay when the checkout page is made again', async ({ page, context, baseURL }) => {
  // Four onions: over the minimum of both areas used here.
  await setShopper(context, baseURL!, { cart: [[onions, 4]], zone: 'jimma-centre' });
  await page.goto('/en/checkout');
  const nameField = page.getByLabel(en('Checkout.fields.name.label'), { exact: true });
  const payment = (method: string) =>
    main(page).getByRole('radio', { name: en(`Checkout.payment.methods.${method}.title` as 'Checkout.payment.methods.chapa.title') });
  const chosenTime = visibleTour(page, 'delivery-slot').getByRole('radio', { checked: true });
  /** Chooses an area (the same one again, too) and waits until the checkout form has been made again. */
  async function chooseArea(name: string) {
    const before = await visibleTour(page, 'checkout-form').elementHandle();
    // The list of areas stays open after an answer.
    const area = main(page).getByRole('button', { name: new RegExp(`^${escape(name)}`) });
    if (!(await area.isVisible())) await main(page).getByText(en('Delivery.changeArea')).click();
    await area.click();
    await expect.poll(() => before!.evaluate((form) => form.isConnected), { timeout: 30_000 }).toBe(false);
    await expect(visibleTour(page, 'delivery-zone')).toContainText(
      en.markup('Delivery.yourArea', { area: name, strong: (chunks) => chunks }),
    );
    await hydrated(visibleTour(page, 'checkout-form'));
  }

  await (await hydrated(nameField)).fill(DETAILS.en.name);
  const time = visibleTour(page, 'delivery-slot').getByRole('radio').first();
  const timeValue = await time.getAttribute('value');
  await time.check();
  await choosePayment(page, 'en', 'cash_on_delivery');

  // The same area again: the page and its form are made again, and nothing chosen is lost.
  await chooseArea(sampleZone('jimma-centre').names.en);
  await expect(nameField).toHaveValue(DETAILS.en.name);
  await expect(payment('cash_on_delivery')).toBeChecked();
  await expect(chosenTime).toHaveCount(1);
  await expect(chosenTime).toHaveAttribute('value', timeValue!);

  // Another area has other times: the time is not carried over, how to pay is.
  await chooseArea(sampleZone('inner-jimma').names.en);
  await expect(nameField).toHaveValue(DETAILS.en.name);
  await expect(payment('cash_on_delivery')).toBeChecked();
  await expect(chosenTime).toHaveCount(0);

  // "Clear my details" forgets all of it: the next form starts with the first method.
  await main(page).getByRole('button', { name: en('Checkout.clearDetails') }).click();
  await chooseArea(sampleZone('jimma-centre').names.en);
  await expect(nameField).toHaveValue('');
  await expect(payment('chapa')).toBeChecked();
  await expect(chosenTime).toHaveCount(0);
});
