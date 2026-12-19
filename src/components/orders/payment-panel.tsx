import { useTranslations } from 'next-intl';
import { checkPaymentAction, payNowAction, type PayCode } from '@/actions/payments';
import { SubmitButton } from '@/components/admin/submit-button';
import { AlertIcon, CheckIcon } from '@/components/ui/icons';
import { outlineButton, primaryButton } from '@/components/ui/styles';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import type { OrderView } from '@/server/orders';

export const PAY_CODES = ['paid', 'pending', 'failed', 'review', 'start_failed', 'too_late', 'rate_limited'] as const satisfies readonly PayCode[];

const GOOD: readonly PayCode[] = ['paid'];

/**
 * What the customer does about paying, on their order page (Milestone 5):
 * the answer to what they just did (the `pay` code in the address, set by
 * src/actions/payments.ts and the return route), then the next step for the
 * order's payment method. The status shown comes from our database; coming
 * back from Chapa's page proves nothing by itself.
 */
export function PaymentPanel({ order, locale, pay }: { order: OrderView; locale: string; pay: PayCode | undefined }) {
  const t = useTranslations('OrderPage.payment');
  const number = formatOrderNumber(order.number);
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="number" value={order.number} />
    </>
  );
  const waiting = order.canPay;
  const payment = order.payment;

  const left =
    order.minutesToPay === null
      ? null
      : order.minutesToPay < 120
        ? t('minutes', { count: order.minutesToPay })
        : t('hours', { count: Math.ceil(order.minutesToPay / 60) });

  return (
    <>
      {pay && (
        <div
          role={GOOD.includes(pay) ? 'status' : 'alert'}
          className={`mb-4 flex items-start gap-2 rounded-md border-2 bg-surface p-3 ${GOOD.includes(pay) ? 'border-primary' : pay === 'pending' ? 'border-accent' : 'border-error'}`}
        >
          {GOOD.includes(pay) ? (
            <CheckIcon className="mt-0.5 size-6 shrink-0 text-primary" />
          ) : (
            <AlertIcon className="mt-0.5 size-6 shrink-0 text-on-surface" />
          )}
          <div>
            <p className="text-lg font-semibold">{t(`pay.${pay}.title`)}</p>
            <p>{t(`pay.${pay}.text`)}</p>
          </div>
        </div>
      )}

      {payment.method === 'chapa' && (
        <section data-tour="payment-status" className="mb-4 rounded-md border border-outline-variant bg-surface p-3">
          <h2 className="mb-2 text-xl font-semibold text-primary-container">{t('title')}</h2>
          {payment.state === 'paid' && <p>{t('chapa.paid')}</p>}
          {payment.state === 'review' && <p>{t('chapa.review')}</p>}
          {waiting && (payment.state === 'start' || payment.state === 'open' || payment.state === 'retry') && (
            <div className="flex flex-col gap-3">
              <p>{t(`chapa.${payment.state}`, { total: formatEtb(order.totalSantim) })}</p>
              {left && <p className="text-sm text-on-surface-variant">{t('payWithin', { duration: left })}</p>}
              <form action={payNowAction} className="flex flex-col gap-2">
                {hidden}
                <SubmitButton className={primaryButton} sending={t('sending')}>
                  {payment.state === 'retry' ? t('tryAgain') : t('payNow')}
                </SubmitButton>
              </form>
              {payment.state !== 'start' && (
                <form action={checkPaymentAction} className="flex flex-col gap-1">
                  {hidden}
                  <p className="text-sm text-on-surface-variant">{t('checkHint')}</p>
                  <SubmitButton className={`${outlineButton} self-start`} sending={t('sending')}>
                    {t('checkAgain')}
                  </SubmitButton>
                </form>
              )}
            </div>
          )}
          {!waiting && payment.state !== 'paid' && payment.state !== 'review' && <p>{t('chapa.notPaid')}</p>}
        </section>
      )}

      {payment.method === 'bank_transfer' && (
        <section data-tour="payment-status" className="mb-4 rounded-md border border-outline-variant bg-surface p-3">
          <h2 className="mb-2 text-xl font-semibold text-primary-container">{t('bank.title')}</h2>
          {payment.paid ? (
            <p>{t('bank.paid')}</p>
          ) : payment.bank ? (
            <div className="flex flex-col gap-3">
              <p>{t('bank.intro', { total: formatEtb(order.totalSantim) })}</p>
              <dl className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface-container-low p-3">
                <Detail term={t('bank.bank')}>{payment.bank.name}</Detail>
                <Detail term={t('bank.accountName')}>{payment.bank.accountName}</Detail>
                <Detail term={t('bank.accountNumber')}>
                  <span className="text-lg font-semibold tabular-nums">{payment.bank.accountNumber}</span>
                </Detail>
                <Detail term={t('bank.reference')}>
                  <span className="text-lg font-semibold whitespace-nowrap tabular-nums">{number}</span>
                </Detail>
              </dl>
              <p>{t('bank.referenceHelp', { number })}</p>
              {payment.bank.note && <p className="whitespace-pre-line">{payment.bank.note}</p>}
              {left && <p className="text-sm text-on-surface-variant">{t('payWithin', { duration: left })}</p>}
              <p>{t('bank.next')}</p>
            </div>
          ) : (
            waiting && <p>{t('bank.missing')}</p>
          )}
        </section>
      )}

      {payment.method === 'cash_on_delivery' && (
        <section data-tour="payment-status" className="mb-4 rounded-md border border-outline-variant bg-surface p-3">
          <h2 className="mb-2 text-xl font-semibold text-primary-container">{t('cod.title')}</h2>
          {payment.paid ? (
            <p>{t('cod.paid')}</p>
          ) : (
            <div className="flex flex-col gap-2">
              <p>{t('cod.text', { total: formatEtb(order.totalSantim) })}</p>
              {order.status === 'awaiting_delivery_payment' && payment.needsConfirmation && (
                <p className="font-semibold">{t('cod.confirm')}</p>
              )}
              {order.status === 'awaiting_delivery_payment' && !payment.needsConfirmation && <p>{t('cod.next')}</p>}
              {left && <p className="text-sm text-on-surface-variant">{t('cod.within', { duration: left })}</p>}
            </div>
          )}
        </section>
      )}
    </>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-on-surface-variant">{term}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}
