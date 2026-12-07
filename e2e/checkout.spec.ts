import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Locale } from 'next-intl';
import { SEED_PRODUCTS, type SeedProduct } from '../src/db/seed/data';
import { routing } from '../src/i18n/routing';
import { CART_COOKIE } from '../src/lib/cart-cookie';
import { formatEtb } from '../src/lib/money';
import { formatOrderNumber } from '../src/lib/order-number';
import { expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, productIds, setPrice } from './test-database';
import { E2E_DELIVERY_FEE_SANTIM as FEE } from './test-settings.mts';

// Cart and guest checkout (Milestone 2) on the production build, against the
// test database. Orders use products whose stock is not counted, so tests can
// run in parallel and run again without a new seed.

test.describe.configure({ timeout: 60_000 });
test.afterAll(closeTestDatabase);

function sample(slug: string): SeedProduct {
  const found = SEED_PRODUCTS.find((product) => product.slug === slug);
  if (!found) throw new Error(`No sample product "${slug}"`);
  return found;
}

// Stock not counted.
const onions = sample('red-onions-1kg');
const tomatoes = sample('tomatoes-1kg');
// Each used by one test below that never orders it.
const oil5l = sample('sunflower-oil-5l'); // 8 in stock
const greenCoffee = sample('jimma-coffee-green-1kg'); // out of stock
// Only the price-change test uses it (stock not counted).
const salt = sample('salt-1kg');

type Details = { name: string; phone: string; address: string; landmark: string; notes?: string };

// Test data typed by the shopper, in each language's script.
const DETAILS: Record<Locale, Details> = {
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

const placedUrl = (locale: Locale) => new RegExp(`/${locale}/orders/[0-9A-Z]{8}\\?placed=1$`);
// Next.js keeps visited pages in the document, hidden (React Activity). Role
// locators skip hidden copies; CSS locators keep the visible one.
const main = (page: Page) => page.getByRole('main');
const visibleTour = (page: Page, name: string) => page.locator(`[data-tour="${name}"]`).filter({ visible: true });
/** An amount as the page shows it (computed from santim, never parsed from the page). */
const amount = (page: Page, santim: number) => main(page).getByText(formatEtb(santim), { exact: true }).first();

/** Waits until React has hydrated the element, so a tap runs its JavaScript, not a plain form post. */
async function hydrated(locator: Locator): Promise<Locator> {
  await expect
    .poll(() => locator.evaluate((element) => Object.keys(element).some((key) => key.startsWith('__reactProps'))))
    .toBe(true);
  return locator;
}

/** The answer under a product card's "Add" button. */
function cardStatus(page: Page, locale: Locale, product: SeedProduct) {
  return main(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: product.names[locale], exact: true }) })
    .getByRole('status');
}

/** "Add" on a product card (vegetables page open), then the cart holds `count` of it. */
async function addFromCard(page: Page, locale: Locale, product: SeedProduct, count: number) {
  const t = translator(locale);
  const button = main(page).getByRole('button', { name: t('AddToCart.addName', { name: product.names[locale] }) });
  await (await hydrated(button)).click();
  await expect(cardStatus(page, locale, product)).toHaveText(t('CartFeedback.inCart', { count }));
}

async function fillCheckout(page: Page, locale: Locale, details: Details) {
  const t = translator(locale);
  await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }));
  await page.getByLabel(t('Checkout.fields.name.label'), { exact: true }).fill(details.name);
  await page.getByLabel(t('Checkout.fields.phone.label'), { exact: true }).fill(details.phone);
  await page.getByLabel(t('Checkout.fields.address.label'), { exact: true }).fill(details.address);
  await page.getByLabel(t('Checkout.fields.landmark.label'), { exact: true }).fill(details.landmark);
  if (details.notes) await page.getByLabel(t('Checkout.fields.notes.label')).fill(details.notes);
}

/** Places an order from the current cart; returns its number. */
async function placeOrder(page: Page, locale: Locale, details: Details): Promise<string> {
  const t = translator(locale);
  await page.goto(`/${locale}/checkout`);
  await fillCheckout(page, locale, details);
  await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
  await expect(page).toHaveURL(placedUrl(locale), { timeout: 20_000 });
  return new URL(page.url()).pathname.split('/').pop()!;
}

