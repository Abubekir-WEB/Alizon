import { expect, type Page, test } from '@playwright/test';
import type { Locale } from 'next-intl';
import type { SeedProduct } from '../src/db/seed/data';
import { routing } from '../src/i18n/routing';
import { CART_COOKIE } from '../src/lib/cart-cookie';
import { formatEtb, formatEtbInText } from '../src/lib/money';
import { formatOrderNumber } from '../src/lib/order-number';
import {
  amount,
  chooseFirstTime,
  DETAILS,
  type Details,
  fillCheckout,
  hydrated,
  main,
  placedUrl,
  placeOrder,
  sample,
  sampleZone,
  setShopper,
  choosePayment,
  visibleTour,
} from './checkout-helpers';
import { escape, expectNoSidewaysScroll, smallTapTargets, translator } from './helpers';
import { closeTestDatabase, makeRoomInDeliveryTimes, productIds, setPrice } from './test-database';

// Cart and guest checkout (Milestones 2 and 3) on the production build, against
// the test database. Orders use products whose stock is not counted, so tests
// can run in parallel and run again without a new seed. Delivery areas and
// times have their own spec (e2e/delivery.spec.ts); here every order goes to
// Jimma centre, at the first time offered.

test.describe.configure({ timeout: 60_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

// ETB 30.00 delivery, ETB 200.00 minimum order: the lowest fee of the sample areas.
const centre = sampleZone('jimma-centre');

// Stock not counted.
const onions = sample('red-onions-1kg');
const tomatoes = sample('tomatoes-1kg');
// Each used by one test below that never orders it.
const oil5l = sample('sunflower-oil-5l'); // 8 in stock
const greenCoffee = sample('jimma-coffee-green-1kg'); // out of stock
// Only the price-change test uses it (stock not counted).
const salt = sample('salt-1kg');

// A neighborhood of Jimma centre, as a shopper types it in each language.
const NEIGHBORHOOD: Record<Locale, string> = { am: 'ሄርማታ', om: 'Hermaataa', en: 'Hermata' };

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

/** The checkout's button for an area: its name, then its neighborhoods and fee. */
const areaButton = (page: Page, locale: Locale, zone: typeof centre) =>
  main(page).getByRole('button', { name: new RegExp(`^${escape(zone.names[locale])}`) });

/** "The minimum order for Jimma centre is ETB 200.00. Add ETB 10.00 more to order." */
function belowMinimum(locale: Locale, subtotalSantim: number) {
  return translator(locale)('Cart.belowMinimum', {
    area: centre.names[locale],
    minimum: formatEtbInText(centre.minimumOrderSantim),
    shortfall: formatEtbInText(centre.minimumOrderSantim - subtotalSantim),
  });
}

for (const locale of routing.locales) {
  test.describe(locale, () => {
    const t = translator(locale);
    const details = DETAILS[locale];

    test('add to cart, change the cart, choose the area and time and place an order', async ({ page }) => {
      test.setTimeout(90_000);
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

      // The cart, priced by the server: one more onion, then no tomatoes. No
      // area chosen yet: the lowest delivery fee, and a total without it.
      await page.getByRole('link', { name: t('AddToCart.viewCart') }).click();
      await expect(page).toHaveURL(`/${locale}/cart`);
      await expect(visibleTour(page, 'cart-page')).toBeVisible();
      await expect(main(page).getByText(t('Cart.itemCount', { count: 3 }))).toBeVisible();
      await expect(amount(page, onions.priceSantim + 2 * tomatoes.priceSantim)).toBeVisible();
      await expect(visibleTour(page, 'delivery-fee')).toContainText(
        t('Cart.deliveryFrom', { fee: formatEtbInText(centre.feeSantim) }),
      );
      await expect(main(page).getByText(t('Cart.deliveryNote'))).toBeVisible();
      const moreOnions = main(page).getByRole('button', { name: t('Cart.increase', { name: onions.names[locale] }) });
      await (await hydrated(moreOnions)).click();
      await expect(amount(page, 2 * onions.priceSantim + 2 * tomatoes.priceSantim)).toBeVisible();

      // Remove leaves "Undo" in the line's place, and the focus moves there.
      const removeTomatoes = main(page).getByRole('button', {
        name: t('Cart.removeName', { name: tomatoes.names[locale] }),
      });
      const undo = main(page).getByRole('button', { name: t('Cart.undo'), exact: true });
      await removeTomatoes.click();
      await expect(main(page).getByText(t('Cart.removed', { name: tomatoes.names[locale] }))).toBeVisible();
      await expect(undo).toBeFocused();
      await expect(removeTomatoes).toHaveCount(0);
      await expect(amount(page, 2 * onions.priceSantim)).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 2 }));
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'cart with Undo').toEqual([]);

      // Undo puts the line back where it was, with its quantity; then it goes again.
      await undo.click();
      await expect(removeTomatoes).toBeFocused();
      await expect(main(page).getByRole('listitem').nth(1)).toContainText(tomatoes.names[locale]);
      await expect(amount(page, 2 * onions.priceSantim + 2 * tomatoes.priceSantim)).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 4 }));
      await removeTomatoes.click();
      await expect(undo).toBeVisible();
      await expect(amount(page, 2 * onions.priceSantim)).toBeVisible();
      await expect(cartButton).toContainText(t('Header.cartCount', { count: 2 }));
      expect(await smallTapTargets(page), 'cart').toEqual([]);

      // Checkout asks for the delivery area first, here found by its neighborhood.
      await page.getByRole('link', { name: t('Cart.checkout') }).click();
      await expect(page).toHaveURL(`/${locale}/checkout`);
      await expect(visibleTour(page, 'delivery-zone')).toBeVisible();
      await expect(areaButton(page, locale, centre)).toBeVisible();
      await expect(visibleTour(page, 'checkout-form')).toHaveCount(0);
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'area').toEqual([]);
      await main(page).getByLabel(t('Delivery.findLabel')).fill(NEIGHBORHOOD[locale]);
      await (await hydrated(main(page).getByRole('button', { name: t('Delivery.find') }))).click();
      await expect(visibleTour(page, 'delivery-zone')).toContainText(
        t.markup('Delivery.yourArea', { area: centre.names[locale], strong: (chunks) => chunks }),
      );
      await expect(visibleTour(page, 'delivery-fee')).toContainText(
        t('Cart.deliveryFeeFor', { area: centre.names[locale] }),
      );

      // Two onions are below the area's minimum order: back to the cart for one more.
      await expect(main(page).getByText(belowMinimum(locale, 2 * onions.priceSantim))).toBeVisible();
      await expect(visibleTour(page, 'checkout-form')).toHaveCount(0);
      await main(page).getByRole('link', { name: t('Checkout.backToCart') }).click();
      await expect(page).toHaveURL(`/${locale}/cart`);
      await expect(main(page).getByText(belowMinimum(locale, 2 * onions.priceSantim))).toBeVisible();
      await (await hydrated(moreOnions)).click();
      const orderTotal = 3 * onions.priceSantim + centre.feeSantim;
      await expect(amount(page, orderTotal)).toBeVisible();
      await expect(main(page).getByText(belowMinimum(locale, 2 * onions.priceSantim))).toHaveCount(0);

      // Checkout as a guest, at the first delivery time offered.
      await page.getByRole('link', { name: t('Cart.checkout') }).click();
      await expect(page).toHaveURL(`/${locale}/checkout`);
      for (const name of ['checkout-form', 'delivery-zone', 'delivery-fee', 'delivery-slot', 'address']) {
        await expect(visibleTour(page, name), name).toBeVisible();
      }
      await expect(amount(page, orderTotal)).toBeVisible();
      await fillCheckout(page, locale, details);
      const time = await chooseFirstTime(page);
      await expectNoSidewaysScroll(page);
      expect(await smallTapTargets(page), 'checkout').toEqual([]);
      await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();

      // The order page, with what the server stored.
      await expect(page).toHaveURL(placedUrl(locale), { timeout: 20_000 });
      await expect(main(page).getByText(t('OrderPage.placedTitle'))).toBeVisible();
      await expect(main(page).getByText(t('OrderPage.placedByMethod.bank_transfer'))).toBeVisible();
      const number = formatOrderNumber(new URL(page.url()).pathname.split('/').pop()!);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(
        t.markup('OrderPage.heading', { number, nowrap: (chunks) => chunks }),
      );
      await expect(page.locator('#order-status').getByText(t('OrderPage.status.pending_payment'))).toBeVisible();
      await expect(
        main(page).getByText(t('OrderPage.lineQuantity', { count: 3, name: onions.names[locale] })),
      ).toBeVisible();
      await expect(main(page).getByText(formatEtb(orderTotal), { exact: true })).toBeVisible();
      await expect(main(page).getByText(centre.names[locale], { exact: true })).toBeVisible();
      await expect(main(page).getByText(time)).toBeVisible();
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

    test('checkout explains missing and wrong details and keeps what was typed', async ({ page, context, baseURL }) => {
      await setShopper(context, baseURL!, { cart: [[onions, 3]], zone: centre.slug });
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
      // The delivery time comes first on the page, so the focus goes there.
      const times = main(page).getByRole('radiogroup', { name: t('Delivery.timeTitle') });
      await expect(times).toHaveAttribute('aria-invalid', 'true');
      await expect(times.getByText(t('Checkout.errors.slotRequired'))).toBeVisible();
      await expect(times.getByRole('radio').first()).toBeFocused();
      await chooseFirstTime(page);
      await expect(times).not.toHaveAttribute('aria-invalid', 'true');
      await expect(times.getByText(t('Checkout.errors.slotRequired'))).toHaveCount(0);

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

      // A fixed field loses its mark as it is typed; a field still wrong gets
      // its new message when the shopper leaves it.
      await field('name').fill(details.name);
      await expect(field('name')).not.toHaveAttribute('aria-invalid', 'true');
      await field('phone').fill('');
      await field('address').focus();
      await expect(main(page).getByText(t('Checkout.errors.required'))).toBeVisible();
      await expect(main(page).getByText(t('Checkout.errors.phoneInvalid'))).toHaveCount(0);

      // Fixing the last field, then tapping "Place order" at the end of the
      // page, places the order: the message went while typing, so nothing moves
      // as the field is left. (A message vanishing then would pull the button
      // up from under the finger, and the tap would land below it.)
      await field('phone').fill(details.phone);
      await expect(main(page).getByText(t('Checkout.errors.required'))).toHaveCount(0);
      await choosePayment(page, locale, 'bank_transfer');
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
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
  // No Add bar for it (the related products below have their own Add buttons).
  await expect(page.getByRole('button', { name: t('AddToCart.addToCart') })).toHaveCount(0);

  // A cart from before it sold out: the cart says so, and checkout leaves it out.
  const ids = await productIds([greenCoffee.slug, onions.slug]);
  await context.addCookies([
    { name: CART_COOKIE, value: `v1.${ids[greenCoffee.slug]}x2.${ids[onions.slug]}x1`, url: baseURL! },
  ]);
  await page.goto('/en/cart');
  await expect(main(page).getByText(t('Cart.issue.outOfStock'))).toBeVisible();
  await expect(amount(page, onions.priceSantim)).toBeVisible(); // no area chosen yet: no fee
  await page.getByRole('link', { name: t('Cart.checkout') }).click();
  await expect(main(page).getByText(t('Checkout.leftOut', { count: 1 }))).toBeVisible();
  await expect(amount(page, onions.priceSantim)).toBeVisible();
});

