import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page, test } from '@playwright/test';
import type { Locale } from 'next-intl';
import { main, timeChoice } from './checkout-helpers';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { makeRoomInDeliveryTimes } from './test-database';
import { E2E_GEMINI_KEY, E2E_GEMINI_URL } from './test-settings.mts';

// The shopping helper (Milestone 8) against the Gemini stand-in
// (e2e/mock-gemini.mts): Chrome's fake microphone records a tone, and the
// stand-in "hears" the words each test sets. Amharic and English by voice,
// Afaan Oromoo typed (Gemini lists no Oromoo speech).

test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});
test.beforeAll(makeRoomInDeliveryTimes);

const LANGUAGE: Record<string, string> = { am: 'am-ET', en: 'en-US' };
const WORDS: Record<Locale, { rice: string; add: string; delivery: string }> = {
  am: { rice: 'ሩዝ አሳየኝ', add: '2 ኪሎ ሩዝ ጨምርልኝ', delivery: 'የማድረሻ ሰዓት' },
  om: { rice: 'Ruuzii na agarsiisi', add: 'Ruuzii 2 naaf dabali', delivery: 'Yeroo geejjibaa' },
  en: { rice: 'show me rice', add: 'add 2 kilos of rice', delivery: 'delivery times' },
};
const RICE: Record<Locale, string> = { am: 'ሩዝ', om: 'Ruuzii', en: 'Rice' };
const AREA: Record<Locale, string> = { am: 'የጅማ መሀል ከተማ', om: 'Giddugala Jimmaa', en: 'Jimma centre' };

async function hears(locale: Locale, words: string[]) {
  await fetch(`${E2E_GEMINI_URL}/control/say`, { method: 'POST', body: JSON.stringify({ language: LANGUAGE[locale], words }) });
}

async function openHelper(page: Page, locale: Locale) {
  const t = translator(locale);
  await page.goto(`/${locale}`);
  await page.getByRole('banner').getByRole('link', { name: t('Voice.talk') }).click();
  const dialog = page.getByRole('dialog', { name: t('Voice.title') });
  await expect(dialog).toBeVisible();
  return dialog;
}

