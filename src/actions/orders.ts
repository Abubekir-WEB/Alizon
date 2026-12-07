'use server';

import { unstable_rethrow } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { normalizeOrderNumber } from '@/lib/order-number';
import { logError } from '@/server/log-error';
import { withOrderGrant } from '@/server/order-access';
import { findOrder, type FindOrderResult, type LookupField } from '@/server/orders';
import { describeLookupOutcome, lookupOutcomeQuery } from './order-lookup-answer';
import { clientAddress, formLocale, formText, isPlainFormPost, readOrderAccess, writeOrderAccess } from './request';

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
