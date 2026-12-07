'use server';

import { refresh } from 'next/cache';
import { RedirectType, unstable_rethrow } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { CHECKOUT_FIELDS, type CheckoutField } from '@/lib/checkout-fields';
import { placeOrder, type PlaceOrderResult } from '@/server/checkout';
import { logError } from '@/server/log-error';
import { withOrderGrant } from '@/server/order-access';
import { checkoutOutcomeQuery, describeCheckoutOutcome } from './checkout-answer';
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
  status: 'idle' | 'invalid' | 'changed' | 'empty' | 'rate_limited' | 'failed';
  /** Messages above the form, translated. */
  notices: string[];
  /** One translated message per field with a problem. */
  fieldErrors: Partial<Record<CheckoutField, string>>;
  /** What the shopper typed, to fill in the form again. */
  values: CheckoutValues;
  answeredAt: number;
};

export async function placeOrderAction(_previous: CheckoutState, formData: FormData): Promise<CheckoutState> {
  const locale = formLocale(formData);
  // Echoed back only to fill in the form again; placeOrder() checks the real limits.
  const values = Object.fromEntries(
    CHECKOUT_FIELDS.map((field) => [field, formText(formData, field).slice(0, 1000)]),
  ) as CheckoutValues;

  let result: PlaceOrderResult | { status: 'failed' };
  try {
    result = await placeOrder(
      { ...values, checkoutKey: formText(formData, 'checkoutKey'), seen: formText(formData, 'seen') },
      { cart: await readCart(), locale, clientKey: await clientAddress() },
    );
  } catch (error) {
    unstable_rethrow(error);
    logError('placeOrderAction', error);
    result = { status: 'failed' };
  }

  if (result.status === 'created') {
    await writeCart([]);
    await writeOrderAccess(withOrderGrant(await readOrderAccess(), result.orderNumber));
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

  // Show the cart as it is now, with a new "seen" snapshot.
  if (result.status === 'changed' || result.status === 'empty') refresh();
  const { notices, fieldErrors } = await describeCheckoutOutcome(result, locale);
  return { status: result.status, notices, fieldErrors, values, answeredAt: Date.now() };
}
