'use server';

import { unstable_rethrow } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { normalizeOrderNumber } from '@/lib/order-number';
import { logError } from '@/server/log-error';
import { reorder } from '@/server/buy-again';
import { historyCookieValue, withOrderGrant } from '@/server/order-access';
import { findOrder, type FindOrderResult, type LookupField } from '@/server/orders';
import { describeLookupOutcome, lookupOutcomeQuery } from './order-lookup-answer';
import {
  clientAddress,
  formLocale,
  formText,
  isPlainFormPost,
  readCart,
  readOrderAccess,
  writeCart,
  writeHistory,
  writeOrderAccess,
  writeReorderSummary,
} from './request';

// "Find your order": a thin wrapper around findOrder() in src/server/orders.ts.
// A match lets this browser see the order and opens its page.

export type FindOrderState = {
  status: 'idle' | 'invalid' | 'not_found' | 'rate_limited' | 'failed';
  /** A message above the form, translated ('' for none). */
  notice: string;
  fieldErrors: Partial<Record<LookupField, string>>;
  /** What the shopper typed, to fill in the form again when it was sent without JavaScript. */
  values: Record<LookupField, string>;
  answeredAt: number;
};

export async function findOrderAction(_previous: FindOrderState, formData: FormData): Promise<FindOrderState> {
  const locale = formLocale(formData);
  const values = { number: formText(formData, 'number').slice(0, 40), phone: formText(formData, 'phone').slice(0, 40) };
  // Sent only by the form on an order page: the order that page is about.
  const orderPage = normalizeOrderNumber(formText(formData, 'orderPage'));

  let result: FindOrderResult | { status: 'failed' };
  try {
    result = await findOrder(values, { clientKey: await clientAddress() });
  } catch (error) {
    unstable_rethrow(error);
    logError('findOrderAction', error);
    result = { status: 'failed' };
  }

  if (result.status === 'found') {
    await writeOrderAccess(withOrderGrant(await readOrderAccess(), result.orderNumber));
    // "Show my past orders on this phone" was ticked: Buy again also uses this phone's orders.
    if (formText(formData, 'history') === '1') await writeHistory(historyCookieValue(result.phone));
    return redirect({ href: `/orders/${result.orderNumber}`, locale });
  }

  // Without JavaScript the order page opens again with the answer (codes
  // only; see isPlainFormPost). The lookup page streams nothing, so Next.js
  // can send it back with the answer in place.
  if (orderPage && (await isPlainFormPost())) {
    redirect({ href: { pathname: `/orders/${orderPage}`, query: lookupOutcomeQuery(result) }, locale });
  }

  const { notice, fieldErrors } = await describeLookupOutcome(result, locale);
  return { status: result.status, notice, fieldErrors, values, answeredAt: Date.now() };
}

/**
 * "Order again" on an order page: the order's products go into the cart at
 * today's prices, and the cart page says what changed. Works without JavaScript.
 */
export async function reorderAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await reorder({ number }, { orderAccess: await readOrderAccess(), cart: await readCart(), locale });
  if (result.status === 'not_found') redirect({ href: `/orders/${encodeURIComponent(number.slice(0, 40))}`, locale });
  if (result.status === 'done') {
    await writeCart(result.cart);
    await writeReorderSummary(result.summary);
  }
  redirect({ href: '/cart', locale });
}

/** "Forget my phone on this browser": Buy again goes back to this browser's own orders. */
export async function forgetHistoryAction(formData: FormData): Promise<void> {
  await writeHistory(null);
  redirect({ href: '/', locale: formLocale(formData) });
}
