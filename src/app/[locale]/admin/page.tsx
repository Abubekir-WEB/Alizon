import type { Metadata } from 'next';
import type { Locale } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { AdminHeader } from '@/components/admin/admin-header';
import { Notice } from '@/components/admin/notice';
import { queryCode } from '@/components/admin/query';
import { PageMain } from '@/components/shop/page-main';
import { textLink } from '@/components/ui/styles';
import { deliveryDayText, deliveryTimeText, momentText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { LOW_STOCK } from '@/server/admin/catalog';
import { getDashboard } from '@/server/admin/dashboard';
import { can } from '@/server/admin/permissions';

const tileLink = `${textLink} self-start`;
const listLink = 'inline-flex min-h-12 items-center text-primary underline underline-offset-4 hover:text-primary-container';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('Admin');
  return { title: t('dashboard.title') };
}

/**
 * The admin's start page: today's orders, orders waiting for payment, low
 * stock and busy delivery times. `?denied=1`: an admin page their role can't
 * open sent them here.
 */
export default async function AdminDashboardPage({ searchParams }: PageProps<'/[locale]/admin'>) {
  const admin = await requireAdmin('orders.view');
  const locale = (await getLocale()) as Locale;
  const t = await getTranslations('Admin');
  const delivery = await getTranslations('Delivery');
  const denied = queryCode(await searchParams, 'denied', ['1']);
  const board = await getDashboard({}, await adminContext());
  const mayManageDelivery = can(admin.role, 'delivery.manage');

  return (
    <>
      <AdminHeader admin={admin} path="/admin" />
      <PageMain className="mx-auto flex max-w-5xl flex-col gap-4 px-4 pb-12 pt-4">
        <h1 className="text-2xl font-semibold text-primary-container">{t('dashboard.title')}</h1>
        {denied && <Notice tone="problem">{t('dashboard.denied')}</Notice>}
        <p>{t('dashboard.welcome', { name: admin.name })}</p>

        <ul className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 lg:grid-cols-3">
          <Tile
            label={t('dashboard.ordersToday')}
            value={board.ordersToday}
            link={<Link href="/admin/orders" className={tileLink}>{t('dashboard.seeOrders')}</Link>}
          />
          <Tile
            label={t('dashboard.waiting')}
            value={board.waitingPayment}
            detail={
              board.oldestWaiting
                ? t('dashboard.oldest', { time: momentText(delivery, locale, board.oldestWaiting, board.today) })
                : undefined
            }
            link={
              <Link href={{ pathname: '/admin/orders', query: { status: 'pending_payment' } }} className={tileLink}>
                {t('dashboard.seeWaiting')}
              </Link>
            }
          />
          <Tile
            label={t('dashboard.paymentsToReview')}
            value={board.paymentsToReview}
            link={<Link href="/admin/payments" className={tileLink}>{t('dashboard.seePayments')}</Link>}
          />
          <Tile
            label={t('products.shows.low', { low: LOW_STOCK })}
            value={board.lowStock}
            link={
              <Link href={{ pathname: '/admin/products', query: { show: 'low' } }} className={tileLink}>
                {t('dashboard.seeLowStock')}
              </Link>
            }
          />
        </ul>

        <section aria-labelledby="busy-heading" className="flex flex-col gap-2 rounded-md border border-outline-variant bg-surface p-4">
          <h2 id="busy-heading" className="text-lg font-semibold">
            {t('dashboard.busy')}
          </h2>
          {board.busySlots.length === 0 ? (
            <p className="text-on-surface-variant">{t('dashboard.busyNone')}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-outline-variant">
              {board.busySlots.map((slot) => {
                const text = (
                  <>
                    {deliveryDayText(delivery, locale, slot.date, board.today)} · {deliveryTimeText(delivery, locale, slot)}
                  </>
                );
                return (
                  <li key={slot.id} className="flex flex-col py-2">
                    {mayManageDelivery ? (
                      <Link href={{ pathname: '/admin/slots', query: { date: slot.date } }} className={listLink}>
                        {text}
                      </Link>
                    ) : (
                      <span className="font-semibold">{text}</span>
                    )}
                    <span className="text-sm">
                      {t('slots.places', { taken: slot.placesTaken, capacity: slot.capacity })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </PageMain>
    </>
  );
}

function Tile({ label, value, detail, link }: { label: string; value: number; detail?: string; link: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 rounded-md border border-outline-variant bg-surface p-4">
      <span className="font-semibold">{label}</span>
      <span className="text-3xl font-semibold text-primary-container tabular-nums">{value}</span>
      {detail && <span className="text-sm text-on-surface-variant">{detail}</span>}
      {link}
    </li>
  );
}
