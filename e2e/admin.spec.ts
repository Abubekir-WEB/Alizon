import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import type { SeedProduct } from '../src/db/seed/data';
import { normalizeForSearch } from '../src/lib/search-normalize';
import { DETAILS, placeOrder, setShopper } from './checkout-helpers';
import { escape, expectNoSidewaysScroll, translator } from './helpers';
import { closeTestDatabase, createAdmin, makeRoomInDeliveryTimes, stockOf, type TestAdmin } from './test-database';

// The admin area (Milestone 4) on the test server: an owner adds a product
// with a photo, a shopper orders it, the order goes from bank transfer to
// delivered, a cancelled order gives its stock back, staff can't open the
// owner's pages, and signing in locks after repeated wrong passwords.

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const t = translator('en');
const main = (page: Page) => page.getByRole('main');
let owner: TestAdmin;
let slug: string;

async function signIn(page: Page, admin: TestAdmin) {
  await page.goto('/en/admin/login');
  await page.getByLabel(t('Admin.login.email')).fill(admin.email);
  await page.getByLabel(t('Admin.login.password')).fill(admin.password);
  await page.getByRole('button', { name: t('Admin.login.submit') }).click();
  // Checking a password takes a while (argon2), longer with other tests running.
  await expect(page.getByRole('button', { name: t('Admin.sending') })).toHaveCount(0, { timeout: 60_000 });
}

/** A shopper on a phone of their own orders `quantity` packs of the test product; returns the order number. */
async function shopperOrders(browser: Browser, baseURL: string, quantity: number): Promise<string> {
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    await setShopper(context, baseURL, { cart: [[{ slug } as SeedProduct, quantity]], zone: 'jimma-centre' });
    return await placeOrder(await context.newPage(), 'en', DETAILS.en);
  } finally {
    await context.close();
  }
}

