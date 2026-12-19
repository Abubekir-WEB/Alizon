import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { expectNoSidewaysScroll, translator } from './helpers';
import { closeTestDatabase, createAdmin, type TestAdmin } from './test-database';

// Seasonal banners in the admin (step 2): staff draft one with times on the
// Addis Ababa clock (both calendars shown), a refused save keeps what was
// typed, staff can't approve, the owner approves, and the pages fit a phone in
// every language.

test.describe.configure({ mode: 'serial', timeout: 180_000 });
test.afterAll(closeTestDatabase);

const t = translator('en');
let bannerPath: string;
const title = `E2E new year ${randomUUID().slice(0, 8)}`;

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

test('staff draft a banner; a refused save keeps what was typed; staff cannot approve', async ({ page }) => {
  await signIn(page, await createAdmin('staff'));
  await page.goto('/en/admin/banners');
  await page.getByRole('link', { name: t('Admin.banners.add') }).click();
  await expect(page.getByRole('heading', { name: t('Admin.banners.newTitle') })).toBeVisible();

  await page.locator('[name=occasion]').selectOption('enkutatash');
  await page.locator('[name=startsAt]').fill('2027-09-12T06:00');
  // The Ethiopian date follows the field as it changes.
  await expect(page.locator('#banner-startsAt-calendars')).toContainText('Meskerem 1, 2020');
  await page.locator('[name=endsAt]').fill('2027-09-11T00:00');
  await page.locator('[name=titleEn]').fill(title);
  await submit(page, t('Admin.banners.form.create'));

  await expect(page.getByText(t('Admin.problems.end_not_after_start'))).toBeVisible();
  await expect(page.locator('[name=titleEn]')).toHaveValue(title);
  await page.locator('[name=endsAt]').fill('2027-09-19T00:00');
  await submit(page, t('Admin.banners.form.create'));

  await expect(page.getByText(t('Admin.banners.done.created'))).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole('button', { name: t('Admin.banners.approve') })).toHaveCount(0);
  bannerPath = new URL(page.url()).pathname.replace(/^\/en/, '');

  await page.goto('/en/admin/banners');
  await expect(page.getByRole('link', { name: title })).toBeVisible();
});

test('the owner approves it; the banner pages fit a phone in am, om and en', async ({ page }) => {
  await signIn(page, await createAdmin('owner'));
  await page.goto(`/en${bannerPath}`);
  await submit(page, t('Admin.banners.approve'));
  await expect(page.getByText(t('Admin.banners.done.approve'))).toBeVisible();
  await expect(page.getByText(t('Admin.banners.status.scheduled'), { exact: true }).first()).toBeVisible();

  for (const locale of ['am', 'om', 'en'] as const) {
    for (const path of ['/admin/banners', bannerPath, '/admin/banners/new']) {
      await page.goto(`/${locale}${path}`);
      await expectNoSidewaysScroll(page);
      await page.screenshot({ path: `test-results/banners/${locale}${path.replaceAll('/', '-')}.png`, fullPage: true });
    }
  }
});
