import { expect, type Page, test } from '@playwright/test';
import amTour from '../content/tour.am.json';
import enTour from '../content/tour.en.json';
import omTour from '../content/tour.om.json';
import { CART_COOKIE } from '../src/lib/cart-cookie';
import { LOCALE_COOKIE, LOCALES } from '../src/lib/locale-choice';
import { visibleTour } from './checkout-helpers';
import { expectNoSidewaysScroll, messages, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, makeRoomInDeliveryTimes } from './test-database';

// The language gate and the guided ordering tour (Milestone 7, DESIGN.md §10).
// Every test starts as a first visit: no language chosen, no tour seen.

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ timeout: 180_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const tours = { am: amTour, om: omTour, en: enTour };
const dialog = (page: Page) => page.getByRole('dialog');
const caption = (page: Page) => dialog(page).locator('p[aria-live]');

/** Records every play() of a sound in the page (per page load). */
async function recordSound(page: Page) {
  await page.addInitScript(() => {
    const played: string[] = [];
    (window as unknown as { played: string[] }).played = played;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      played.push(new URL(this.src).pathname);
      return play.call(this);
    };
  });
}
const played = (page: Page) => page.evaluate(() => (window as unknown as { played: string[] }).played);

/** Any request that could change something: a form, the cart, an order. */
function recordChanges(page: Page) {
  const changes: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.method() !== 'HEAD') changes.push(`${request.method()} ${request.url()}`);
  });
  return changes;
}