test('a price that changes during checkout is shown before the order is placed', async ({ page, context, baseURL }) => {
  const t = translator('en');
  const newPrice = salt.priceSantim + 100;
  // Two onions and the salt: over the area's minimum order.
  const others = 2 * onions.priceSantim;
  await setShopper(context, baseURL!, { cart: [[onions, 2]], zone: centre.slug });
  try {
    await page.goto(`/en/products/${salt.slug}`);
    await (await hydrated(page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }))).click();
    await expect(page.getByRole('status').filter({ hasText: t('CartFeedback.inCart', { count: 1 }) })).toBeVisible();
    await page.goto('/en/checkout');
    await fillCheckout(page, 'en', DETAILS.en);
    await chooseFirstTime(page);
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
    // The page shows the new total and keeps what was typed and the time chosen.
    await expect(amount(page, others + newPrice + centre.feeSantim)).toBeVisible();
    await expect(page.getByLabel(t('Checkout.fields.name.label'), { exact: true })).toHaveValue(DETAILS.en.name);
    await expect(visibleTour(page, 'delivery-slot').getByRole('radio', { checked: true })).toHaveCount(1);

    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await expect(main(page).getByText(formatEtb(others + newPrice + centre.feeSantim), { exact: true })).toBeVisible();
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
  await setShopper(context, baseURL!, { zone: centre.slug });
  await context.addCookies([
    { name: CART_COOKIE, value: `v1.999999x5.${ids[onions.slug]}x3.${ids[onions.slug] + 1}x500.junk`, url: baseURL! },
  ]);
  await page.goto('/en/cart');
  await expect(main(page).getByText(t('Cart.itemCount', { count: 3 }))).toBeVisible();
  await expect(main(page).getByRole('listitem')).toHaveCount(1);

  // The hidden "seen" field edited to a cheaper cart: nothing is ordered.
  await page.goto('/en/checkout');
  await fillCheckout(page, 'en', DETAILS.en);
  await chooseFirstTime(page);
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
  await expect(main(page).getByText(formatEtb(3 * onions.priceSantim + centre.feeSantim), { exact: true })).toBeVisible();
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

test('an order opens in another browser only with its number and phone', async ({ page, context, baseURL }) => {
  const t = translator('en');
  await setShopper(context, baseURL!, { cart: [[onions, 3]], zone: centre.slug });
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

test('a field reached with Tab stops above the bottom bar', async ({ page, context, baseURL }) => {
  // Amharic: the tallest text, so the tallest bar.
  const t = translator('am');
  await setShopper(context, baseURL!, { cart: [[onions, 3]], zone: centre.slug });
  await page.goto('/am/checkout');
  await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }));
  // From the first delivery time on: the times, then every field.
  await visibleTour(page, 'delivery-slot').getByRole('radio').first().focus();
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
  expect(reached, 'every field').toEqual(
    expect.arrayContaining(['ok slotId', 'ok name', 'ok phone', 'ok address', 'ok landmark', 'ok notes']),
  );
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
    await expect(amount(page, onions.priceSantim + 3 * tomatoes.priceSantim)).toBeVisible();

    // − / + and Remove reload the cart page.
    await main(page).getByRole('button', { name: t('Cart.increase', { name: onions.names.en }) }).click();
    await expect(amount(page, 2 * onions.priceSantim + 3 * tomatoes.priceSantim)).toBeVisible();
    await main(page).getByRole('button', { name: t('Cart.removeName', { name: tomatoes.names.en }) }).click();
    await expect(main(page).getByText(tomatoes.names.en, { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL('/en/cart');
    // Undo too: the line comes back with its 3 packs, then it is removed again.
    await main(page).getByRole('button', { name: t('Cart.undo'), exact: true }).click();
    await expect(page).toHaveURL('/en/cart');
    await expect(amount(page, 2 * onions.priceSantim + 3 * tomatoes.priceSantim)).toBeVisible();
    await main(page).getByRole('button', { name: t('Cart.removeName', { name: tomatoes.names.en }) }).click();
    await expect(main(page).getByText(tomatoes.names.en, { exact: true })).toHaveCount(0);

    // Checkout asks for the area first: a neighborhood it doesn't know, then
    // an area from the list. Two onions are below its minimum order: one more.
    await main(page).getByRole('link', { name: t('Cart.checkout') }).click();
    await main(page).getByLabel(t('Delivery.findLabel')).fill('Addis Ketema');
    await main(page).getByRole('button', { name: t('Delivery.find') }).click();
    await expect(page).toHaveURL('/en/checkout?area=not_found');
    await expect(main(page).getByText(t('Delivery.areaAnswer.notFound'))).toBeVisible();
    await areaButton(page, 'en', centre).click();
    await expect(page).toHaveURL('/en/checkout');
    await expect(main(page).getByText(belowMinimum('en', 2 * onions.priceSantim))).toBeVisible();
    await main(page).getByRole('link', { name: t('Checkout.backToCart') }).click();
    await main(page).getByRole('button', { name: t('Cart.increase', { name: onions.names.en }) }).click();
    const orderTotal = 3 * onions.priceSantim + centre.feeSantim;
    await expect(amount(page, orderTotal)).toBeVisible();

    // Problems open the checkout page again, with only codes in its address:
    // what was typed and the time chosen are gone and have to be given again.
    await main(page).getByRole('link', { name: t('Cart.checkout') }).click();
    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(page).toHaveURL(/\/en\/checkout\?problem=invalid&/);
    await expect(main(page).getByText(t('Checkout.fixFields'))).toBeVisible();
    await expect(main(page).getByText(t('Checkout.errors.required'))).toHaveCount(4);
    await expect(main(page).getByText(t('Checkout.errors.slotRequired'))).toBeVisible();
    await fill({ ...DETAILS.en, phone: '0471 11 22 33' }); // a landline
    await chooseFirstTime(page);
    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(main(page).getByText(t('Checkout.errors.phoneInvalid'))).toBeVisible();
    expect(new URL(page.url()).search).toBe('?problem=invalid&phone=phone_invalid');
    await expect(page.getByLabel(t('Checkout.fields.name.label'), { exact: true })).toHaveValue('');
    await expect(visibleTour(page, 'delivery-slot').getByRole('radio', { checked: true })).toHaveCount(0);

    // "Clear my details" works without JavaScript too: it empties the form.
    await fill(DETAILS.en);
    await chooseFirstTime(page);
    await main(page).getByRole('button', { name: t('Checkout.clearDetails') }).click();
    await expect(page.getByLabel(t('Checkout.fields.name.label'), { exact: true })).toHaveValue('');
    await expect(visibleTour(page, 'delivery-slot').getByRole('radio', { checked: true })).toHaveCount(0);

    await fill(DETAILS.en);
    const time = await chooseFirstTime(page);
    await choosePayment(page, 'en', 'bank_transfer');
    await page.getByRole('button', { name: t('Checkout.placeOrder') }).click();
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await expect(main(page).getByText(t('OrderPage.placedTitle'))).toBeVisible();
    await expect(main(page).getByText(formatEtb(orderTotal), { exact: true })).toBeVisible();
    await expect(main(page).getByText(time)).toBeVisible();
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

  test('cart, checkout and the order lookup fit the screen with 48 px targets', async ({ page, context, baseURL }) => {
    const t = translator('om');
    await page.goto(`/om/products/${onions.slug}`);
    await (await hydrated(page.getByRole('button', { name: t('AddToCart.addToCart'), exact: true }))).click();
    await expect(page.getByRole('status').filter({ hasText: t('CartFeedback.inCart', { count: 1 }) })).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'product').toEqual([]);

    // Checkout's first step, the delivery area.
    await page.goto('/om/checkout');
    await expect(areaButton(page, 'om', centre)).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'area').toEqual([]);

    // Then with an area chosen and enough in the cart for its minimum order.
    await setShopper(context, baseURL!, { cart: [[onions, 3]], zone: centre.slug });
    await page.goto('/om/cart');
    await expect(visibleTour(page, 'cart-page')).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'cart').toEqual([]);

    await page.goto('/om/checkout');
    await (await hydrated(page.getByRole('button', { name: t('Checkout.placeOrder') }))).click();
    await expect(main(page).getByText(t('Checkout.errors.required'))).toHaveCount(4);
    // Every delivery day and the area list open too.
    await main(page).getByText(t('Delivery.moreDays')).click();
    await main(page).getByText(t('Delivery.changeArea')).click();
    await expect(areaButton(page, 'om', centre)).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'checkout').toEqual([]);

    await page.goto('/om/orders');
    await (await hydrated(page.getByRole('button', { name: t('OrderLookup.submit') }))).click();
    await expect(main(page).getByText(t('OrderLookup.errors.required'))).toHaveCount(2);
    await expectNoSidewaysScroll(page);
    expect(await smallTapTargets(page), 'lookup').toEqual([]);
  });
});
