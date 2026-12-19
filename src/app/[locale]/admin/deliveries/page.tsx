import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { StatusBadge, StatusButtons } from '@/components/admin/order-parts';
import { queryCode } from '@/components/admin/query';
import { PageMain } from '@/components/shop/page-main';
import { inputField, outlineButton, primaryButton, textLink } from '@/components/ui/styles';
import { deliveryDayText, deliveryTimeText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { addDays, localDate } from '@/lib/addis-time';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import { nextStatusesFor } from '@/lib/order-status';
import { formatEthiopianMobile } from '@/lib/phone';
import { can } from '@/server/admin/permissions';
import { listDeliveries } from '@/server/admin/orders';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('deliveries.title') };
}

/**
 * The rider's day: paid orders by delivery time, with the customer's phone
 * (tap to call), address and landmark, and the buttons to send an order out
 * and mark it delivered.
 */
export default async function DeliveriesPage({ searchParams }: PageProps<'/[locale]/admin/deliveries'>) {
  const admin = await requireAdmin('orders.view');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const query = await searchParams;
  const run = await listDeliveries({ day: query.day }, await adminContext());
  const today = localDate(new Date());
  const done = queryCode(query, 'done', ['status']);
  const problem = queryCode(query, 'problem', ['not_allowed', 'failed']);
  const mayUpdate = can(admin.role, 'orders.update');

  // One group per delivery time, in order.
  const groups = new Map<string, typeof run.orders>();
  for (const order of run.orders) {
    const key = order.delivery ? `${order.delivery.startMinute}-${order.delivery.endMinute}` : '';
    groups.set(key, [...(groups.get(key) ?? []), order]);
  }

  return (
    <>
      <AdminHeader admin={admin} path="/admin/deliveries" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('deliveries.title')}</h1>
        <p className="text-lg font-semibold">{deliveryDayText(delivery, locale, run.day, today)}</p>
        <nav aria-label={t('deliveries.days')} className="flex flex-wrap gap-2">
          <Link href={{ pathname: '/admin/deliveries', query: { day: addDays(run.day, -1) } }} className={outlineButton}>
            {t('deliveries.previousDay')}
          </Link>
          {run.day !== today && (
            <Link href="/admin/deliveries" className={outlineButton}>
              {t('deliveries.today')}
            </Link>
          )}
          <Link href={{ pathname: '/admin/deliveries', query: { day: addDays(run.day, 1) } }} className={outlineButton}>
            {t('deliveries.nextDay')}
          </Link>
        </nav>
        <form method="get" className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="deliveries-day" className="font-semibold">
              {t('deliveries.day')}
            </label>
            <input id="deliveries-day" name="day" type="date" defaultValue={run.day} className={inputField} />
          </div>
          <button type="submit" className={outlineButton}>
            {t('deliveries.show')}
          </button>
        </form>

        {done && <Notice tone="done">{t('order.done.status')}</Notice>}
        {problem && <Notice tone="problem">{problem === 'failed' ? t('problems.failed') : t('order.problem.not_allowed')}</Notice>}
        <p role="status" className="font-semibold">
          {t('deliveries.count', { count: run.orders.length })}
        </p>
        {run.orders.length === 0 && <p className="text-on-surface-variant">{t('deliveries.none')}</p>}

        {[...groups.values()].map((orders) => {
          const first = orders[0].delivery;
          return (
            <section key={first ? first.startMinute : 'none'} className="flex flex-col gap-3">
              <h2 className="border-b-2 border-primary pb-1 text-lg font-semibold">
                {first ? deliveryTimeText(delivery, locale, first) : t('orders.noDelivery')}
              </h2>
              <ul className="flex flex-col gap-3">
                {orders.map((order) => (
                  <li key={order.number} className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/admin/orders/${order.number}`}
                        translate="no"
                        className={`${textLink} justify-start font-semibold tabular-nums`}
                      >
                        {formatOrderNumber(order.number)}
                      </Link>
                      <StatusBadge status={order.status} />
                    </div>
                    <p className="font-semibold">{order.customerName}</p>
                    <a href={`tel:${order.customerPhone}`} className={`${outlineButton} self-start tabular-nums`}>
                      {t('order.call', { phone: formatEthiopianMobile(order.customerPhone) })}
                    </a>
                    {order.delivery && <p className="font-semibold">{order.delivery.zoneName}</p>}
                    <p>{order.deliveryAddress}</p>
                    <p className="text-on-surface-variant">{order.deliveryLandmark}</p>
                    {order.notes && <p className="whitespace-pre-line text-sm italic">{order.notes}</p>}
                    <p className="text-sm">
                      {t('deliveries.packs', { count: order.itemCount })} ·{' '}
                      <span className="whitespace-nowrap tabular-nums">{formatEtb(order.totalSantim)}</span>
                    </p>
                    {order.paymentMethod === 'cash_on_delivery' && order.status !== 'delivered' && (
                      <p className="rounded-md border-2 border-accent bg-surface p-2 font-semibold">
                        {t('deliveries.collect', { amount: formatEtb(order.totalSantim) })}
                      </p>
                    )}
                    {mayUpdate && (
                      <StatusButtons
                        number={order.number}
                        status={order.status}
                        next={nextStatusesFor(order.status, order.paymentMethod)}
                        back={{ day: run.day }}
                      />
                    )}
                    {order.paymentMethod === 'cash_on_delivery' && order.status === 'out_for_delivery' && (
                      <Link href={`/admin/orders/${order.number}`} className={primaryButton}>
                        {t('pay.collectCash')}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </PageMain>
    </>
  );
}