for (const locale of routing.locales) {
  test.describe(locale, () => {
    const t = translator(locale);
    const details = DETAILS[locale];

    test('add to cart, change the cart and place an order', async ({ page }) => {
      const cartButton = visibleTour(page, 'cart');

      // A product card's "Add": one pack, the answer under the button, the count in the header.
      await page.goto(`/${locale}/categories/vegetables`);
      await addFromCard(page, locale, onions, 1);
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 1 }));

      // The product page's bar: quantity stepper (enabled once React runs) and "Add to cart".
      await page.goto(`/${locale}/products/${tomatoes.slug}`);
      await page.getByRole('button', { name: t('AddToCart.increase'), exact: true }).click();
      await expect(page.getByRole('spinbutton', { name: t('AddToCart.quantity') })).toHaveValue('2');
      await page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }).click();
      await expect(page.getByRole('status').filter({ hasText: t('CartFeedback.inCart', { count: 2 }) })).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 3 }));
      await expectNoSidewaysScroll(page);

      // The cart, priced by the server: one more onion, then no tomatoes.
      await page.getByRole('link', { name: t('AddToCart.viewCart') }).click();
      await expect(page).toHaveURL(`/${locale}/cart`);
      await expect(visibleTour(page, 'cart-page')).toBeVisible();
      await expect(main(page).getByText(t('Cart.itemCount', { count: 3 }))).toBeVisible();
      await expect(amount(page, onions.priceSantim + 2 * tomatoes.priceSantim + FEE)).toBeVisible();
      const moreOnions = main(page).getByRole('button', { name: t('Cart.increase', { name: onions.names[locale] }) });
      await (await hydrated(moreOnions)).click();
      await expect(amount(page, 2 * onions.priceSantim + 2 * tomatoes.priceSantim + FEE)).toBeVisible();

      // Remove leaves "Undo" in the line's place, and the focus moves there.
      const removeTomatoes = main(page).getByRole('button', {
        name: t('Cart.removeName', { name: tomatoes.names[locale] }),
      });
      const undo = main(page).getByRole('button', { name: t('Cart.undo'), exact: true });
      await removeTomatoes.click();
      await expect(main(page).getByText(t('Cart.removed', { name: tomatoes.names[locale] }))).toBeVisible();
      await expect(undo).toBeFocused();
      await expect(removeTomatoes).toHaveCount(0);
      const orderTotal = 2 * onions.priceSantim + FEE;
      await expect(amount(page, orderTotal)).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 2 }));
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'cart with Undo').toEqual([]);

      // Undo puts the line back where it was, with its quantity; then it goes again.
      await undo.click();
      await expect(removeTomatoes).toBeFocused();
      await expect(main(page).getByRole('listitem').nth(1)).toContainText(tomatoes.names[locale]);
      await expect(amount(page, 2 * onions.priceSantim + 2 * tomatoes.priceSantim + FEE)).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 4 }));
      await removeTomatoes.click();
      await expect(undo).toBeVisible();
      await expect(amount(page, orderTotal)).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 2 }));
      expect(await smallTapTargets(page), 'cart').toEqual([]);

      // Checkout as a guest.
      await page.getByRole('link', { name: t('Cart.checkout') }).click();
      await expect(page).toHaveURL(`/${locale}/checkout`);
      for (const name of ['checkout-form', 'address', 'delivery-slot']) {
        await expect(visibleTour(page, name), name).toBeVisible();
      }
      await expect(amount(page, orderTotal)).toBeVisible();
      await fillCheckout(page, locale, details);
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'checkout').toEqual([]);
      await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();

      // The order page, with what the server stored.
      await expect(page).toHaveURL(placedUrl(locale), { timeout: 20_000 });
      await expect(main(page).getByText(t('OrderPage.placedTitle'))).toBeVisible();
      await expect(main(page).getByText(t('OrderPage.placedText'))).toBeVisible();
      const number = formatOrderNumber(new URL(page.url()).pathname.split('/').pop()!);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        t.markup('OrderPage.heading', { number, nowrap: (chunks) => chunks }),
      );
      await expect(main(page).getByText(t('OrderPage.status.pending_payment'))).toBeVisible();
      await expect(
        main(page).getByText(t('OrderPage.lineQuantity', { count: 2, name: onions.names[locale] })),
      ).toBeVisible();
      await expect(main(page).getByText(formatEtb(orderTotal), { exact: true })).toBeVisible();
      await expect(main(page).getByText(details.name)).toBeVisible();
      await expect(main(page).getByText(details.address)).toBeVisible();
      await expect(cartButton).toHaveText(t('Header.cart'));
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'order').toEqual([]);

      // Back leads to the cart, now empty: the order page replaced checkout in the history.
      await page.goBack();
      await expect(page).toHaveURL(`/${locale}/cart`);
      await expect(main(page).getByText(t('Cart.empty'))).toBeVisible();
    });

    test('checkout explains missing and wrong details and keeps what was typed', async ({ page }) => {
      await page.goto(`/${locale}/categories/vegetables`);
      await addFromCard(page, locale, onions, 1);
      await page.goto(`/${locale}/checkout`);
      const placeOrderButton = await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }));
      const field = (name: 'name' | 'phone' | 'address' | 'landmark') =>
        page.getByLabel(t(`Checkout.fields.${name}.label`), { exact: true });
      // Mistakes the browser can see are shown without sending the form.
      const posts: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'POST') posts.push(request.url());
      });

      await placeOrderButton.click();
      await expect(main(page).getByText(t('Checkout.fixFields'))).toBeVisible();
      await expect(main(page).getByText(t('Checkout.errors.required'))).toHaveCount(4);
      for (const name of ['name', 'phone', 'address', 'landmark'] as const) {
        await expect(field(name), name).toHaveAttribute('aria-invalid', 'true');
      }
      await expect(field('name')).toBeFocused();

      await field('name').fill('A');
      await field('phone').fill('12345');
      await field('address').fill(details.address);
      await field('landmark').fill(details.landmark);
      await placeOrderButton.click();
      await expect(main(page).getByText(t('Checkout.errors.tooShort', { min: 2 }))).toBeVisible();
      await expect(main(page).getByText(t('Checkout.errors.phoneInvalid'))).toBeVisible();
      await expect(field('address')).toHaveValue(details.address);
      await expect(field('address')).not.toHaveAttribute('aria-invalid', 'true');
      await expect(field('name')).toBeFocused();
      await expectNoSidewaysScroll(page);
      expect(posts, 'checked in the browser').toEqual([]);

      // A fixed field loses its mark when the shopper leaves it.
      await field('name').fill(details.name);
      await field('phone').focus();
      await expect(field('name')).not.toHaveAttribute('aria-invalid', 'true');

      await field('phone').fill(details.phone);
      await placeOrderButton.click();
      await expect(page).toHaveURL(placedUrl(locale), { timeout: 20_000 });
    });
  });
}

