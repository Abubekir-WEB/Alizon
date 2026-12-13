import { expect, type Page, test } from '@playwright/test';
import { formatEtb } from '../src/lib/money';
import {
  amount,
  chooseFirstTime,
  DETAILS,
  fillCheckout,
  hydrated,
  main,
  placedUrl,
  sample,
  sampleZone,
  setShopper,
  timeChoice,
  timeText,
  visibleTour,
} from './checkout-helpers';
import { escape, translator } from './helpers';
import {
  addDeliveryTime,
  addDeliveryZoneWithoutTimes,
  closeTestDatabase,
  endDeliveryTime,
  makeRoomInDeliveryTimes,
  removeDeliveryZone,
  zoneIds,
} from './test-database';

// Delivery areas and times (Milestone 3) on the production build, against the
// test database: choosing the area and time, the fee in the total, a time
// that fills up, and an area, time or fee changed in the page. Times that can
// fill up are made by each test (addDeliveryTime), for Outer Jimma only: the
// checkout spec orders for Jimma centre, so the two never take each other's places.

test.describe.configure({ timeout: 90_000 });
test.beforeAll(makeRoomInDeliveryTimes);
test.afterAll(closeTestDatabase);

const t = translator('en');
const onions = sample('red-onions-1kg'); // stock not counted
const centre = sampleZone('jimma-centre'); // ETB 30.00 fee, ETB 200.00 minimum
const inner = sampleZone('inner-jimma'); // ETB 50.00 fee, ETB 300.00 minimum
const outer = sampleZone('outer-jimma'); // ETB 80.00 fee, ETB 500.00 minimum

/** The minutes after midnight (Addis Ababa) of a time made for a test: evening, when the sample times never are. */
const EVENING = (hour: number) => ({ startMinute: hour * 60, endMinute: (hour + 1) * 60 });

const placeOrderButton = (page: Page) => page.getByRole('button', { name: t('Checkout.placeOrder') });
const nameField = (page: Page) => page.getByLabel(t('Checkout.fields.name.label'), { exact: true });
/** The checkout's button for an area: its name, then its neighborhoods and fee. */
const areaButton = (page: Page, name: string) => main(page).getByRole('button', { name: new RegExp(`^${escape(name)}`) });

/** Chooses another area from the checkout page's "Change area". */
async function changeArea(page: Page, name: string) {
  await main(page).getByText(t('Delivery.changeArea')).click();
  await areaButton(page, name).click();
  await expect(visibleTour(page, 'delivery-zone')).toContainText(
    t.markup('Delivery.yourArea', { area: name, strong: (chunks) => chunks }),
  );
}

/** Everything the page has put in the browser's storage, as one text. */
const storedText = (page: Page) =>
  page.evaluate(() =>
    [localStorage, sessionStorage]
      .flatMap((storage) => Object.keys(storage).map((key) => `${key}=${storage.getItem(key)}`))
      .join(' '),
  );

test('choose the area and time, see the fee in the total and order; a full time is no longer offered', async ({
  page,
  context,
  baseURL,
}) => {
  const ids = await zoneIds([outer.slug]);
  const slotId = await addDeliveryTime({ ...EVENING(19), capacity: 1, zoneIds: [ids[outer.slug]] });
  try {
    // Six onions: over Outer Jimma's minimum order.
    const subtotal = 6 * onions.priceSantim;
    await setShopper(context, baseURL!, { cart: [[onions, 6]] });

    // Checkout asks for the area first. "Jimma" is in every area's name, so
    // all of them are offered; a neighborhood of Outer Jimma chooses it.
    await page.goto('/en/checkout');
    await expect(visibleTour(page, 'delivery-zone')).toBeVisible();
    await expect(visibleTour(page, 'checkout-form')).toHaveCount(0);
    const finder = main(page).getByLabel(t('Delivery.findLabel'));
    const find = await hydrated(main(page).getByRole('button', { name: t('Delivery.find') }));
    await finder.fill('Jimma');
    await find.click();
    await expect(page).toHaveURL(/\/en\/checkout\?area=several&areas=[\d.]+$/);
    await expect(main(page).getByText(t('Delivery.areaAnswer.several'))).toBeVisible();
    await expect(main(page).getByRole('link', { name: t('Delivery.showAll') })).toBeVisible();
    await finder.fill('jiren');
    await find.click();
    await expect(page).toHaveURL('/en/checkout');
    await expect(visibleTour(page, 'delivery-zone')).toContainText(
      t.markup('Delivery.yourArea', { area: outer.names.en, strong: (chunks) => chunks }),
    );

    // The area's fee is in the total.
    const fee = visibleTour(page, 'delivery-fee');
    await expect(fee).toContainText(t('Cart.deliveryFeeFor', { area: outer.names.en }));
    await expect(fee).toContainText(formatEtb(outer.feeSantim));
    await expect(amount(page, subtotal + outer.feeSantim)).toBeVisible();

    // The time made for this test, tomorrow, with its one place left.
    const time = timeChoice(page, slotId);
    await expect(time).toBeVisible();
    await expect(time.locator('xpath=ancestor::label[1]')).toContainText(t('Delivery.placesLeft', { count: 1 }));
    await expect(
      main(page)
        .getByRole('heading', { level: 3 })
        .filter({ hasText: t('Delivery.tomorrow', { date: '' }).trim() }),
    ).toBeVisible();
    const shown = await timeText(time);
    await time.check();
    await fillCheckout(page, 'en', DETAILS.en);
    await placeOrderButton(page).click();

    // The order page: the area, the time and the total with the area's fee.
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await expect(main(page).getByText(formatEtb(subtotal + outer.feeSantim), { exact: true })).toBeVisible();
    await expect(main(page).getByText(outer.names.en, { exact: true })).toBeVisible();
    await expect(main(page).getByText(shown)).toBeVisible();

    // The time is full now: no longer offered, while the other times are.
    await setShopper(context, baseURL!, { cart: [[onions, 6]] });
    await page.goto('/en/checkout');
    await expect(main(page).getByRole('radio').first()).toBeVisible();
    await expect(timeChoice(page, slotId)).toHaveCount(0);
  } finally {
    await endDeliveryTime(slotId);
  }
});

