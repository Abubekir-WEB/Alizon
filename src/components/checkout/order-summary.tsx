import { useTranslations } from 'next-intl';
import { FreeDeliveryProgress, OrderCountdownText } from '@/components/cart/cart-options';
import { CartTotals, MinimumOrderNotice } from '@/components/cart/cart-totals';
import { AlertIcon } from '@/components/ui/icons';
import { SizeText } from '@/components/ui/size-text';
import { textLink } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { formatEtb } from '@/lib/money';
import type { CartView } from '@/server/cart';
import type { OrderCountdown } from '@/server/delivery-cache';

/**
 * What the order will contain, with prices, the delivery fee for the
 * shopper's area (or "from …" before one is chosen) and the total, on the
 * checkout page.
 */
export function OrderSummary({ cart, countdown = null }: { cart: CartView; countdown?: OrderCountdown | null }) {
  const t = useTranslations('Checkout');
  const lines = cart.lines.filter((line) => line.quantity > 0);
  const leftOut = cart.lines.length - lines.length;
  return (
    <section className="rounded-md border border-outline-variant bg-surface p-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold text-primary-container">{t('summaryTitle')}</h2>
        <Link href="/cart" className={textLink}>
          {t('changeCart')}
        </Link>
      </div>
      <ul className="mb-3 flex flex-col gap-2">
        {lines.map((line) => (
          <li key={line.productId} className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="wrap-anywhere">
                {t('lineQuantity', { count: line.quantity, name: line.name })}
              </p>
              <p className="text-sm text-on-surface-variant">
                <SizeText value={line.sizeValue} unit={line.sizeUnit} />
                {' · '}
                <span className="whitespace-nowrap tabular-nums">
                  {t('each', { price: formatEtb(line.unitPriceSantim) })}
                </span>
              </p>
              {line.issue === 'limited' && (
                <p className="flex items-start gap-1.5 text-sm">
                  <AlertIcon className="mt-0.5 size-4 shrink-0 text-error" />
                  {t('limited', { count: line.quantity })}
                </p>
              )}
            </div>
            <p className="shrink-0 whitespace-nowrap tabular-nums">{formatEtb(line.lineTotalSantim)}</p>
          </li>
        ))}
      </ul>
      {leftOut > 0 && (
        <p className="mb-3 flex items-start gap-1.5 text-sm">
          <AlertIcon className="mt-0.5 size-4 shrink-0 text-error" />
          {t('leftOut', { count: leftOut })}
        </p>
      )}
      <CartTotals
        subtotalSantim={cart.subtotalSantim}
        deliveryFeeSantim={cart.deliveryFeeSantim}
        totalSantim={cart.totalSantim}
        delivery={cart.zone ? { areaName: cart.zone.name } : { fromSantim: cart.lowestFeeSantim, showNote: false }}
        freeDelivery={cart.freeDeliveryShortfallSantim === 0}
      />
      <MinimumOrderNotice cart={cart} />
      <FreeDeliveryProgress cart={cart} />
      <OrderCountdownText countdown={countdown} />
    </section>
  );
}
