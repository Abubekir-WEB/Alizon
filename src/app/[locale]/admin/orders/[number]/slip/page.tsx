import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { adminContext, requireAdmin } from '@/actions/admin/session';
import { deliveryText } from '@/components/admin/order-parts';
import { PrintButton } from '@/components/admin/print-button';
import { PageMain } from '@/components/shop/page-main';
import { SizeText } from '@/components/ui/size-text';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import { formatEthiopianMobile } from '@/lib/phone';
import { getAdminOrder } from '@/server/admin/orders';

export async function generateMetadata({ params }: PageProps<'/[locale]/admin/orders/[number]/slip'>): Promise<Metadata> {
  const t = await getTranslations('Admin');
  const { number } = await params;
  return { title: t('slip.title', { number: formatOrderNumber(number.toUpperCase().slice(0, 8)) }) };
}

/**
 * The packing slip: what to pack, with a box to tick per line, and where it
 * goes. Black on white, no header, so it prints cleanly on any printer (and
 * reads on a phone).
 */
export default async function PackingSlipPage({ params }: PageProps<'/[locale]/admin/orders/[number]/slip'>) {
  await requireAdmin('orders.view');
  const t = await getTranslations('Admin');
  const order = await getAdminOrder({ number: (await params).number }, await adminContext());
  if (!order) notFound();
  const paid = order.payment !== null || ['paid', 'packing', 'out_for_delivery', 'delivered'].includes(order.status);

  return (
    <PageMain className="mx-auto flex max-w-2xl flex-col gap-4 bg-surface px-4 pb-12 pt-4 print:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/admin/orders/${order.number}`} className={textLink}>
          {t('slip.back')}
        </Link>
        <PrintButton label={t('slip.print')} />
      </div>
      <div className="flex items-baseline justify-between gap-2 border-b-2 border-on-surface pb-2">
        <h1 className="text-2xl font-semibold">{t('slip.title', { number: formatOrderNumber(order.number) })}</h1>
        <span translate="no" className="font-semibold">
          Alizon
        </span>
      </div>
      {!paid && <p className="rounded-md border-2 border-error p-2 font-semibold text-error">{t('slip.unpaid')}</p>}
      {order.status === 'cancelled' && (
        <p className="rounded-md border-2 border-error p-2 font-semibold text-error">{t('status.cancelled')}</p>
      )}
      <section className="flex flex-col gap-1">
        <p className="text-lg font-semibold">
          {order.delivery
            ? t('orders.deliveryAt', { time: await deliveryText(order.delivery), zone: order.delivery.zoneName })
            : t('orders.noDelivery')}
        </p>
        <p className="font-semibold">
          {order.customerName} · <span className="tabular-nums">{formatEthiopianMobile(order.customerPhone)}</span>
        </p>
        <p>{order.deliveryAddress}</p>
        <p>{order.deliveryLandmark}</p>
        {order.notes && <p className="whitespace-pre-line italic">{order.notes}</p>}
      </section>
      <table className="w-full border-collapse">
        <thead>
          <tr className="border-b-2 border-on-surface text-left text-sm">
            <th scope="col" className="whitespace-nowrap py-1 pr-3">
              {t('slip.packed')}
            </th>
            <th scope="col" className="py-1">
              {t('order.items')}
            </th>
            <th scope="col" className="py-1 text-right">
              {t('order.total')}
            </th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item) => (
            <tr key={item.productId} className="border-b border-outline align-top">
              <td className="py-2">
                <span aria-hidden="true" className="inline-block size-6 rounded-sm border-2 border-on-surface" />
              </td>
              <td className="py-2">
                <span className="text-lg font-semibold tabular-nums">{t('order.quantity', { quantity: item.quantity })}</span>{' '}
                {item.name} (<SizeText value={item.sizeValue} unit={item.sizeUnit} />)
                <br />
                <span className="text-sm">{item.replaceIfOut ? t('order.replaceIfOut') : t('order.refundIfOut')}</span>
              </td>
              <td className="whitespace-nowrap py-2 text-right tabular-nums">{formatEtb(item.lineTotalSantim)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td />
            <td className="py-1">{t('order.fee')}</td>
            <td className="whitespace-nowrap py-1 text-right tabular-nums">{formatEtb(order.deliveryFeeSantim)}</td>
          </tr>
          <tr className="font-semibold">
            <td />
            <td className="py-1">{t('order.total')}</td>
            <td className="whitespace-nowrap py-1 text-right tabular-nums">{formatEtb(order.totalSantim)}</td>
          </tr>
        </tfoot>
      </table>
    </PageMain>
  );
}