test('the cart never holds more than the shop has', async ({ page }) => {
  const t = translator('en');
  await page.goto(`/en/products/${oil5l.slug}`);
  await hydrated(page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }));
  await page.getByRole('spinbutton', { name: t('AddToCart.quantity') }).fill('99');
  await page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: t('CartFeedback.onlyLeft', { count: 8 }) })).toBeVisible();

  await page.getByRole('link', { name: t('AddToCart.viewCart') }).click();
  await expect(main(page).getByText(t('Cart.issue.lastOnes', { count: 8 }))).toBeVisible();
  await expect(main(page).getByRole('button', { name: t('Cart.increase', { name: oil5l.names.en }) })).toBeDisabled();
});

test('a product that is out of stock cannot be added or ordered', async ({ page, context, baseURL }) => {
  const t = translator('en');
  await page.goto(`/en/products/${greenCoffee.slug}`);
  await expect(main(page).getByText(t('Catalog.outOfStock'))).toBeVisible();
  await expect(visibleTour(page, 'add-to-cart')).toHaveCount(0);

  // A cart from before it sold out: the cart says so, and checkout leaves it out.
  const ids = await productIds([greenCoffee.slug, onions.slug]);
  await context.addCookies([
    { name: CART_COOKIE, value: `v1.${ids[greenCoffee.slug]}x2.${ids[onions.slug]}x1`, url: baseURL! },
  ]);
  await page.goto('/en/cart');
  await expect(main(page).getByText(t('Cart.issue.outOfStock'))).toBeVisible();
  await expect(amount(page, onions.priceSantim + FEE)).toBeVisible();
  await page.getByRole('link', { name: t('Cart.checkout') }).click();
  await expect(main(page).getByText(t('Checkout.leftOut', { count: 1 }))).toBeVisible();
  await expect(amount(page, onions.priceSantim + FEE)).toBeVisible();
});

