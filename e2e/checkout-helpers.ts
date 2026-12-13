import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test';
import type { Locale } from 'next-intl';
import { SEED_PRODUCTS, SEED_ZONES, type SeedProduct, type SeedZone } from '../src/db/seed/data';
import { CART_COOKIE, DELIVERY_ZONE_COOKIE } from '../src/lib/cart-cookie';
import { formatEtb } from '../src/lib/money';
import { translator } from './helpers';
import { productIds, zoneIds } from './test-database';

// Shared by the checkout and delivery specs.

export function sample(slug: string): SeedProduct {
  const found = SEED_PRODUCTS.find((product) => product.slug === slug);
  if (!found) throw new Error(`No sample product "${slug}"`);
  return found;
}

export function sampleZone(slug: string): SeedZone {
  const found = SEED_ZONES.find((zone) => zone.slug === slug);
  if (!found) throw new Error(`No sample delivery area "${slug}"`);
  return found;
}

export type Details = { name: string; phone: string; address: string; landmark: string; notes?: string };

// Test data typed by the shopper, in each language's script.
export const DETAILS: Record<Locale, Details> = {
  am: { name: 'አበበ ከበደ', phone: '0911 000 101', address: 'ሄርማታ፣ ከክሊኒኩ ጀርባ', landmark: 'አረንጓዴ በር' },
  om: { name: 'Caalaa Tolaa', phone: '0711 000 102', address: 'Hermataa, duuba kilinikaa', landmark: 'Karra magariisa' },
  en: {
    name: 'Test Shopper',
    phone: '0911 000 103',
    address: 'Hermata, behind the clinic',
    landmark: 'Green gate',
    notes: 'Please call before you come.',
  },
};

export const placedUrl = (locale: Locale) => new RegExp(`/${locale}/orders/[0-9A-Z]{8}\\?placed=1$`);
// Next.js keeps visited pages in the document, hidden (React Activity). Role
// locators skip hidden copies; CSS locators need the `visible` filter.
export const main = (page: Page) => page.getByRole('main');
export const visibleTour = (page: Page, name: string) => page.locator(`[data-tour="${name}"]`).filter({ visible: true });
/** An amount as the page shows it (computed from santim, never parsed from the page). */
export const amount = (page: Page, santim: number) => main(page).getByText(formatEtb(santim), { exact: true }).first();
/** The delivery time with this ID in the checkout's time picker. */
export const timeChoice = (page: Page, slotId: number) =>
  main(page).locator(`input[name="slotId"][value="${slotId}"]`).filter({ visible: true });

/** Waits until React has hydrated the element, so a tap runs its JavaScript, not a plain form post. */
export async function hydrated(locator: Locator): Promise<Locator> {
  await expect
    .poll(() => locator.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps'))))
    .toBe(true);
  return locator;
}

/**
 * Puts a cart and a delivery area in the browser's cookies, as earlier visits
 * would have, for tests about a later step. The cart replaces any cart there.
 */
export async function setShopper(
  context: BrowserContext,
  baseURL: string,
  { cart, zone }: { cart?: [SeedProduct, number][]; zone?: string },
): Promise<void> {
  const cookies: { name: string; value: string; url: string }[] = [];
  if (cart) {
    const ids = await productIds(cart.map(([product]) => product.slug));
    const lines = cart.map(([product, quantity]) => `${ids[product.slug]}x${quantity}`);
    cookies.push({ name: CART_COOKIE, value: ['v1', ...lines].join('.'), url: baseURL });
  }
  if (zone) {
    const ids = await zoneIds([zone]);
    cookies.push({ name: DELIVERY_ZONE_COOKIE, value: String(ids[zone]), url: baseURL });
  }
  await context.addCookies(cookies);
}

export type PayMethod = 'chapa' | 'bank_transfer' | 'cash_on_delivery';

/** Chooses how to pay on the checkout page (the first method offered is chosen already). */
export async function choosePayment(page: Page, locale: Locale, method: PayMethod): Promise<void> {
  const t = translator(locale);
  await main(page).getByRole('radio', { name: t(`Checkout.payment.methods.${method}.title`) }).check();
}

/** Fills the checkout form. Orders in the tests pay by bank transfer unless a test says otherwise. */
export async function fillCheckout(page: Page, locale: Locale, details: Details, method: PayMethod = 'bank_transfer') {
  const t = translator(locale);
  await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }));
  await page.getByLabel(t('Checkout.fields.name.label'), { exact: true }).fill(details.name);
  await page.getByLabel(t('Checkout.fields.phone.label'), { exact: true }).fill(details.phone);
  await page.getByLabel(t('Checkout.fields.address.label'), { exact: true }).fill(details.address);
  await page.getByLabel(t('Checkout.fields.landmark.label'), { exact: true }).fill(details.landmark);
  if (details.notes) await page.getByLabel(t('Checkout.fields.notes.label')).fill(details.notes);
  await choosePayment(page, locale, method);
}

/** Chooses the first delivery time on the checkout page; returns its time as shown ("Morning 3:00–5:00 (9–11 AM)"). */
export async function chooseFirstTime(page: Page): Promise<string> {
  // Among the times only: while they load, the first radio on the page is a payment method.
  const time = visibleTour(page, 'delivery-slot').getByRole('radio').first();
  await time.check();
  return timeText(time);
}

/** A delivery time's label without its note: the label shows the time, then on its own line "Only 2 places left". */
export async function timeText(time: Locator): Promise<string> {
  const label = await time.locator('xpath=ancestor::label[1]').innerText();
  return label.split('\n')[0].trim();
}

/** Places an order from the current cart, for the delivery area already chosen; returns its number. */
export async function placeOrder(
  page: Page,
  locale: Locale,
  details: Details,
  method: PayMethod = 'bank_transfer',
): Promise<string> {
  const t = translator(locale);
  await page.goto(`/${locale}/checkout`);
  await fillCheckout(page, locale, details, method);
  await chooseFirstTime(page);
  await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
  await expect(page).toHaveURL(placedUrl(locale), { timeout: 20_000 });
  return new URL(page.url()).pathname.split('/').pop()!;
}
