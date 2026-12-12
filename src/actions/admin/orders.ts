'use server';

import { notFound } from 'next/navigation';
import type { Locale } from 'next-intl';
import { normalizeOrderNumber } from '@/lib/order-number';
import { cancelOrder, changeOrderStatus, markBankTransferPaid, type OrderChangeResult } from '@/server/admin/orders';
import { formLocale, formText } from '../request';
import { adminRedirect, attemptAdminWork, fieldErrorQuery } from './session';

// The order page's forms (and the status buttons on the deliveries page):
// thin wrappers around src/server/admin/orders.ts, which checks the role,
// locks the order and audits the change. Each answers with a page again, with
// codes in its address: `done`, or `form` and `problem` / `error_<field>`.

type Answer = OrderChangeResult | { status: 'failed' };

/** Back to the order, or to the deliveries page a status button was on. */
function answer(locale: Locale, formData: FormData, typed: string, result: Answer, form: string, done: string): never {
  const number = normalizeOrderNumber(typed);
  if (result.status === 'not_found' || !number) notFound();
  const day = formText(formData, 'day');
  const back: { pathname: string; query: Record<string, string> } =
    formText(formData, 'back') === 'deliveries'
      ? { pathname: '/admin/deliveries', query: /^\d{4}-\d{2}-\d{2}$/.test(day) ? { day } : {} }
      : { pathname: `/admin/orders/${number}`, query: {} };
  const query: Record<string, string> = { ...back.query };
  if (result.status === 'done') Object.assign(query, { done, order: number });
  else if (result.status === 'invalid') Object.assign(query, { form, order: number }, fieldErrorQuery(result.fieldErrors));
  else Object.assign(query, { form, order: number, problem: result.status });
  return adminRedirect(locale, back.pathname, query);
}

export async function changeOrderStatusAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'changeOrderStatusAction', (context) =>
    changeOrderStatus({ number, from: formText(formData, 'from'), to: formText(formData, 'to') }, context),
  );
  answer(locale, formData, number, result, 'status', 'status');
}

export async function markPaidAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'markPaidAction', (context) =>
    markBankTransferPaid(
      {
        number,
        amount: formText(formData, 'amount'),
        reference: formText(formData, 'reference'),
        note: formText(formData, 'note'),
      },
      context,
    ),
  );
  answer(locale, formData, number, result, 'paid', 'paid');
}

export async function cancelOrderAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'cancelOrderAction', (context) =>
    cancelOrder({ number, from: formText(formData, 'from'), reason: formText(formData, 'reason') }, context),
  );
  answer(locale, formData, number, result, 'cancel', 'cancelled');
}