test('a price that changes during checkout is shown before the order is placed', async ({ page }) => {
  const t = translator('en');
  const newPrice = salt.priceSantim + 100;
  try {
    await page.goto(`/en/products/${salt.slug}`);
    await (await hydrated(page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }))).click();
    await expect(page.getByRole('status').filter({ hasText: t('CartFeedback.inCart', { count: 1 }) })).toBeVisible();
    await page.goto('/en/checkout');
    await fillCheckout(page, 'en', DETAILS.en);
    await setPrice(salt.slug, newPrice); // e.g. an admin changes it right now

    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(main(page).getByText(t('Checkout.changed.title'))).toBeVisible();
    await expect(
      main(page).getByText(
        t('Checkout.changed.price', {
          name: salt.names.en,
          before: formatEtb(salt.priceSantim),
          after: formatEtb(newPrice),
        }),
      ),
    ).toBeVisible();
    await expect(page).toHaveURL('/en/checkout');
    // The page shows the new total and keeps what was typed.
    await expect(amount(page, newPrice + FEE)).toBeVisible();
    await expect(page.getByLabel(t('Checkout.fields.name.label'), { exact: true })).toHaveValue(DETAILS.en.name);

    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await expect(main(page).getByText(formatEtb(newPrice + FEE), { exact: true })).toBeVisible();
  } finally {
    await setPrice(salt.slug, salt.priceSantim);
  }
});

test('the server ignores broken carts, edited pages and prices sent by the browser', async ({
  page,
  context,
  baseURL,
}) => {
  const t = translator('en');
  const ids = await productIds([onions.slug]);
  // A cart cookie with an unknown product, a quantity over 99 and junk: only the valid line counts.
  await context.addCookies([
    { name: CART_COOKIE, value: `v1.999999x5.${ids[onions.slug]}x1.${ids[onions.slug] + 1}x500.junk`, url: baseURL! },
  ]);
  await page.goto('/en/cart');
  await expect(main(page).getByText(t('Cart.itemCount', { count: 1 }))).toBeVisible();
  await expect(main(page).getByRole('listitem')).toHaveCount(1);

  // The hidden "seen" field edited to a cheaper cart: nothing is ordered.
  await page.goto('/en/checkout');
  await fillCheckout(page, 'en', DETAILS.en);
  await page.evaluate(() => {
    const seen = document.querySelector<HTMLInputElement>('[data-tour="checkout-form"] input[name="seen"]')!;
    seen.value = JSON.stringify({ lines: [[1, 1, 100]], fee: 0, total: 100 });
  });
  await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
  await expect(main(page).getByText(t('Checkout.changed.title'))).toBeVisible();
  await expect(page).toHaveURL('/en/checkout');

  // Price, fee and total fields added to the form are ignored: the server prices the order.
  await page.evaluate(() => {
    const form = document.querySelector('[data-tour="checkout-form"]')!;
    for (const name of ['priceSantim', 'unitPriceSantim', 'deliveryFeeSantim', 'totalSantim', 'total']) {
      const input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      input.value = '1';
      form.append(input);
    }
  });
  await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
  await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
  await expect(main(page).getByText(formatEtb(onions.priceSantim + FEE), { exact: true })).toBeVisible();
});