for (const locale of ['am', 'en'] as const) {
  test(`${locale}: rice, add, confirm, a delivery time and checkout, by voice`, async ({ page }) => {
    const t = translator(locale);
    const say = WORDS[locale];
    await hears(locale, [say.rice, say.add, say.delivery]);
    const dialog = await openHelper(page, locale);

    // The microphone is explained before it is asked for.
    await expect(dialog.getByText(t('Voice.micExplain'))).toBeVisible();
    const talk = async (start: string) => {
      await dialog.getByRole('button', { name: start, exact: true }).click();
      await dialog.getByRole('button', { name: t('Voice.stop') }).click();
    };

    await talk(t('Voice.start'));
    await expect(dialog.getByText(say.rice)).toBeVisible();
    await expect(dialog.getByRole('link', { name: new RegExp(RICE[locale]) }).first()).toBeVisible();

    await talk(t('Voice.tapToTalk'));
    // Asked in the captions and on the Yes/No card.
    await expect(dialog.getByText(t('Voice.confirm.add', { quantity: 2, name: RICE[locale], price: 'ETB 300.00' }), { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: t('Voice.yes') }).click();
    await expect(page.getByRole('banner').getByRole('link', { name: new RegExp(t('Header.cart')) })).toContainText('2');

    await talk(t('Voice.tapToTalk'));
    await dialog.getByRole('button', { name: new RegExp(AREA[locale]) }).click();
    const firstTime = dialog.getByRole('group', { name: t('Voice.chooseTime') }).getByRole('button').first();
    await firstTime.click();
    await dialog.getByRole('button', { name: t('Voice.goToCheckout') }).click();
    await dialog.getByRole('button', { name: t('Voice.yes') }).click();

    // Handed to the checkout form with the time ticked; no order is placed by the helper.
    await expect(page).toHaveURL(new RegExp(`/${locale}/checkout\\?slot=(\\d+)`));
    const slot = Number(new URL(page.url()).searchParams.get('slot'));
    await expect(timeChoice(page, slot)).toBeChecked();
    await expect(main(page).getByRole('button', { name: t('Checkout.placeOrder') })).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
}

test('om: typed questions, Oromoo replies and no microphone', async ({ page }) => {
  const t = translator('om');
  const dialog = await openHelper(page, 'om');
  await expect(dialog.getByText(t('Voice.typeOnly'))).toBeVisible();
  await expect(dialog.getByRole('button', { name: t('Voice.start') })).toHaveCount(0);

  const ask = async (words: string) => {
    await dialog.getByRole('textbox', { name: t('Voice.typeLabel') }).fill(words);
    await dialog.getByRole('button', { name: t('Voice.send') }).click();
  };
  await ask(WORDS.om.rice);
  await expect(dialog.getByText('Kunoo kan argadhe.')).toBeVisible();
  await ask(WORDS.om.add);
  await dialog.getByRole('button', { name: t('Voice.yes') }).click();
  await ask(WORDS.om.delivery);
  await dialog.getByRole('button', { name: new RegExp(AREA.om) }).click();
  await dialog.getByRole('group', { name: t('Voice.chooseTime') }).getByRole('button').first().click();
  await dialog.getByRole('button', { name: t('Voice.goToCheckout') }).click();
  await dialog.getByRole('button', { name: t('Voice.yes') }).click();
  await expect(page).toHaveURL(/\/om\/checkout\?slot=\d+/);
});

test('en: type instead, at 390x844 with large enough buttons', async ({ page }) => {
  const t = translator('en');
  const dialog = await openHelper(page, 'en');
  await dialog.getByRole('button', { name: t('Voice.typeInstead') }).click();
  await dialog.getByRole('textbox', { name: t('Voice.typeLabel') }).fill('show me rice');
  await dialog.getByRole('button', { name: t('Voice.send') }).click();
  await expect(dialog.getByRole('link', { name: /Rice/ }).first()).toBeVisible();
  await expectNoSidewaysScroll(page);
  const small = (await smallTapTargets(page)).filter((target) => !/Alizon/.test(target));
  expect(small).toEqual([]);
  await dialog.getByRole('button', { name: t('Voice.close') }).click();
  await expect(dialog).toBeHidden();
});

test('en: a blocked microphone says so and offers typing', async ({ page }) => {
  const t = translator('en');
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
  });
  const dialog = await openHelper(page, 'en');
  await dialog.getByRole('button', { name: t('Voice.start') }).click();
  await expect(dialog.getByRole('alert')).toHaveText(t('Voice.errors.denied'));
  await expect(dialog.getByRole('textbox', { name: t('Voice.typeLabel') })).toBeVisible();
});

test('am: Google busy (429) shows the message and the text box', async ({ page }) => {
  const t = translator('am');
  await page.route('**/api/voice/stt', (route) =>
    route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'busy', reply: t('Voice.errors.busy') }) }),
  );
  const dialog = await openHelper(page, 'am');
  await dialog.getByRole('button', { name: t('Voice.start') }).click();
  await dialog.getByRole('button', { name: t('Voice.stop') }).click();
  await expect(dialog.getByRole('alert')).toHaveText(t('Voice.errors.busy'));
  await expect(dialog.getByRole('textbox', { name: t('Voice.typeLabel') })).toBeVisible();
});

test('en: voice off for today offers search instead', async ({ page }) => {
  const t = translator('en');
  await page.route('**/api/voice/status?**', async (route) => {
    const response = await route.fetch();
    route.fulfill({ response, json: { ...(await response.json()), on: false, reason: 'budget' } });
  });
  const dialog = await openHelper(page, 'en');
  await expect(dialog.getByRole('alert')).toContainText(t('Voice.errors.budget'));
  await dialog.getByRole('link', { name: t('Voice.searchInstead') }).click();
  await expect(page).toHaveURL(/\/en\/search/);
});

test('without JavaScript, Talk is a link to search', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/en');
  await page.getByRole('banner').getByRole('link', { name: translator('en')('Voice.talk') }).click();
  await expect(page).toHaveURL(/\/en\/search/);
  await context.close();
});

test('the privacy page explains voice in every language', async ({ page }) => {
  for (const locale of ['am', 'om', 'en'] as const) {
    const t = translator(locale);
    await page.goto(`/${locale}/privacy`);
    await expect(page.getByRole('heading', { name: t('Privacy.voiceTitle') })).toBeVisible();
    await expect(page.getByText(t('Privacy.voiceFreeTier'))).toBeVisible();
    await expectNoSidewaysScroll(page);
  }
});

test('no Gemini key or address reaches the browser', () => {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (/\.(js|css|html|json)$/.test(entry.name)) files.push(join(dir, entry.name));
    }
  };
  walk('.next/static');
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const secret of [E2E_GEMINI_KEY, 'GEMINI_API_KEY', 'x-goog-api-key', 'generativelanguage']) {
      expect(text.includes(secret), `${secret} in ${file}`).toBe(false);
    }
  }
});