test('an owner adds a product with a photo; its order goes from bank transfer to delivered', async ({ page, browser, baseURL }) => {
  owner = await createAdmin('owner');
  await signIn(page, owner);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await expect(main(page).getByRole('heading', { name: t('Admin.dashboard.title') })).toBeVisible();

  // A product, counted stock 5.
  const name = `E2E coffee ${randomUUID().slice(0, 8)}`;
  await page.goto('/en/admin/products/new');
  await page.locator('[name=nameEn]').fill(name);
  await page.locator('[name=categoryId]').selectOption({ index: 1 });
  await page.locator('[name=sizeAmount]').fill('1');
  await page.locator('[name=unit]').selectOption('kg');
  await page.locator('[name=price]').fill('420.50');
  await page.locator('[name=stockCounted]').check();
  await page.locator('[name=stock]').fill('5');
  await page.locator('[name=brand]').fill('  E2E   Roasters ');
  await page.locator('[name=organic]').check();
  await page.getByRole('button', { name: t('Admin.product.create') }).click();
  await expect(page).toHaveURL(/done=created/, { timeout: 30_000 });
  // Brand and labels are kept (one space between words), for the shop's filters. (The page
  // left behind stays hidden in the document, so only the visible form counts.)
  await expect(page.locator('[name=brand]').filter({ visible: true })).toHaveValue('E2E Roasters');
  await expect(page.locator('[name=organic]').filter({ visible: true })).toBeChecked();
  await expect(page.locator('[name=local]').filter({ visible: true })).not.toBeChecked();

  // A phone photo: resized and stored, then shown in the shop.
  const photo = await sharp({ create: { width: 1600, height: 1200, channels: 3, background: { r: 120, g: 80, b: 40 } } })
    .jpeg()
    .toBuffer();
  await page.locator('[name=photo]').setInputFiles({ name: 'coffee.jpg', mimeType: 'image/jpeg', buffer: photo });
  await page.getByRole('button', { name: t('Admin.product.photoUpload') }).click();
  await expect(page).toHaveURL(/done=photo/);
  // The shop shows it (and keeps that page in its cache) before the second photo comes.
  slug = await page.locator('[name=slug]').inputValue();
  const adminUrl = page.url().replace(/\?.*$/, '');
  await page.goto(`/en/products/${slug}`);
  await expect(main(page).locator('img').first()).toHaveAttribute('srcset', /\d+w/);
  await page.goto(adminUrl);
  // A second photo for the gallery.
  const extraForm = page.locator('form:has(#extra-photo-file)');
  await extraForm.locator('#extra-photo-file').setInputFiles({ name: 'coffee-2.jpg', mimeType: 'image/jpeg', buffer: photo });
  await extraForm.getByRole('button', { name: t('Admin.product.photoUpload') }).click();
  await expect(page).toHaveURL(/done=photo/);
  await expect(page.getByRole('button', { name: t('Admin.product.morePhotoRemove', { number: 2 }) })).toBeVisible();
  slug = await page.locator('[name=slug]').inputValue();
  // A page render that started before the upload (another browser's link prefetch) can
  // keep the old page until the second refresh a few seconds later (refreshCatalog).
  const showPhoto2 = main(page).getByRole('link', { name: t('Catalog.showPhoto', { number: 2 }) });
  await expect(async () => {
    await page.goto(`/en/products/${slug}`);
    await expect(showPhoto2).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 45_000 });
  await expect(main(page).getByRole('heading', { name })).toBeVisible();
  await expect(main(page).locator('img').first()).toHaveAttribute('srcset', /\d+w/);
  await showPhoto2.click();
  await expect(page).toHaveURL(/#photo-2$/);
  await expect(main(page).getByRole('img', { name: t('Catalog.photoNumber', { name, number: 2, total: 2 }) })).toBeInViewport();

  // A shopper orders 2 packs: they come off the counted stock.
  const number = await shopperOrders(browser, baseURL!, 2);
  expect(await stockOf(slug)).toBe(3);

  // The owner confirms the bank transfer with the exact total and a reference.
  await page.goto(`/en/admin/orders/${number}`);
  await expect(main(page)).toContainText(t('Admin.status.pending_payment'));
  await main(page).getByText(t('Admin.order.markPaid')).click();
  const hint = await main(page).getByText(/^The order total is /).innerText();
  const total = /ETB ([\d,]+\.\d\d)/.exec(hint)![1];
  await page.getByLabel(t('Admin.order.amount')).fill(total);
  const reference = `FT${randomUUID().slice(0, 10).toUpperCase()}`;
  await page.getByLabel(t('Admin.order.reference')).fill(reference);
  await page.getByRole('button', { name: t('Admin.order.confirmPaid') }).click();
  await expect(page).toHaveURL(/done=paid/);
  await expect(main(page).getByRole('status')).toHaveText(t('Admin.order.done.paid'));
  await expect(main(page)).toContainText(reference);
  await expect(main(page)).toContainText(
    t('Admin.order.event.line', { what: t('Admin.order.event.paid'), who: t('Admin.order.by.admin', { name: owner.name }) }),
  );

  // Packing, out for delivery, delivered.
  for (const step of ['packing', 'out_for_delivery', 'delivered'] as const) {
    await page.getByRole('button', { name: t(`Admin.order.moveTo.${step}`) }).click();
    await expect(page).toHaveURL(/done=status/);
    await expect(main(page)).toContainText(t('Admin.order.event.status_changed', { status: t(`Admin.status.${step}`) }));
  }
  await expectNoSidewaysScroll(page);

  // The audit log shows the payment, by the owner.
  await page.goto('/en/admin/audit?type=order');
  const entry = main(page).getByRole('listitem').filter({ hasText: 'order.paid' }).filter({ hasText: number });
  await expect(entry).toContainText(owner.name);
  await expect(entry).toContainText(reference);
});

test('cancelling an order gives back its stock', async ({ page, browser, baseURL }) => {
  const number = await shopperOrders(browser, baseURL!, 1);
  expect(await stockOf(slug)).toBe(2);
  await signIn(page, owner);
  await expect(page).toHaveURL(/\/en\/admin$/);
  await page.goto(`/en/admin/orders/${number}`);
  await main(page).getByText(t('Admin.order.cancel'), { exact: true }).click();
  await page.getByLabel(t('Admin.order.reason')).fill('The customer asked to cancel.');
  await page.getByRole('button', { name: t('Admin.order.confirmCancel') }).click();
  await expect(page).toHaveURL(/done=cancelled/);
  await expect(main(page).getByRole('status')).toHaveText(t('Admin.order.done.cancelled'));
  expect(await stockOf(slug)).toBe(3);
});

test('the owner sees what shoppers searched for and did not find', async ({ page }) => {
  const term = normalizeForSearch(`nosuchthing${randomUUID().replace(/[^a-f]/g, '').slice(0, 6)}`); // as counted
  await page.goto(`/en/search?q=${term}`);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText(t('SearchPage.noResults', { query: term }));
  await signIn(page, owner);
  // Counted just after the search page was sent: look again until it is there.
  await expect(async () => {
    await page.goto('/en/admin/searches');
    await expect(main(page).getByRole('region', { name: t('Admin.searches.notFound') }).getByRole('cell', { name: term })).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
  await expectNoSidewaysScroll(page);
});

test('staff work on orders but are refused the owner’s pages', async ({ page }) => {
  const staff = await createAdmin('staff');
  await signIn(page, staff);
  await expect(page).toHaveURL(/\/en\/admin$/);
  // The menu leaves out what staff can't open (counted closed or open).
  await expect(page.getByRole('link', { name: t('Admin.nav.audit'), exact: true, includeHidden: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: t('Admin.nav.orders'), exact: true, includeHidden: true })).toHaveCount(1);
  for (const path of ['/en/admin/products/new', '/en/admin/zones', '/en/admin/slot-templates', '/en/admin/audit', '/en/admin/users', '/en/admin/searches']) {
    await page.goto(path);
    await expect(page, path).toHaveURL(/\/en\/admin\?denied=1$/);
    await expect(main(page).getByRole('alert')).toHaveText(t('Admin.dashboard.denied'));
  }
  await page.goto('/en/admin/orders');
  await expect(main(page).getByRole('heading', { name: t('Admin.orders.title') })).toBeVisible();
});

test('admin pages need a session, are not indexed, and sign-in locks after 5 wrong passwords', async ({ page }) => {
  await page.goto('/en/admin/orders');
  await expect(page).toHaveURL(/\/en\/admin\/login/);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);

  const admin = await createAdmin('staff');
  const wrong = { ...admin, password: `${admin.password}-wrong` };
  for (let attempt = 1; attempt <= 5; attempt++) {
    await signIn(page, wrong);
    await expect(main(page).getByRole('alert')).toHaveText(t('Admin.login.refused'));
  }
  // Locked: even the right password is refused for now.
  await signIn(page, admin);
  await expect(main(page).getByRole('alert')).toHaveText(new RegExp(`^${escape(t('Admin.login.refused'))}$`));
  await expect(page).toHaveURL(/\/en\/admin\/login/);
});