test('POST /api/cart refuses other sites and anything but JSON', async ({ request }) => {
  const body = { productId: '1', locale: 'en' };
  const crossSite = await request.post('/api/cart', { data: body, headers: { 'sec-fetch-site': 'cross-site' } });
  expect(crossSite.status()).toBe(403);
  const otherOrigin = await request.post('/api/cart', { data: body, headers: { origin: 'https://example.com' } });
  expect(otherOrigin.status()).toBe(403);
  const form = await request.post('/api/cart', { form: { productId: '1' } });
  expect(form.status()).toBe(415);
  const broken = await request.post('/api/cart', { data: '{"productId":', headers: { 'content-type': 'application/json' } });
  expect(broken.status()).toBe(400);
  const ok = await request.post('/api/cart', { data: body });
  expect(ok.status()).toBe(200);
  expect(ok.headers()['cache-control']).toContain('no-store');
});

test('an order opens in another browser only with its number and phone', async ({ page, context }) => {
  const t = translator('en');
  await page.goto('/en/categories/vegetables');
  await addFromCard(page, 'en', onions, 1);
  const number = await placeOrder(page, 'en', DETAILS.en);

  // Another browser: no access cookie.
  await context.clearCookies();
  await page.goto(`/en/orders/${number}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(t('OrderPage.noAccessTitle'));
  await expect(main(page).getByText(DETAILS.en.name)).toHaveCount(0);
  const numberField = page.getByLabel(t('OrderLookup.number.label'), { exact: true });
  const phoneField = page.getByLabel(t('OrderLookup.phone.label'), { exact: true });
  await expect(numberField).toHaveValue(formatOrderNumber(number));
  await phoneField.fill('0911 999 999');
  await (await hydrated(page.getByRole('button', { name: t('OrderLookup.submit') }))).click();
  await expect(main(page).getByText(t('OrderLookup.notFound'))).toBeVisible();

  // From the footer: the number typed in lower case without the dash, the phone with spaces.
  await page.goto('/en');
  await page.getByRole('link', { name: t('Footer.findOrder') }).click();
  await expect(page).toHaveURL('/en/orders');
  expect(await smallTapTargets(page), 'lookup').toEqual([]);
  await numberField.fill(number.toLowerCase());
  await phoneField.fill(DETAILS.en.phone);
  await page.getByRole('button', { name: t('OrderLookup.submit') }).click();
  await expect(page).toHaveURL(`/en/orders/${number}`);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(formatOrderNumber(number));
  await expect(main(page).getByText(DETAILS.en.name)).toBeVisible();
});

test('the cart page is up to date after going back and forward', async ({ page }) => {
  const t = translator('en');
  await page.goto('/en/categories/vegetables');
  await addFromCard(page, 'en', onions, 1);
  await visibleTour(page, 'cart').click();
  await expect(main(page).getByText(t('Cart.itemCount', { count: 1 }))).toBeVisible();

  await page.goBack();
  await addFromCard(page, 'en', tomatoes, 1);
  await page.goForward();
  await expect(page).toHaveURL('/en/cart');
  await expect(main(page).getByText(t('Cart.itemCount', { count: 2 }))).toBeVisible();
  await expect(main(page).getByText(tomatoes.names.en, { exact: true })).toBeVisible();
});

test('"Add" says so when the shop cannot be reached', async ({ page }) => {
  const t = translator('en');
  await page.goto('/en/categories/vegetables');
  await page.route('**/api/cart', (route) => route.abort('internetdisconnected'));
  const button = main(page).getByRole('button', { name: t('AddToCart.addName', { name: onions.names.en }) });
  await (await hydrated(button)).click();
  await expect(cardStatus(page, 'en', onions)).toHaveText(t('AddToCart.networkError'));
});

test('"Add" on a card leaves the card beside it where it is', async ({ page }) => {
  // Afaan Oromoo: the longest answer under the button.
  await page.goto('/om/categories/vegetables');
  // Tops in the page (not the screen), in case the page scrolls.
  const addButtons = visibleTour(page, 'add-to-cart');
  const tops = () => addButtons.evaluateAll((buttons) => buttons.map((b) => b.getBoundingClientRect().top + window.scrollY));
  const onionsCard = main(page)
    .getByRole('listitem')
    .filter({ has: page.getByRole('link', { name: onions.names.om, exact: true }) });
  const onionsTop = await onionsCard
    .getByRole('button')
    .evaluate((button) => button.getBoundingClientRect().top + window.scrollY);
  const before = await tops();
  await addFromCard(page, 'om', onions, 1);
  const after = await tops();
  // The cards in the same row as the onions keep their price and button in place.
  const sameRow = before.flatMap((top, i) => (Math.abs(top - onionsTop) < 1 ? [i] : []));
  expect(sameRow.length, 'cards in the row').toBeGreaterThan(1);
  for (const i of sameRow) expect(after[i], `card ${i + 1}`).toBeCloseTo(before[i], 0);
});

test('a field reached with Tab stops above the bottom bar', async ({ page }) => {
  // Amharic: the tallest text, so the tallest bar.
  const t = translator('am');
  await page.goto('/am/categories/vegetables');
  await addFromCard(page, 'am', onions, 1);
  await page.goto('/am/checkout');
  await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }));
  await page.getByLabel(t('Checkout.fields.name.label'), { exact: true }).focus();
  const reached: string[] = [];
  for (let step = 0; step < 20; step++) {
    const where = await page.evaluate(() => {
      const bar = [...document.querySelectorAll<HTMLElement>('.sticky')].find((element) => element.checkVisibility());
      const active = document.activeElement;
      if (!bar || !(active instanceof HTMLElement)) return 'nothing focused';
      if (bar.contains(active)) return 'bar';
      const name = active.getAttribute('name') ?? active.tagName.toLowerCase();
      return active.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top + 0.5 ? `ok ${name}` : `hidden ${name}`;
    });
    if (where === 'bar') break;
    reached.push(where);
    await page.keyboard.press('Tab');
  }
  expect(reached.filter((where) => !where.startsWith('ok')), reached.join(', ')).toEqual([]);
  expect(reached, 'every field').toEqual(expect.arrayContaining(['ok name', 'ok phone', 'ok address', 'ok landmark', 'ok notes']));
});

// On a slow network the page arrives before the app's JavaScript files, or
// they never load. The forms then post like plain HTML forms. React's small
// inline scripts in the page still run (they show the content that streams in
// last), so JavaScript stays on and only the files are blocked. (With
// JavaScript turned off completely, that streamed content never shows.)
test.describe('before the JavaScript files load', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/_next/static/**/*.js', (route) => route.abort());
  });

  test('adding, changing the cart and ordering still work', async ({ page, context }) => {
    test.setTimeout(120_000);
    const t = translator('en');
    const fill = async (details: Partial<Details>) => {
      for (const field of ['name', 'phone', 'address', 'landmark'] as const) {
        const value = details[field];
        if (value) await page.getByLabel(t(`Checkout.fields.${field}.label`), { exact: true }).fill(value);
      }
    };

    // "Add" opens the cart, which shows what was added: from a category page,
    // from search results (a page that streams them) and from a product page.
    await page.goto('/en/categories/vegetables');
    await main(page).getByRole('button', { name: t('AddToCart.addName', { name: onions.names.en }) }).click();
    await expect(page).toHaveURL('/en/cart');
    await expect(main(page).getByText(onions.names.en, { exact: true })).toBeVisible();
    await page.goto(`/en/search?q=${encodeURIComponent(tomatoes.names.en)}`);
    await main(page).getByRole('button', { name: t('AddToCart.addName', { name: tomatoes.names.en }) }).click();
    await expect(page).toHaveURL('/en/cart');
    await page.goto(`/en/products/${tomatoes.slug}`);
    await page.getByRole('spinbutton', { name: t('AddToCart.quantity') }).fill('2');
    await page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }).click();
    await expect(page).toHaveURL('/en/cart');
    await expect(amount(page, onions.priceSantim + 3 * tomatoes.priceSantim + FEE)).toBeVisible();

    // − / + and Remove reload the cart page.
    await main(page).getByRole('button', { name: t('Cart.increase', { name: onions.names.en }) }).click();
    await expect(amount(page, 2 * onions.priceSantim + 3 * tomatoes.priceSantim + FEE)).toBeVisible();
    await main(page).getByRole('button', { name: t('Cart.removeName', { name: tomatoes.names.en }) }).click();
    await expect(main(page).getByText(tomatoes.names.en, { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL('/en/cart');
    // Undo too: the line comes back with its 3 packs, then it is removed again.
    await main(page).getByRole('button', { name: t('Cart.undo'), exact: true }).click();
    await expect(page).toHaveURL('/en/cart');
    await expect(amount(page, 2 * onions.priceSantim + 3 * tomatoes.priceSantim + FEE)).toBeVisible();
    await main(page).getByRole('button', { name: t('Cart.removeName', { name: tomatoes.names.en }) }).click();
    await expect(main(page).getByText(tomatoes.names.en, { exact: true })).toHaveCount(0);

    // Problems open the checkout page again, with only codes in its address:
    // what was typed is gone and has to be typed again.
    await main(page).getByRole('link', { name: t('Cart.checkout') }).click();
    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(page).toHaveURL(/\/en\/checkout\?problem=invalid&/);
    await expect(main(page).getByText(t('Checkout.fixFields'))).toBeVisible();
    await expect(main(page).getByText(t('Checkout.errors.required'))).toHaveCount(4);
    await fill({ ...DETAILS.en, phone: '0471 11 22 33' }); // a landline
    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(main(page).getByText(t('Checkout.errors.phoneInvalid'))).toBeVisible();
    expect(new URL(page.url()).search).toBe('?problem=invalid&phone=phone_invalid');
    await expect(page.getByLabel(t('Checkout.fields.name.label'), { exact: true })).toHaveValue('');

    await fill(DETAILS.en);
    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await expect(main(page).getByText(t('OrderPage.placedTitle'))).toBeVisible();
    await expect(main(page).getByText(formatEtb(2 * onions.priceSantim + FEE), { exact: true })).toBeVisible();
    const number = new URL(page.url()).pathname.split('/').pop()!;

    // In another browser, the order page's lookup answers on the same page.
    await context.clearCookies();
    await page.goto(`/en/orders/${number}`);
    const phoneField = page.getByLabel(t('OrderLookup.phone.label'), { exact: true });
    await phoneField.fill('0911 999 999');
    await page.getByRole('button', { name: t('OrderLookup.submit') }).click();
    await expect(page).toHaveURL(`/en/orders/${number}?lookup=not_found`);
    await expect(main(page).getByText(t('OrderLookup.notFound'))).toBeVisible();
    await phoneField.fill(DETAILS.en.phone);
    await page.getByRole('button', { name: t('OrderLookup.submit') }).click();
    await expect(page).toHaveURL(`/en/orders/${number}`);
    await expect(main(page).getByText(DETAILS.en.name)).toBeVisible();

    // The lookup page streams nothing: its answer comes back in place, with what was typed.
    await page.goto('/en/orders');
    await page.getByLabel(t('OrderLookup.number.label'), { exact: true }).fill(number);
    await phoneField.fill('0911 999 999');
    await page.getByRole('button', { name: t('OrderLookup.submit') }).click();
    await expect(main(page).getByText(t('OrderLookup.notFound'))).toBeVisible();
    await expect(phoneField).toHaveValue('0911 999 999');
  });
});

test.describe('at 360 px wide, in Afaan Oromoo (the longest text)', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test('cart, checkout and the order lookup fit the screen with 48 px targets', async ({ page }) => {
    const t = translator('om');
    await page.goto(`/om/products/${onions.slug}`);
    await (await hydrated(page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }))).click();
    await expect(page.getByRole('status').filter({ hasText: t('CartFeedback.inCart', { count: 1 }) })).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'product').toEqual([]);

    await page.goto('/om/cart');
    await expect(visibleTour(page, 'cart-page')).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'cart').toEqual([]);

    await page.goto('/om/checkout');
    await (await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }))).click();
    await expect(main(page).getByText(t('Checkout.errors.required'))).toHaveCount(4);
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'checkout').toEqual([]);

    await page.goto('/om/orders');
    await (await hydrated(page.getByRole('button', { name: t('OrderLookup.submit') }))).click();
    await expect(main(page).getByText(t('OrderLookup.errors.required'))).toHaveCount(2);
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'lookup').toEqual([]);
  });
});
