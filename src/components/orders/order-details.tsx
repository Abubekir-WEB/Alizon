import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { CartTotals } from '@/components/cart/cart-totals';
import { StoreContactLinks } from '@/components/shop/store-contact-links';
import { reorderAction } from '@/actions/orders';
import type { PayCode } from '@/actions/payments';
import { CheckIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { outlineButton, textLink } from '@/components/ui/styles';
import { deliveryDayText, deliveryTimeText, momentText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import type { OrderView } from '@/server/orders';
import { PaymentPanel } from './payment-panel';

/** An order, as its customer sees it: status, products, totals and delivery details. */
export function OrderDetails({ order, placed, pay }: { order: OrderView; placed: boolean; pay?: PayCode }) {
  const t = useTranslations('OrderPage');
  const delivery = useTranslations('Delivery');
  const locale = useLocale();
  const number = formatOrderNumber(order.number);
  return (
    <>
      {placed && (
        <div className="mb-4 flex items-start gap-2 rounded-md border-2 border-primary bg-surface p-3">
          <CheckIcon className="mt-0.5 size-6 shrink-0 text-primary" />
          <div>
            <p className="text-lg font-semibold text-on-surface">{t('placedTitle')}</p>
            <p>{t(`placedByMethod.${order.payment.method}`)}</p>
            <p className="mt-1" data-tour="order-number">
              {t('keepNumber', { number })}
            </p>
          </div>
        </div>
      )}
      <h1 className="text-2xl font-semibold text-primary-container">
        {/* One message, so each language can place the number where its grammar wants it. */}
        {t.rich('heading', {
          number,
          nowrap: (chunks) => (
            <span className="whitespace-nowrap tabular-nums" data-tour={placed ? undefined : 'order-number'}>
              {chunks}
            </span>
          ),
        })}
      </h1>
      <section data-tour="order-status" aria-labelledby="order-status" className="mb-4">
        <p id="order-status" className="text-lg">
          {t('statusLabel')} <strong>{t(`status.${order.status}`)}</strong>
        </p>
        {order.timeline.length > 0 && (
          <>
            <h2 className="mt-2 font-semibold text-primary-container">{t('timelineTitle')}</h2>
            <ol className="mt-1 flex flex-col gap-2">
              {order.timeline.map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="border-l-2 border-primary pl-3">
                  <p className="font-semibold">{entry.placed ? t('timelinePlaced') : t(`status.${entry.status}`)}</p>
                  <p className="text-sm text-on-surface-variant">{momentText(delivery, locale, new Date(entry.at))}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <PaymentPanel order={order} locale={locale} pay={pay} />

      <section className="mb-4 rounded-md border border-outline-variant bg-surface p-3">
        <h2 className="mb-2 text-xl font-semibold text-primary-container">{t('itemsTitle')}</h2>
        <ul className="mb-3 flex flex-col gap-2">
          {order.items.map((item) => (
            <li key={item.productId} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="wrap-anywhere">{t('lineQuantity', { count: item.quantity, name: item.name })}</p>
                <p className="text-sm text-on-surface-variant">
                  <SizeText value={item.sizeValue} unit={item.sizeUnit} />
                  {' · '}
                  <span className="whitespace-nowrap tabular-nums">
                    {t('each', { price: formatEtb(item.unitPriceSantim) })}
                  </span>
                </p>
              </div>
              <p className="shrink-0 whitespace-nowrap tabular-nums">{formatEtb(item.lineTotalSantim)}</p>
            </li>
          ))}
        </ul>
        <CartTotals
          subtotalSantim={order.subtotalSantim}
          deliveryFeeSantim={order.deliveryFeeSantim}
          totalSantim={order.totalSantim}
          delivery={{ areaName: order.delivery?.zoneName ?? null }}
        />
        {/* Always answers with a redirect to the cart (this page streams; see isPlainFormPost). */}
        <form action={reorderAction} className="mt-3 flex flex-col gap-1">
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="number" value={order.number} />
          <button type="submit" className={outlineButton}>
            {t('reorder')}
          </button>
          <p className="text-sm text-on-surface-variant">{t('reorderHint')}</p>
        </form>
        <Link
          href={{ pathname: '/lists/add', query: { order: order.number } }}
          prefetch={false}
          className={`${textLink} mt-2`}
        >
          {t('saveAsList')}
        </Link>
      </section>

      <section className="mb-6 rounded-md border border-outline-variant bg-surface p-3">
        <h2 className="mb-2 text-xl font-semibold text-primary-container">{t('deliveryTitle')}</h2>
        <dl className="flex flex-col gap-2">
          {order.delivery && (
            <>
              <Detail term={t('deliveryTime')}>
                {delivery('slot', {
                  date: deliveryDayText(delivery, locale, order.delivery.date),
                  time: deliveryTimeText(delivery, locale, order.delivery),
                })}
              </Detail>
              <Detail term={t('area')}>{order.delivery.zoneName}</Detail>
            </>
          )}
          <Detail term={t('paymentMethod')}>{t(`method.${order.paymentMethod}`)}</Detail>
          <Detail term={t('name')}>{order.customerName}</Detail>
          <Detail term={t('phone')}>
            <span className="tabular-nums">{order.phoneMasked}</span>
          </Detail>
          <Detail term={t('address')}>
            <span className="whitespace-pre-line">{order.deliveryAddress}</span>
          </Detail>
          <Detail term={t('landmark')}>{order.deliveryLandmark}</Detail>
          {order.notes && (
            <Detail term={t('notes')}>
              <span className="whitespace-pre-line">{order.notes}</span>
            </Detail>
          )}
        </dl>
      </section>

      {(order.contact.phone || order.contact.telegram) && (
        <section aria-labelledby="contact-store" className="mb-6 rounded-md border border-outline-variant bg-surface p-3">
          <h2 id="contact-store" className="mb-2 text-xl font-semibold text-primary-container">
            {t('contact.title')}
          </h2>
          <StoreContactLinks contact={order.contact} />
        </section>
      )}

      <Link href="/" className={`${outlineButton} mb-8`}>
        {t('continueShopping')}
      </Link>
    </>
  );
}

function Detail({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-sm text-on-surface-variant">{term}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}
