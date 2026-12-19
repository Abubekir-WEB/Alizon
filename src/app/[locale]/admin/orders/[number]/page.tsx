import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import { cancelOrderAction, markPaidAction } from '@/actions/admin/orders';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Field } from '@/components/admin/field';
import { Notice } from '@/components/admin/notice';
import { OrderMessagesSection } from '@/components/admin/order-messages';
import { PaymentActions, PaymentAttempts } from '@/components/admin/payment-parts';
import { deliveryText, StatusBadge, StatusButtons } from '@/components/admin/order-parts';
import { fieldProblem, queryCode } from '@/components/admin/query';
import { SubmitButton } from '@/components/admin/submit-button';
import { PageMain } from '@/components/shop/page-main';
import { ChevronDownIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { dangerButton, inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { momentText } from '@/i18n/delivery-text';
import { localDate } from '@/lib/addis-time';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import { formatEthiopianMobile } from '@/lib/phone';
import { getOrderMessages } from '@/server/admin/order-messages';
import { type AdminOrder, getAdminOrder, type OrderHistoryEntry } from '@/server/admin/orders';

export async function generateMetadata({ params }: PageProps<'/[locale]/admin/orders/[number]'>): Promise<Metadata> {
  const t = await getTranslations('Admin');
  const { number } = await params;
  return { title: t('orders.number', { number: formatOrderNumber(number.toUpperCase().slice(0, 8)) }) };
}

const PROBLEMS = [
  'not_allowed',
  'amount_mismatch',
  'reference_used',
  'slot_full',
  'cod_not_confirmed',
  'failed',
] as const;
const DONE = [
  'status',
  'paid',
  'cancelled',
  'reverified',
  'cod_confirmed',
  'cash_collected',
  'message_retried',
  'message_sent',
  'link_resent',
  'links_revoked',
  'comment_added',
] as const;
const CHECKED = ['paid', 'pending', 'failed', 'review', 'error'] as const;

const sectionClass = 'flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-4';
const disclosure =
  'flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-primary [&::-webkit-details-marker]:hidden';

/**
 * One order for the admin: who, where, when, what, the payment, the history,
 * and what this admin may do now (move it on, mark a bank transfer as paid,
 * cancel it). The server checks each of these again when the form is sent.
 */
export default async function AdminOrderPage({ params, searchParams }: PageProps<'/[locale]/admin/orders/[number]'>) {
  const admin = await requireAdmin('orders.view');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const languages = await getTranslations('LanguageNames');
  const order = await getAdminOrder({ number: (await params).number }, await adminContext());
  if (!order) notFound();

  const query = await searchParams;
  const done = queryCode(query, 'done', DONE);
  const problem = queryCode(query, 'problem', PROBLEMS);
  const form = queryCode(query, 'form', ['status', 'paid', 'cancel', 'cash', 'cod', 'reverify', 'comment']);
  const messages = await getOrderMessages({ number: order.number }, await adminContext());
  const checked = queryCode(query, 'check', CHECKED);
  const today = localDate(new Date());
  const moment = (iso: string) => momentText(delivery, locale, new Date(iso), today);
  const doneText = {
    status: t('order.done.status'),
    paid: t('order.done.paid'),
    cancelled: t('order.done.cancelled'),
    reverified: t('order.done.reverified'),
    cod_confirmed: t('order.done.cod_confirmed'),
    cash_collected: t('order.done.cash_collected'),
    message_retried: t('messages.done.message_retried'),
    message_sent: t('messages.done.message_sent'),
    link_resent: t('messages.done.link_resent'),
    links_revoked: t('messages.done.links_revoked'),
    comment_added: t('messages.done.comment_added'),
  };
  const problemText = {
    not_allowed: t('order.problem.not_allowed'),
    amount_mismatch: t('order.problem.amount_mismatch', { total: formatEtb(order.totalSantim) }),
    reference_used: t('order.problem.reference_used'),
    slot_full: t('order.problem.slot_full'),
    cod_not_confirmed: t('order.problem.cod_not_confirmed'),
    failed: t('problems.failed'),
  };
  const amountError = form === 'paid' ? fieldProblem(query, 'amount') : undefined;
  const cashAmountError = form === 'cash' ? fieldProblem(query, 'amount') : undefined;
  const referenceError = form === 'paid' ? fieldProblem(query, 'reference') : undefined;
  const noteError = form === 'paid' ? fieldProblem(query, 'note') : undefined;
  const reasonError = form === 'cancel' ? fieldProblem(query, 'reason') : undefined;
  const historyLines = await Promise.all(order.history.map(historyText));
  const paidAttempt = order.payments.find((payment) => payment.status === 'paid');
  const deliveryLine = order.delivery
    ? t('orders.deliveryAt', { time: await deliveryText(order.delivery), zone: order.delivery.zoneName })
    : t('orders.noDelivery');
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="number" value={order.number} />
    </>
  );

  return (
    <>
      <AdminHeader admin={admin} path={`/admin/orders/${order.number}`} />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <Link href="/admin/orders" className={`${textLink} self-start`}>
          {t('order.back')}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold text-primary-container">
            {t('orders.number', { number: formatOrderNumber(order.number) })}
          </h1>
          <StatusBadge status={order.status} />
        </div>
        <p className="text-on-surface-variant">{t('orders.placed', { time: moment(order.placedAt) })}</p>

        {done && (
          <Notice tone="done">
            {doneText[done]}
            {done === 'reverified' && checked ? ` ${t(`order.checked.${checked}`)}` : ''}
          </Notice>
        )}
        {problem && <Notice tone="problem">{problemText[problem]}</Notice>}
        {order.refundDue && (
          <Notice tone="problem">{t('order.refundDue', { amount: formatEtb(order.payment?.amountSantim ?? order.totalSantim) })}</Notice>
        )}
        {order.payments.some((payment) => payment.status === 'needs_review') && (
          <Notice tone="problem">
            {t('pay.needsReviewNotice')} <Link href="/admin/payments" className={textLink}>{t('pay.openReview')}</Link>
          </Notice>
        )}

        <StatusButtons number={order.number} status={order.status} next={order.actions.nextStatuses} />

        <PaymentActions order={order} formOpen={form} amountError={cashAmountError && t(`problems.${cashAmountError}`, { min: 1, max: 20 })} />

        {order.actions.markPaid && (
          <details open={form === 'paid' || undefined} className={`group ${sectionClass}`}>
            <summary className={disclosure}>
              {t('order.markPaid')}
              <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <form action={markPaidAction} className="flex flex-col gap-4 pb-2">
              {hidden}
              <Field
                id="paid-amount"
                name="amount"
                label={t('order.amount')}
                hint={t('order.amountHint', { total: formatEtb(order.totalSantim) })}
                inputMode="decimal"
                autoComplete="off"
                maxLength={20}
                required
                error={amountError && t(`problems.${amountError}`, { min: 1, max: 20 })}
              />
              <Field
                id="paid-reference"
                name="reference"
                label={t('order.reference')}
                hint={t('order.referenceHint')}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={80}
                required
                error={referenceError && t(`problems.${referenceError}`, { min: 3, max: 64 })}
              />
              <Field
                id="paid-note"
                name="note"
                label={t('order.note')}
                autoComplete="off"
                maxLength={500}
                error={noteError && t(`problems.${noteError}`, { min: 1, max: 500 })}
              />
              <SubmitButton className={primaryButton} sending={t('sending')}>
                {t('order.confirmPaid')}
              </SubmitButton>
            </form>
          </details>
        )}

        <section aria-labelledby="customer" className={sectionClass}>
          <h2 id="customer" className="text-lg font-semibold">
            {t('order.customer')}
          </h2>
          <p className="font-semibold">{order.customerName}</p>
          <a href={`tel:${order.customerPhone}`} className={`${outlineButton} self-start tabular-nums`}>
            {t('order.call', { phone: formatEthiopianMobile(order.customerPhone) })}
          </a>
          <dl className="grid gap-1">
            <dt className="text-sm text-on-surface-variant">{t('order.address')}</dt>
            <dd>{order.deliveryAddress}</dd>
            <dt className="text-sm text-on-surface-variant">{t('order.landmark')}</dt>
            <dd>{order.deliveryLandmark}</dd>
            {order.notes && (
              <>
                <dt className="text-sm text-on-surface-variant">{t('order.notes')}</dt>
                <dd className="whitespace-pre-line">{order.notes}</dd>
              </>
            )}
          </dl>
          <p className="text-sm text-on-surface-variant">{t('order.language', { language: languages(order.locale) })}</p>
          {order.usuallyBuys.length > 0 && (
            <div>
              <h3 className="font-semibold">{t('order.usuallyBuys')}</h3>
              <p className="text-sm text-on-surface-variant">{t('order.usuallyBuysHint')}</p>
              <ul className="list-disc ps-5">
                {order.usuallyBuys.map((product) => (
                  <li key={product.productId}>
                    <span className="tabular-nums">{t('order.quantity', { quantity: product.quantity })}</span> {product.name}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        <section aria-labelledby="delivery" className={sectionClass}>
          <h2 id="delivery" className="text-lg font-semibold">
            {t('order.delivery')}
          </h2>
          <p>{deliveryLine}</p>
        </section>

        <ItemsSection order={order} />

        <section aria-labelledby="payment" className={sectionClass}>
          <h2 id="payment" className="text-lg font-semibold">
            {t('order.payment')}
          </h2>
          <p>{t(`order.method.${order.paymentMethod}`)}</p>
          {order.payment ? (
            <>
              <p>
                {t('order.paidWith', { amount: formatEtb(order.payment.amountSantim), reference: order.payment.bankReference })}
              </p>
              <p className="text-sm text-on-surface-variant">
                {t('order.confirmedBy', { name: order.payment.confirmedBy, time: moment(order.payment.confirmedAt) })}
              </p>
              {order.payment.note && <p className="whitespace-pre-line text-sm">{order.payment.note}</p>}
            </>
          ) : paidAttempt ? (
            <p>{t('pay.paidWith', { amount: formatEtb(paidAttempt.amountSantim) })}</p>
          ) : (
            <>
              <p>{t('order.notPaid')}</p>
              {(order.status === 'pending_payment' || order.status === 'awaiting_delivery_payment') && order.expiresAt && (
                <p className="text-sm text-on-surface-variant">{t('order.payBy', { time: moment(order.expiresAt) })}</p>
              )}
            </>
          )}
          <Link href={`/admin/orders/${order.number}/slip`} prefetch={false} className={`${textLink} self-start`}>
            {t('order.slip')}
          </Link>
        </section>

        <PaymentAttempts order={order} />

        <section aria-labelledby="history" className={sectionClass}>
          <h2 id="history" className="text-lg font-semibold">
            {t('order.history')}
          </h2>
          <ol className="flex flex-col gap-2">
            {order.history.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="border-l-2 border-outline-variant pl-3">
                <p>{historyLines[index]}</p>
                <p className="text-sm text-on-surface-variant">{moment(entry.at)}</p>
              </li>
            ))}
          </ol>
        </section>

        {messages && (
          <OrderMessagesSection
            number={order.number}
            data={messages}
            commentError={form === 'comment' ? fieldProblem(query, 'body') : undefined}
          />
        )}

        {order.actions.cancel && (
          <details open={form === 'cancel' || undefined} className={`group ${sectionClass}`}>
            <summary className={disclosure}>
              {t('order.cancel')}
              <ChevronDownIcon className="size-5 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <form action={cancelOrderAction} className="flex flex-col gap-4 pb-2">
              {hidden}
              <input type="hidden" name="from" value={order.status} />
              <div className="flex flex-col gap-1">
                <label htmlFor="cancel-reason" className="font-semibold">
                  {t('order.reason')}
                </label>
                <p id="cancel-reason-hint" className="text-sm text-on-surface-variant">
                  {t('order.reasonHint')}
                </p>
                {reasonError && (
                  <p id="cancel-reason-error" className="font-semibold text-error">
                    {t(`problems.${reasonError}`, { min: 3, max: 500 })}
                  </p>
                )}
                <textarea
                  id="cancel-reason"
                  name="reason"
                  rows={3}
                  maxLength={500}
                  required
                  aria-invalid={reasonError ? true : undefined}
                  aria-describedby={reasonError ? 'cancel-reason-hint cancel-reason-error' : 'cancel-reason-hint'}
                  className={inputField}
                />
              </div>
              <SubmitButton className={dangerButton} sending={t('sending')}>
                {t('order.confirmCancel')}
              </SubmitButton>
            </form>
          </details>
        )}
      </PageMain>
    </>
  );
}

async function ItemsSection({ order }: { order: AdminOrder }) {
  const t = await getTranslations('Admin');
  return (
    <section aria-labelledby="items" className={sectionClass}>
      <h2 id="items" className="text-lg font-semibold">
        {t('order.items')}
      </h2>
      <ul className="flex flex-col divide-y divide-outline-variant">
        {order.items.map((item) => (
          <li key={item.productId} className="flex items-start justify-between gap-3 py-2">
            <div>
              <p className="font-semibold">
                <span className="tabular-nums">{t('order.quantity', { quantity: item.quantity })}</span> {item.name}
              </p>
              <p className="text-sm text-on-surface-variant">
                <SizeText value={item.sizeValue} unit={item.sizeUnit} /> · {formatEtb(item.unitPriceSantim)}
              </p>
              <p className={`text-sm ${item.replaceIfOut ? 'font-semibold' : 'text-on-surface-variant'}`}>
                {item.replaceIfOut ? t('order.replaceIfOut') : t('order.refundIfOut')}
              </p>
            </div>
            <span className="whitespace-nowrap tabular-nums">{formatEtb(item.lineTotalSantim)}</span>
          </li>
        ))}
      </ul>
      <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-t border-outline-variant pt-2">
        <dt>{t('order.subtotal')}</dt>
        <dd className="text-right tabular-nums">{formatEtb(order.subtotalSantim)}</dd>
        <dt>{t('order.fee')}</dt>
        <dd className="text-right tabular-nums">{formatEtb(order.deliveryFeeSantim)}</dd>
        <dt className="font-semibold">{t('order.total')}</dt>
        <dd className="text-right font-semibold tabular-nums">{formatEtb(order.totalSantim)}</dd>
      </dl>
    </section>
  );
}

/** One line of the order's history: what happened, and who did it. */
async function historyText(entry: OrderHistoryEntry): Promise<string> {
  const t = await getTranslations('Admin');
  const who =
    entry.actorType === 'admin'
      ? t('order.by.admin', { name: entry.actorName ?? '?' })
      : entry.actorType === 'customer'
        ? t('order.by.customer')
        : t('order.by.system');
  let what: string;
  switch (entry.action) {
    case 'order.created':
      what = t('order.event.created');
      break;
    case 'order.paid':
      what = t('order.event.paid');
      break;
    case 'order.cancelled':
      what = entry.reason ? t('order.event.cancelled', { reason: entry.reason }) : t('order.event.cancelledNoReason');
      break;
    case 'order.expired':
      what = t('order.event.expired');
      break;
    default:
      what = entry.status ? t('order.event.status_changed', { status: t(`status.${entry.status}`) }) : entry.action;
  }
  return t('order.event.line', { what, who });
}
