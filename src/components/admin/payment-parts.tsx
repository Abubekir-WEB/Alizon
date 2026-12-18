import { getLocale, getTranslations } from 'next-intl/server';
import { collectCashAction, confirmCashAction, reverifyPaymentAction } from '@/actions/admin/orders';
import { momentText } from '@/i18n/delivery-text';
import { localDate } from '@/lib/addis-time';
import { etbInputText, formatEtb } from '@/lib/money';
import { formatEthiopianMobile } from '@/lib/phone';
import type { AdminOrder } from '@/server/admin/orders';
import { ChevronDownIcon } from '../ui/icons';
import { outlineButton, primaryButton } from '../ui/styles';
import { Field } from './field';
import { SubmitButton } from './submit-button';

// The order page's payment panel (Milestone 5): every payment attempt with
// its status, references and Chapa's last answers, the "Re-verify with
// Chapa" button and the cash on delivery steps. The server checks each
// action again (src/server/admin/payments.ts).

const sectionClass = 'flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-4';
const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';

/**
 * What Chapa said it received. In birr, as every amount is shown; in another
 * currency (a mismatch sent to review), the number with that currency's code,
 * never with "ETB" in front of it.
 */
function reportedAmount(santim: number, currency: string | null): string {
  if (currency === 'ETB') return formatEtb(santim);
  return `${santim >= 0 ? etbInputText(santim) : String(santim)} ${currency ?? '?'}`;
}

export async function PaymentActions({
  order,
  formOpen,
  amountError,
}: {
  order: AdminOrder;
  /** The form the last answer was about (`cash`), kept open. */
  formOpen: string | undefined;
  amountError: string | undefined;
}) {
  const t = await getTranslations('Admin');
  const locale = await getLocale();
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="number" value={order.number} />
    </>
  );
  return (
    <>
      {order.actions.confirmCod && (
        <section className={`${sectionClass} border-2 border-accent`}>
          <p className="font-semibold">{t('pay.confirmCodTitle')}</p>
          <p>{t('pay.confirmCodHint', { phone: formatEthiopianMobile(order.customerPhone) })}</p>
          <form action={confirmCashAction}>
            {hidden}
            <SubmitButton className={primaryButton} sending={t('sending')}>
              {t('pay.confirmCod')}
            </SubmitButton>
          </form>
        </section>
      )}
      {order.actions.collectCash && (
        <details open={formOpen === 'cash' || undefined} className={`group ${sectionClass}`}>
          <summary className={disclosure}>
            {t('pay.collectCash')}
            <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
          </summary>
          <form action={collectCashAction} className="flex flex-col gap-4 pb-2">
            {hidden}
            <Field
              id="cash-amount"
              name="amount"
              label={t('pay.cashAmount')}
              hint={t('pay.cashAmountHint', { total: formatEtb(order.totalSantim) })}
              inputMode="decimal"
              autoComplete="off"
              maxLength={20}
              required
              error={amountError}
            />
            <SubmitButton className={primaryButton} sending={t('sending')}>
              {t('pay.collectCashConfirm')}
            </SubmitButton>
          </form>
        </details>
      )}
    </>
  );
}

/** Every payment attempt of the order, newest first. */
export async function PaymentAttempts({ order }: { order: AdminOrder }) {
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const locale = await getLocale();
  const today = localDate(new Date());
  const moment = (iso: string) => momentText(delivery, locale, new Date(iso), today);
  if (order.payments.length === 0) return null;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="number" value={order.number} />
    </>
  );
  const total = order.payments.length;
  return (
    <section aria-labelledby="attempts" className={sectionClass}>
      <h2 id="attempts" className="text-lg font-semibold">
        {t('pay.title')}
      </h2>
      <ul className="flex flex-col gap-3">
        {order.payments.map((payment, index) => (
          <li
            key={payment.id}
            className={`flex flex-col gap-1 rounded-md border-2 p-3 ${payment.status === 'needs_review' ? 'border-error' : 'border-outline-variant'}`}
          >
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
              <span>{t('pay.attempt', { number: total - index, method: t(`order.method.${payment.method}`) })}</span>
              <span>{t(`pay.status.${payment.status}`)}</span>
            </p>
            {payment.status === 'needs_review' && payment.reviewReason && (
              <p className="font-semibold text-error">{t(`pay.reason.${payment.reviewReason}`)}</p>
            )}
            <p className="tabular-nums">{t('pay.amount', { amount: formatEtb(payment.amountSantim) })}</p>
            {payment.reported && payment.reported.amountSantim !== null && (
              <p className="tabular-nums">
                {t('pay.reported', { amount: reportedAmount(payment.reported.amountSantim, payment.reported.currency) })}
              </p>
            )}
            {payment.merchantReference && (
              <p className="wrap-anywhere text-sm">
                {t('pay.reference', { reference: payment.merchantReference })}
              </p>
            )}
            {payment.providerReference && (
              <p className="wrap-anywhere text-sm">{t('pay.chapaReference', { reference: payment.providerReference })}</p>
            )}
            {payment.providerStatus && <p className="text-sm">{t('pay.providerStatus', { status: payment.providerStatus })}</p>}
            {payment.merchantReference && (
              <p className="text-sm text-on-surface-variant">
                {payment.lastVerifiedAt ? t('pay.checked', { time: moment(payment.lastVerifiedAt) }) : t('pay.neverChecked')}
              </p>
            )}
            {payment.paidAt && <p className="text-sm text-on-surface-variant">{t('pay.paidAt', { time: moment(payment.paidAt) })}</p>}
            {payment.method === 'cash_on_delivery' && payment.codNeedsConfirmation && (
              <p className="text-sm">
                {payment.codConfirmedAt ? t('pay.codConfirmedAt', { time: moment(payment.codConfirmedAt) }) : t('pay.codWaitsConfirm')}
              </p>
            )}
            {payment.verifications.length > 0 && (
              <details className="group">
                <summary className={disclosure}>
                  {t('pay.history')}
                  <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                </summary>
                <ol className="flex flex-col gap-1 pb-2">
                  {payment.verifications.map((check, i) => (
                    <li key={`${check.at}-${i}`} className="border-l-2 border-outline-variant pl-3 text-sm">
                      {t('pay.checkLine', {
                        time: moment(check.at),
                        source: t(`pay.source.${check.source as 'return'}`),
                        result: t(`pay.outcome.${check.outcome as 'paid'}`),
                        status: check.providerStatus ?? '–',
                      })}
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </li>
        ))}
      </ul>
      {order.actions.reverify && (
        <form action={reverifyPaymentAction} className="flex flex-col gap-1">
          {hidden}
          <p className="text-sm text-on-surface-variant">{t('pay.reverifyHint')}</p>
          <SubmitButton className={`${outlineButton} self-start`} sending={t('sending')}>
            {t('pay.reverify')}
          </SubmitButton>
        </form>
      )}
    </section>
  );
}
