import type { Metadata } from 'next';
import { getLocale, getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { deliveryText, StatusBadge } from '@/components/admin/order-parts';
import { PageMain } from '@/components/shop/page-main';
import { ChevronRightIcon } from '@/components/ui/icons';
import { inputField, outlineButton, textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { momentText } from '@/i18n/delivery-text';
import { localDate } from '@/lib/addis-time';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import { ORDER_STATUSES } from '@/lib/order-status';
import { formatEthiopianMobile } from '@/lib/phone';
import { listOrders, type OrderListFilter } from '@/server/admin/orders';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('orders.title') };
}

/** The address of the list with `filter`, without the defaults. */
function listHref(filter: OrderListFilter, page: number) {
  const query: Record<string, string> = {};
  if (filter.status !== 'open') query.status = filter.status;
  if (filter.day) query.day = filter.day;
  if (filter.q) query.q = filter.q;
  if (page > 1) query.page = String(page);
  return { pathname: '/admin/orders', query };
}

/**
 * Every order, newest first, with filters (status, delivery day) and a search
 * (number, phone, name). The filter form is a plain GET form: it works without
 * JavaScript and the address can be bookmarked.
 */
export default async function AdminOrdersPage({ searchParams }: PageProps<'/[locale]/admin/orders'>) {
  const admin = await requireAdmin('orders.view');
  const locale = await getLocale();
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const list = await listOrders(await searchParams, await adminContext());
  const { filter } = list;
  const today = localDate(new Date());

  return (
    <>
      <AdminHeader admin={admin} path="/admin/orders" />
      <PageMain className="mx-auto flex max-w-3xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('orders.title')}</h1>

        <form method="get" className="flex flex-col gap-3 rounded-md border border-outline-variant bg-surface p-4">
          <div className="flex flex-col gap-1">
            <label htmlFor="orders-q" className="font-semibold">
              {t('orders.search')}
            </label>
            <p id="orders-q-hint" className="text-sm text-on-surface-variant">
              {t('orders.searchHint')}
            </p>
            <input
              id="orders-q"
              name="q"
              type="search"
              defaultValue={filter.q}
              maxLength={60}
              aria-describedby="orders-q-hint"
              className={inputField}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="orders-status" className="font-semibold">
                {t('orders.statusFilter')}
              </label>
              <select id="orders-status" name="status" defaultValue={filter.status} className={inputField}>
                <option value="open">{t('orders.open')}</option>
                <option value="all">{t('orders.all')}</option>
                {ORDER_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {t(`status.${status}`)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="orders-day" className="font-semibold">
                {t('orders.day')}
              </label>
              <input id="orders-day" name="day" type="date" defaultValue={filter.day ?? ''} className={inputField} />
            </div>
          </div>
          <button type="submit" className={outlineButton}>
            {t('orders.show')}
          </button>
        </form>

        <p role="status" className="font-semibold">
          {t('orders.count', { count: list.total })}
        </p>
        {list.orders.length === 0 ? (
          <p className="text-on-surface-variant">{t('orders.none')}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {await Promise.all(
              list.orders.map(async (order) => (
                <li key={order.number}>
                  <Link
                    href={`/admin/orders/${order.number}`}
                    className="flex items-center gap-3 rounded-md border border-outline-variant bg-surface p-4 hover:bg-surface-container-low active:bg-surface-container-low"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span translate="no" className="font-semibold tabular-nums text-primary">
                          {formatOrderNumber(order.number)}
                        </span>
                        <StatusBadge status={order.status} />
                      </div>
                      <p>
                        {order.customerName} ·{' '}
                        <span className="whitespace-nowrap tabular-nums">{formatEthiopianMobile(order.customerPhone)}</span>
                      </p>
                      <p className="text-sm">
                        {order.delivery
                          ? t('orders.deliveryAt', { time: await deliveryText(order.delivery), zone: order.delivery.zoneName })
                          : t('orders.noDelivery')}
                      </p>
                      <p className="text-sm text-on-surface-variant">
                        {t('orders.placed', { time: momentText(delivery, locale, new Date(order.placedAt), today) })}
                      </p>
                    </div>
                    <span className="whitespace-nowrap font-semibold tabular-nums">{formatEtb(order.totalSantim)}</span>
                    <ChevronRightIcon className="size-5 shrink-0 text-primary" />
                  </Link>
                </li>
              )),
            )}
          </ul>
        )}
        {list.pageCount > 1 && (
          <nav aria-label={t('orders.pages')} className="flex flex-wrap items-center justify-between gap-2">
            {filter.page > 1 ? (
              <Link href={listHref(filter, filter.page - 1)} className={textLink}>
                {t('orders.previous')}
              </Link>
            ) : (
              <span />
            )}
            <span>{t('orders.page', { page: filter.page, pages: list.pageCount })}</span>
            {filter.page < list.pageCount ? (
              <Link href={listHref(filter, filter.page + 1)} className={textLink}>
                {t('orders.next')}
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </PageMain>
    </>
  );
}
