import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { resolveReviewAction } from '@/actions/admin/payments';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { StatusBadge } from '@/components/admin/order-parts';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { dangerButton, inputField, textLink } from '@/components/ui/styles';
import { momentText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { localDate } from '@/lib/addis-time';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import { formatEthiopianMobile } from '@/lib/phone';
import { listPaymentsNeedingReview } from '@/server/admin/payments';
import { can } from '@/server/admin/permissions';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('review.title') };
}

const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';

/**
 * Payments needing review (Milestone 5): money Chapa confirmed that was not
 * applied to its order on its own (a different amount, an expired or
 * cancelled order, a second payment...). Staff see the list and open the
 * order; the owner closes an item with a note of what was done.
 */
export default async function PaymentsReviewPage({ searchParams }: PageProps<'/[locale]/admin/payments'>) {
  const admin = await requireAdmin('orders.view');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const query = await searchParams;
  const items = await listPaymentsNeedingReview({}, await adminContext());
  const mayResolve = can(admin.role, 'payments.review');
  const done = queryCode(query, 'done', ['resolved']);
  const problem = queryCode(query, 'problem', ['not_found', 'failed']);
  const openForm = typeof query.form === 'string' ? query.form : undefined;
  const noteProblem = queryCode(query, 'error_note', ['required', 'too_short', 'too_long']);
  const today = localDate(new Date());

  return (
    <>
      <AdminHeader admin={admin} path="/admin/payments" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('review.title')}</h1>
        <p className="text-on-surface-variant">{t('review.intro')}</p>
        {done && <Notice tone="done">{t('review.done')}</Notice>}
        {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('review.notFound')}</Notice>}
        {items.length === 0 ? (
          <p>{t('review.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.paymentId} className="flex flex-col gap-1 rounded-md border-2 border-error bg-surface p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <Link
                    href={`/admin/orders/${item.orderNumber}`}
                    translate="no"
                    className={`${textLink} justify-start font-semibold tabular-nums`}
                  >
                    {formatOrderNumber(item.orderNumber)}
                  </Link>
                  <StatusBadge status={item.orderStatus} />
                </div>
                <p className="font-semibold text-error">{t(`pay.reason.${item.reason}`)}</p>
                <p className="tabular-nums">{t('pay.amount', { amount: formatEtb(item.expectedSantim) })}</p>
                {item.reportedSantim !== null && (
                  <p className="tabular-nums">
                    {t('pay.reported', { amount: formatEtb(item.reportedSantim), currency: item.reportedCurrency ?? '?' })}
                  </p>
                )}
                {item.merchantReference && (
                  <p className="wrap-anywhere text-sm">{t('pay.reference', { reference: item.merchantReference })}</p>
                )}
                {item.providerReference && (
                  <p className="wrap-anywhere text-sm">{t('pay.chapaReference', { reference: item.providerReference })}</p>
                )}
                <a href={`tel:${item.customerPhone}`} className={`${textLink} justify-start tabular-nums`}>
                  {t('order.call', { phone: formatEthiopianMobile(item.customerPhone) })}
                </a>
                <p className="text-sm text-on-surface-variant">
                  {t('review.flagged', { time: momentText(delivery, locale, new Date(item.flaggedAt), today) })}
                </p>
                {mayResolve ? (
                  <details open={openForm === String(item.paymentId)} className="group mt-1 border-t border-outline-variant">
                    <summary className={disclosure}>
                      {t('review.resolve')}
                      <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <form action={resolveReviewAction} className="flex flex-col gap-3 pb-2">
                      <input type="hidden" name="locale" value={locale} />
                      <input type="hidden" name="paymentId" value={item.paymentId} />
                      <label htmlFor={`note-${item.paymentId}`} className="font-semibold">
                        {t('review.note')}
                      </label>
                      <p className="text-sm text-on-surface-variant">{t('review.noteHint')}</p>
                      {openForm === String(item.paymentId) && noteProblem && (
                        <p className="font-semibold text-error">{t(`problems.${noteProblem}`, { min: 3, max: 500 })}</p>
                      )}
                      <textarea
                        id={`note-${item.paymentId}`}
                        name="note"
                        rows={3}
                        maxLength={500}
                        required
                        aria-invalid={openForm === String(item.paymentId) && noteProblem ? true : undefined}
                        className={inputField}
                      />
                      <SubmitButton className={dangerButton} sending={t('sending')}>
                        {t('review.confirmResolve')}
                      </SubmitButton>
                    </form>
                  </details>
                ) : (
                  <p className="text-sm text-on-surface-variant">{t('review.ownerOnly')}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </PageMain>
    </>
  );
}