test('a time that fills up while the shopper is on the checkout page', async ({ page, context, baseURL, browser }) => {
  const ids = await zoneIds([outer.slug]);
  const slotId = await addDeliveryTime({ ...EVENING(20), capacity: 1, zoneIds: [ids[outer.slug]] });
  // Another shopper, in another browser.
  const otherContext = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  try {
    const other = await otherContext.newPage();
    const shoppers = [
      { page, context, details: DETAILS.en },
      { page: other, context: otherContext, details: { ...DETAILS.en, phone: '0911 000 104' } },
    ];
    // Both open checkout and choose the time's last place.
    for (const shopper of shoppers) {
      await setShopper(shopper.context, baseURL!, { cart: [[onions, 6]], zone: outer.slug });
      await shopper.page.goto('/en/checkout');
      await fillCheckout(shopper.page, 'en', shopper.details);
      await timeChoice(shopper.page, slotId).check();
    }

    // The other shopper orders first and gets the place.
    await placeOrderButton(other).click();
    await expect(other).toHaveURL(placedUrl('en'), { timeout: 20_000 });

    // This shopper is told, the full time is gone, and what was typed stays.
    await placeOrderButton(page).click();
    await expect(main(page).getByText(t('Checkout.slotFull'))).toBeVisible();
    await expect(page).toHaveURL('/en/checkout');
    await expect(timeChoice(page, slotId)).toHaveCount(0);
    await expect(page.getByLabel(t('Checkout.fields.name.label'), { exact: true })).toHaveValue(DETAILS.en.name);
    await chooseFirstTime(page);
    await placeOrderButton(page).click();
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
  } finally {
    await otherContext.close();
    await endDeliveryTime(slotId);
  }
});

test('the server refuses an area or time changed in the page and ignores a fee sent by the browser', async ({
  page,
  context,
  baseURL,
}) => {
  const ids = await zoneIds([centre.slug, inner.slug, outer.slug]);
  // A time for Outer Jimma only, and a full one (no places) for Jimma centre.
  const outerOnly = await addDeliveryTime({ ...EVENING(18), capacity: 5, zoneIds: [ids[outer.slug]] });
  const full = await addDeliveryTime({ ...EVENING(18), capacity: 0, zoneIds: [ids[centre.slug]] });
  // Four onions: over the minimum orders of Jimma centre and Inner Jimma.
  const subtotal = 4 * onions.priceSantim;
  await setShopper(context, baseURL!, { cart: [[onions, 4]], zone: centre.slug });

  /**
   * Opens checkout afresh, fills it in and chooses the first time, changes the
   * page with `edit` (run in the page, given the IDs of the areas by slug and
   * of the times made here), then places the order.
   */
  async function submitEdited(edit: (ids: Record<string, number>) => void) {
    await page.goto('/en/checkout');
    await fillCheckout(page, 'en', DETAILS.en);
    await chooseFirstTime(page);
    await page.evaluate(edit, { ...ids, outerOnly, full });
    await placeOrderButton(page).click();
  }

  try {
    // An area that doesn't exist.
    await submitEdited(() => {
      document.querySelector<HTMLInputElement>('[data-tour="checkout-form"] input[name="zoneId"]')!.value = '999999';
    });
    await expect(main(page).getByText(t('Checkout.zoneUnavailable'))).toBeVisible();
    await expect(page).toHaveURL('/en/checkout');

    // A time that doesn't serve the area.
    await submitEdited((ids) => {
      document.querySelector<HTMLInputElement>('input[name="slotId"]:checked')!.value = String(ids.outerOnly);
    });
    await expect(main(page).getByText(t('Checkout.slotClosed'))).toBeVisible();
    await expect(page).toHaveURL('/en/checkout');

    // A full time.
    await submitEdited((ids) => {
      document.querySelector<HTMLInputElement>('input[name="slotId"]:checked')!.value = String(ids.full);
    });
    await expect(main(page).getByText(t('Checkout.slotFull'))).toBeVisible();
    await expect(page).toHaveURL('/en/checkout');

    // Another area, with a higher fee: shown before anything is ordered.
    await submitEdited((ids) => {
      document.querySelector<HTMLInputElement>('[data-tour="checkout-form"] input[name="zoneId"]')!.value = String(
        ids['inner-jimma'],
      );
    });
    await expect(main(page).getByText(t('Checkout.changed.title'))).toBeVisible();
    await expect(
      main(page).getByText(
        t('Checkout.changed.fee', { before: formatEtb(centre.feeSantim), after: formatEtb(inner.feeSantim) }),
      ),
    ).toBeVisible();
    await expect(page).toHaveURL('/en/checkout');

    // A fee and a total added to the form are ignored: the area's fee is charged.
    await submitEdited(() => {
      const form = document.querySelector('[data-tour="checkout-form"]')!;
      for (const name of ['deliveryFeeSantim', 'feeSantim', 'fee', 'totalSantim', 'minimumOrderSantim']) {
        const input = document.createElement('input');
        input.type = 'hidden';
        input.name = name;
        input.value = '0';
        form.append(input);
      }
    });
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await expect(main(page).getByText(formatEtb(subtotal + centre.feeSantim), { exact: true })).toBeVisible();
    await expect(main(page).getByText(centre.names.en, { exact: true })).toBeVisible();
  } finally {
    await endDeliveryTime(outerOnly);
    await endDeliveryTime(full);
  }
});