for (const locale of LOCALES) {
  const t = translator(locale);
  const tour = tours[locale];

  test(`${locale}: the gate, the welcome, the whole tour, then skip and replay, without placing an order`, async ({ page, context }) => {
    const changes = recordChanges(page);
    await recordSound(page);

    // The gate: the prompt in all three languages, each marked with its language.
    await page.goto('/');
    await expect(page).toHaveURL(/\/$/);
    for (const language of LOCALES) {
      await expect(page.locator(`h1 [lang="${language}"]`)).toHaveText(messages[language].Gate.prompt);
      await expect(page.getByRole('link', { name: messages[language].LanguageNames[language], exact: true })).toHaveAttribute('lang', language);
    }
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page)).toEqual([]);
    expect(await played(page), 'no sound before a tap').toEqual([]);

    // The tap chooses, plays the welcome (with its caption) and offers the tour.
    await page.getByRole('link', { name: messages[locale].LanguageNames[locale], exact: true }).click();
    await expect(page.getByText(tour.welcome.caption)).toBeVisible();
    expect(await played(page)).toEqual([`/audio/${locale}/welcome.mp3`]);
    expect((await context.cookies()).find((cookie) => cookie.name === LOCALE_COOKIE)?.value).toBe(locale);
    await page.getByRole('button', { name: t('Tour.yes') }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}$`));
    await expect(page.locator('html')).toHaveAttribute('lang', locale);

    // Every step, on its own page, highlighted, with its caption and progress.
    for (const [i, step] of tour.steps.entries()) {
      await expect(caption(page)).toHaveText(step.caption, { timeout: 30_000 });
      await expect(dialog(page)).toContainText(t('Tour.progress', { step: i + 1, total: tour.steps.length }));
      await expect(page.locator('[data-tour-highlight]'), step.id).toBeVisible();
      if (step.id === 'add-to-cart') {
        // Tapping the highlighted Add only explains it.
        await visibleTour(page, 'add-to-cart').first().click();
        await expect(dialog(page).getByRole('status')).toHaveText(step.actionHint!);
      }
      await expectNoSidewaysScroll(page);
      await dialog(page)
        .getByRole('button', { name: i === tour.steps.length - 1 ? t('Tour.finish') : t('Tour.next'), exact: true })
        .click();
    }
    await expect(caption(page)).toHaveText(tour.finish.caption);
    await dialog(page).getByRole('button', { name: t('Tour.finish') }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Replay from the footer, then skip.
    await page.getByRole('contentinfo').getByRole('link', { name: t('Footer.tour') }).click();
    await expect(caption(page)).toHaveText(tour.steps[0].caption, { timeout: 30_000 });
    await dialog(page).getByRole('button', { name: t('Tour.next'), exact: true }).click();
    await expect(caption(page)).toHaveText(tour.steps[1].caption, { timeout: 30_000 });
    await dialog(page).getByRole('button', { name: t('Tour.skip'), exact: true }).click();
    await expect(dialog(page)).toHaveCount(0);

    // Replay from the help menu.
    await page.getByRole('banner').getByText(t('Help.menu'), { exact: true }).click();
    await page.getByRole('banner').getByRole('link', { name: t('Help.tour') }).click();
    await expect(caption(page)).toHaveText(tour.steps[0].caption, { timeout: 30_000 });

    // The tour placed no order and touched no cart.
    expect(changes).toEqual([]);
    expect((await context.cookies()).find((cookie) => cookie.name === CART_COOKIE)).toBeUndefined();
  });
}

test('the bare address is the gate for search engines, with each language as an alternate', async ({ page }) => {
  await page.goto('/');
  for (const locale of LOCALES) {
    await expect(page.locator(`link[rel="alternate"][hreflang="${locale}"]`)).toHaveAttribute('href', new RegExp(`/${locale}$`));
  }
  await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveCount(1);
});

test('someone who chose skips the gate, and deep links never show it', async ({ page, context, baseURL }) => {
  // Deep links open in their own language, and don't count as a choice.
  await page.goto('/om/products/red-onions-1kg');
  await expect(page.locator('html')).toHaveAttribute('lang', 'om');
  await page.goto('/am/t/made-up.link');
  await expect(page).toHaveURL(/\/am\/orders\/link\/invalid$/);
  expect((await context.cookies()).find((cookie) => cookie.name === LOCALE_COOKIE)).toBeUndefined();
  await page.goto('/');
  await expect(page).toHaveURL(/\/$/);

  // A returning visitor goes straight to their language.
  await context.addCookies([{ name: LOCALE_COOKIE, value: 'om', url: baseURL! }]);
  await page.goto('/');
  await expect(page).toHaveURL(/\/om$/);

  // The header's language menu changes the choice.
  await page.locator('summary[aria-label]').click();
  await page.getByRole('link', { name: 'English', exact: true }).click();
  await expect(page).toHaveURL(/\/en$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/en$/);

  // A cleared cookie is put back from the stored copy.
  await context.clearCookies();
  await page.goto('/');
  await expect(page).toHaveURL(/\/en$/);
});

test.describe('before the JavaScript loads', () => {
  test.use({ javaScriptEnabled: false });

  test('the gate links work and remember the choice', async ({ page, context }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'አማርኛ', exact: true }).click();
    await expect(page).toHaveURL(/\/am\?welcome=1$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'am');
    expect((await context.cookies()).find((cookie) => cookie.name === LOCALE_COOKIE)?.value).toBe('am');
    await page.goto('/');
    await expect(page).toHaveURL(/\/am$/);
  });
});

test('no sound without a tap; a reload resumes the step, muted stays muted, a tap elsewhere pauses', async ({ page, context, baseURL }) => {
  const t = translator('en');
  await context.addCookies([{ name: LOCALE_COOKIE, value: 'en', url: baseURL! }]);
  await recordSound(page);
  // A typed or shared address with ?tour=1 is not a tap: captions, but no sound.
  await page.goto('/en?tour=1');
  await expect(caption(page)).toHaveText(enTour.steps[0].caption, { timeout: 30_000 });
  await expect(page).toHaveURL(/\/en$/);
  expect(await played(page)).toEqual([]);

  // A tap on Next: the next step speaks, if it has a sound (the delivery promise and filters steps have none yet).
  const add = enTour.steps.findIndex((step) => step.id === 'add-to-cart');
  await dialog(page).getByRole('button', { name: t('Tour.next'), exact: true }).click();
  await expect(caption(page)).toHaveText(enTour.steps[1].caption, { timeout: 30_000 });
  await expect(dialog(page).getByRole('button', { name: t('Tour.play') })).toHaveCount(0);
  for (let i = 2; i <= add; i++) {
    await dialog(page).getByRole('button', { name: t('Tour.next'), exact: true }).click();
    await expect(caption(page)).toHaveText(enTour.steps[i].caption, { timeout: 30_000 });
  }
  expect(await played(page)).toEqual(['/audio/en/add-to-cart.mp3']);
  await dialog(page).getByRole('button', { name: t('Tour.mute') }).click();
  await expect(dialog(page).getByRole('button', { name: t('Tour.unmute') })).toHaveAttribute('aria-pressed', 'true');

  // A reload resumes the same step on the same page, silently, still muted.
  const url = page.url();
  await page.reload();
  await expect(caption(page)).toHaveText(enTour.steps[add].caption, { timeout: 30_000 });
  expect(page.url()).toBe(url);
  expect(await played(page)).toEqual([]);
  await expect(dialog(page).getByRole('button', { name: t('Tour.unmute') })).toBeVisible();

  // A tap elsewhere pauses; Resume brings the step back.
  await page.getByRole('heading', { level: 1 }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.getByRole('button', { name: t('Tour.resume') }).click();
  await expect(caption(page)).toHaveText(enTour.steps[add].caption);
  await dialog(page).getByRole('button', { name: t('Tour.next'), exact: true }).click();
  await expect(caption(page)).toHaveText(enTour.steps[add + 1].caption);
  expect(await played(page)).not.toContain('/audio/en/cart.mp3');
});

test('missing sound files and missing elements leave the captions, without errors', async ({ page, context, baseURL }) => {
  const t = translator('en');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/audio/**', (route) => route.abort());
  await context.addCookies([{ name: LOCALE_COOKIE, value: 'en', url: baseURL! }]);
  // The "Add" step, opened on a page without products (as with an empty catalog).
  await page.goto('/en/orders');
  await page.evaluate(() =>
    localStorage.setItem('alizon.tour.v1', JSON.stringify({ status: 'running', step: 3, muted: false, cartOffered: true, pages: { 3: '/en/orders' } })),
  );
  await page.reload();
  expect(enTour.steps[3].id).toBe('add-to-cart');
  await expect(caption(page)).toHaveText(enTour.steps[3].caption, { timeout: 30_000 });
  await expect(dialog(page)).toContainText(t('Tour.missing'), { timeout: 30_000 });
  await expect(page.locator('[data-tour-highlight]')).toHaveCount(0);
  await dialog(page).getByRole('button', { name: t('Tour.play') }).click();
  await dialog(page).getByRole('button', { name: t('Tour.next'), exact: true }).click();
  await expect(caption(page)).toHaveText(enTour.steps[4].caption);
  await expect(page.locator('[data-tour-highlight]')).toBeVisible();
  expect(errors).toEqual([]);
});

test('the first visit to the cart offers the tour, once', async ({ page, context, baseURL }) => {
  const t = translator('am');
  await context.addCookies([{ name: LOCALE_COOKIE, value: 'am', url: baseURL! }]);
  await page.goto('/am/cart');
  await expect(dialog(page).getByRole('heading', { name: t('Tour.offer') })).toBeVisible({ timeout: 30_000 });
  await dialog(page).getByRole('button', { name: t('Tour.skip'), exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(dialog(page)).toHaveCount(0);
});
