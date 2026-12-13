'use server';

import { refresh } from 'next/cache';
import { redirect as externalRedirect, RedirectType, unstable_rethrow } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { CHECKOUT_FIELDS, type CheckoutField } from '@/lib/checkout-fields';
import { placeOrder, type PlaceOrderResult } from '@/server/checkout';
import { logError } from '@/server/log-error';
import { withOrderGrant } from '@/server/order-access';
import { startChapaPayment, type StartPaymentResult } from '@/server/payments/start';
import { checkoutOutcomeQuery, type DeliveryMessages, describeCheckoutOutcome } from './checkout-answer';
import {
  clientAddress,
  formLocale,
  formText,
  isPlainFormPost,
  readCart,
  readOrderAccess,
  writeCart,
  writeOrderAccess,
} from './request';

// "Place order" on the checkout page: a thin wrapper around placeOrder() in
// src/server/checkout.ts. On success it empties the cart, lets this browser
// see the new order and opens the order page; otherwise it answers with
// translated messages for the form.

export type CheckoutValues = Record<CheckoutField, string>;

export type CheckoutState = {
  status:
    | 'idle'
    | 'invalid'
    | 'changed'
    | 'empty'
    | 'zone_unavailable'
    | 'slot_unavailable'
    | 'below_minimum'
    | 'payment_unavailable'
    | 'rate_limited'
    | 'failed';
  /** Messages above the form, translated. */
  notices: string[];
  /** One translated message per field with a problem. */
  fieldErrors: Partial<Record<CheckoutField, string>>;
  /** Translated: the delivery time to choose (again). */
  deliveryErrors: DeliveryMessages;
  /** What the shopper typed, to fill in the form again. */
  values: CheckoutValues;
  answeredAt: number;
};

const REFRESH_AFTER = new Set<CheckoutState['status']>([
  'changed',
  'empty',
  'zone_unavailable',
  'slot_unavailable',
  'below_minimum',
  'payment_unavailable',
]);

export async function placeOrderAction(_previous: CheckoutState, formData: FormData): Promise<CheckoutState> {
  const locale = formLocale(formData);
  // Echoed back only to fill in the form again; placeOrder() checks the real limits.
  const values = Object.fromEntries(
    CHECKOUT_FIELDS.map((field) => [field, formText(formData, field).slice(0, 1000)]),
  ) as CheckoutValues;

  let result: PlaceOrderResult | { status: 'failed' };
  try {
    result = await placeOrder(
      {
        ...values,
        checkoutKey: formText(formData, 'checkoutKey'),
        seen: formText(formData, 'seen'),
        zoneId: formText(formData, 'zoneId'),
        slotId: formText(formData, 'slotId'),
        paymentMethod: formText(formData, 'paymentMethod'),
      },
      { cart: await readCart(), locale, clientKey: await clientAddress() },
    );
  } catch (error) {
    unstable_rethrow(error);
    logError('placeOrderAction', error);
    result = { status: 'failed' };
  }

  if (result.status === 'created') {
    await writeCart([]);
    const access = withOrderGrant(await readOrderAccess(), result.orderNumber);
    await writeOrderAccess(access);
    // Paying online: straight on to Chapa's checkout. If it can't be started the order
    // is saved all the same, and its page offers "Pay now" (src/actions/payments.ts).
    if (result.paymentMethod === 'chapa') {
      let started: StartPaymentResult;
      try {
        started = await startChapaPayment(
          { orderNumber: result.orderNumber },
          { orderAccess: access, clientKey: await clientAddress() },
        );
      } catch (error) {
        unstable_rethrow(error);
        logError('placeOrderAction, starting payment', error);
        started = { status: 'unavailable' };
      }
      if (started.status === 'redirect') externalRedirect(started.url, RedirectType.push);
      redirect(
        { href: { pathname: `/orders/${result.orderNumber}`, query: { placed: '1', pay: 'start_failed' } }, locale },
        RedirectType.replace,
      );
    }
    // Replace: "Back" from the order page skips the checkout page.
    redirect(
      { href: { pathname: `/orders/${result.orderNumber}`, query: { placed: '1' } }, locale },
      RedirectType.replace,
    );
  }

  // Without JavaScript: the checkout page opens again with the answer (codes
  // only), the cart as it is now and empty fields (see isPlainFormPost). After
  // a failure it keeps this form's checkout key, so a second try can't place
  // a second order if the first one was saved after all.
  if (await isPlainFormPost()) {
    const outcome =
      result.status === 'failed' ? { status: 'failed' as const, checkoutKey: formText(formData, 'checkoutKey') } : result;
    redirect({ href: { pathname: '/checkout', query: checkoutOutcomeQuery(outcome) }, locale });
  }

  // Show the cart, the delivery area and the times as they are now, with a new
  // "seen" snapshot.
  if (REFRESH_AFTER.has(result.status)) refresh();
  const { notices, fieldErrors, deliveryErrors } = await describeCheckoutOutcome(result, locale);
  return { status: result.status, notices, fieldErrors, deliveryErrors, values, answeredAt: Date.now() };
}
