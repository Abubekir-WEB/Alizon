'use server';

import { notFound } from 'next/navigation';
import type { Locale } from 'next-intl';
import { normalizeOrderNumber } from '@/lib/order-number';
import { cancelOrder, changeOrderStatus, markBankTransferPaid, type OrderChangeResult } from '@/server/admin/orders';
import { confirmCashOrder, markCashCollected, reverifyOrderPayment } from '@/server/admin/payments';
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

/** "Re-verify with Chapa": asks Chapa again and shows what it said (`check`). */
export async function reverifyPaymentAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'reverifyPaymentAction', (context) =>
    reverifyOrderPayment({ number }, context),
  );
  const clean = normalizeOrderNumber(number);
  if (result.status === 'not_found' || !clean) notFound();
  const back = `/admin/orders/${clean}`;
  if (result.status === 'failed') return adminRedirect(locale, back, { form: 'reverify', order: clean, problem: 'failed' });
  if (result.status === 'not_allowed') return adminRedirect(locale, back, { form: 'reverify', order: clean, problem: 'not_allowed' });
  const has = (status: string) => result.outcomes.includes(status as (typeof result.outcomes)[number]);
  const check = has('paid') ? 'paid' : has('review') ? 'review' : has('pending') || has('not_found') ? 'pending' : has('failed') ? 'failed' : 'error';
  return adminRedirect(locale, back, { done: 'reverified', order: clean, check });
}

/** "I phoned the customer": a new customer's cash order may be packed. */
export async function confirmCashAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'confirmCashAction', (context) => confirmCashOrder({ number }, context));
  answer(locale, formData, number, result, 'cod', 'cod_confirmed');
}

/** "Delivered, cash collected". */
export async function collectCashAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = formText(formData, 'number');
  const result = await attemptAdminWork(locale, 'collectCashAction', (context) =>
    markCashCollected({ number, amount: formText(formData, 'amount') }, context),
  );
  answer(locale, formData, number, result, 'cash', 'cash_collected');
}
