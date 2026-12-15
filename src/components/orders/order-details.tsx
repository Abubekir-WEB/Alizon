import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { CartTotals } from '@/components/cart/cart-totals';
import type { PayCode } from '@/actions/payments';
import { CheckIcon, PhoneIcon, SendIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { outlineButton } from '@/components/ui/styles';
import { deliveryDayText, deliveryTimeText, momentText } from '@/i18n/delivery-text';
import { Link } from '@/i18n/navigation';
import { formatEtb } from '@/lib/money';
import { formatOrderNumber } from '@/lib/order-number';
import { formatEthiopianMobile } from '@/lib/phone';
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
        <div className="mb-4 flex items-start gap-2 rounded-card border-2 border-success bg-surface p-3">
          <CheckIcon className="mt-0.5 size-6 shrink-0 text-success" />
          <div>
            <p className="text-lg font-semibold text-text">{t('placedTitle')}</p>
            <p>{t(`placedByMethod.${order.payment.method}`)}</p>
            <p className="mt-1" data-tour="order-number">
              {t('keepNumber', { number })}
            </p>
          </div>
        </div>
      )}
      <h1 className="text-2xl font-semibold text-primary-dark">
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
            <h2 className="mt-2 font-semibold text-primary-dark">{t('timelineTitle')}</h2>
            <ol className="mt-1 flex flex-col gap-2">
              {order.timeline.map((entry, index) => (
                <li key={`${entry.at}-${index}`} className="border-l-2 border-primary pl-3">
                  <p className="font-semibold">{entry.placed ? t('timelinePlaced') : t(`status.${entry.status}`)}</p>
                  <p className="text-sm text-text-muted">{momentText(delivery, locale, new Date(entry.at))}</p>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      <PaymentPanel order={order} locale={locale} pay={pay} />

      <section className="mb-4 rounded-card border border-border bg-surface p-3">
        <h2 className="mb-2 text-xl font-semibold text-primary-dark">{t('itemsTitle')}</h2>
        <ul className="mb-3 flex flex-col gap-2">
          {order.items.map((item) => (
            <li key={item.productId} className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="wrap-anywhere">{t('lineQuantity', { count: item.quantity, name: item.name })}</p>
                <p className="text-sm text-text-muted">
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
      </section>

      <section className="mb-6 rounded-card border border-border bg-surface p-3">
        <h2 className="mb-2 text-xl font-semibold text-primary-dark">{t('deliveryTitle')}</h2>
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
        <section aria-labelledby="contact-store" className="mb-6 rounded-card border border-border bg-surface p-3">
          <h2 id="contact-store" className="mb-2 text-xl font-semibold text-primary-dark">
            {t('contact.title')}
          </h2>
          <div className="flex flex-wrap gap-2">
            {order.contact.phone && (
              <a href={`tel:${order.contact.phone}`} className={outlineButton}>
                <PhoneIcon className="size-5 shrink-0" />
                {t('contact.call', { phone: formatEthiopianMobile(order.contact.phone) })}
              </a>
            )}
            {order.contact.telegram && (
              <a href={`https://t.me/${order.contact.telegram}`} rel="noopener noreferrer" className={outlineButton}>
                <SendIcon className="size-5 shrink-0" />
                {t('contact.telegram')}
              </a>
            )}
          </div>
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
      <dt className="text-sm text-text-muted">{term}</dt>
      <dd className="wrap-anywhere">{children}</dd>
    </div>
  );
}
