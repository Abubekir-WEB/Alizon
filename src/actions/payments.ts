'use server';

import { redirect as externalRedirect, RedirectType, unstable_rethrow } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { normalizeOrderNumber } from '@/lib/order-number';
import { logError } from '@/server/log-error';
import { checkOrderPayment } from '@/server/payments/check';
import { startChapaPayment, type StartPaymentResult } from '@/server/payments/start';
import { clientAddress, formLocale, formText, readOrderAccess } from './request';

// The buttons on an order page: "Pay now / Try again" (starts or reuses the
// online payment and sends the customer to Chapa) and "Check again" (asks
// Chapa where the payment stands). Thin wrappers around src/server/payments/;
// each ends in a redirect, with a code in the address for the order page.

/** The answers an order page shows (see OrderPage `pay` in the messages). */
export type PayCode = 'paid' | 'pending' | 'failed' | 'review' | 'start_failed' | 'too_late' | 'rate_limited';

function backToOrder(locale: ReturnType<typeof formLocale>, number: string, code: PayCode): never {
  return redirect({ href: { pathname: `/orders/${number}`, query: { pay: code } }, locale });
}

/** The code for a start that didn't send the customer to Chapa. */
function codeForStart(result: StartPaymentResult): PayCode {
  switch (result.status) {
    case 'paid':
      return 'paid';
    case 'under_review':
      return 'review';
    case 'too_late':
    case 'not_allowed':
      return 'too_late';
    case 'rate_limited':
      return 'rate_limited';
    default:
      return 'start_failed';
  }
}

export async function payNowAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = normalizeOrderNumber(formText(formData, 'number'));
  if (!number) return redirect({ href: '/', locale });
  let result: StartPaymentResult;
  try {
    result = await startChapaPayment(
      { orderNumber: number },
      { orderAccess: await readOrderAccess(), clientKey: await clientAddress() },
    );
  } catch (error) {
    unstable_rethrow(error);
    logError('payNowAction', error);
    result = { status: 'unavailable' };
  }
  if (result.status === 'redirect') externalRedirect(result.url, RedirectType.push);
  return backToOrder(locale, number, codeForStart(result));
}

export async function checkPaymentAction(formData: FormData): Promise<void> {
  const locale = formLocale(formData);
  const number = normalizeOrderNumber(formText(formData, 'number'));
  if (!number) return redirect({ href: '/', locale });
  let code: PayCode = 'pending';
  try {
    const result = await checkOrderPayment(
      { orderNumber: number },
      { orderAccess: await readOrderAccess(), clientKey: await clientAddress() },
    );
    if (result.status === 'done') code = result.code;
    else if (result.status === 'rate_limited') code = 'rate_limited';
  } catch (error) {
    unstable_rethrow(error);
    logError('checkPaymentAction', error);
  }
  return backToOrder(locale, number, code);
}