test('no delivery time left offers another area; what was typed stays when the area changes, until cleared or ordered', async ({
  page,
  context,
  baseURL,
}) => {
  const noTimes = await addDeliveryZoneWithoutTimes('Test area without times');
  try {
    // Four onions: over Inner Jimma's minimum order.
    await setShopper(context, baseURL!, { cart: [[onions, 4]], zone: noTimes });
    await page.goto('/en/checkout');

    // No time to choose: no "Place order", which could only answer "choose a time".
    await expect(visibleTour(page, 'delivery-slot').getByText(t('Delivery.noTimes'))).toBeVisible();
    await expect(visibleTour(page, 'delivery-slot').getByRole('radio')).toHaveCount(0);
    await expect(placeOrderButton(page)).toBeHidden();

    // The shopper has started typing, then chooses another area from there.
    await (await hydrated(nameField(page))).fill(DETAILS.en.name);
    await main(page).getByRole('link', { name: t('Delivery.chooseOtherArea') }).click();
    await expect(page).toHaveURL('/en/checkout?area=change#delivery-area');
    await areaButton(page, inner.names.en).click();
    await expect(page).toHaveURL('/en/checkout');
    await expect(visibleTour(page, 'delivery-zone')).toContainText(
      t.markup('Delivery.yourArea', { area: inner.names.en, strong: (chunks) => chunks }),
    );

    // The times are back, and so is what was typed.
    await expect(main(page).getByRole('radio').first()).toBeVisible();
    await expect(placeOrderButton(page)).toBeVisible();
    await expect(nameField(page)).toHaveValue(DETAILS.en.name);

    // Changing the area again, from its own control, keeps it too.
    const landmarkField = page.getByLabel(t('Checkout.fields.landmark.label'), { exact: true });
    await landmarkField.fill(DETAILS.en.landmark);
    await changeArea(page, centre.names.en);
    await expect(nameField(page)).toHaveValue(DETAILS.en.name);
    await expect(landmarkField).toHaveValue(DETAILS.en.landmark);
    // Only in the page's memory: nothing typed is in the browser's storage.
    expect(await storedText(page)).not.toContain(DETAILS.en.name);

    // "Clear my details" empties the form and the time, and forgets them:
    // they don't come back when the area changes.
    await chooseFirstTime(page);
    await main(page).getByRole('button', { name: t('Checkout.clearDetails') }).click();
    await expect(main(page).getByRole('status').filter({ hasText: t('Checkout.detailsCleared') })).toBeVisible();
    await expect(nameField(page)).toHaveValue('');
    await expect(landmarkField).toHaveValue('');
    await expect(visibleTour(page, 'delivery-slot').getByRole('radio', { checked: true })).toHaveCount(0);
    await changeArea(page, inner.names.en);
    await expect(main(page).getByRole('radio').first()).toBeVisible();
    await expect(nameField(page)).toHaveValue('');

    // Placing the order forgets it too: the next checkout, reached inside the
    // shop (the page's memory is still there), starts empty.
    await fillCheckout(page, 'en', DETAILS.en);
    await chooseFirstTime(page);
    await placeOrderButton(page).click();
    await expect(page).toHaveURL(placedUrl('en'), { timeout: 20_000 });
    await setShopper(context, baseURL!, { cart: [[onions, 4]] });
    await visibleTour(page, 'cart').click();
    await expect(page).toHaveURL('/en/cart');
    await main(page).getByRole('link', { name: t('Cart.checkout') }).click();
    await expect(page).toHaveURL('/en/checkout');
    await hydrated(placeOrderButton(page));
    await expect(nameField(page)).toHaveValue('');
  } finally {
    await removeDeliveryZone(noTimes);
  }
});
