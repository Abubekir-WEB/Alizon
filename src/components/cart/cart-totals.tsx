import { useTranslations } from 'next-intl';
import { AlertIcon } from '@/components/ui/icons';
import { formatEtb, formatEtbInText } from '@/lib/money';
import type { PricedCart } from '@/server/cart';
import { ProgressBar } from './cart-options';

type Props = {
  subtotalSantim: number;
  deliveryFeeSantim: number;
  totalSantim: number;
  /**
   * What the fee is for: the delivery area's name (null on orders placed
   * before delivery areas), or, before the shopper has chosen an area, the
   * lowest fee of any area ("from …"; null when no area is served). The total
   * then leaves the fee out and says so. `showNote`: say the area is chosen at
   * checkout (the cart page; the checkout page shows the area choice itself).
   */
  delivery: { areaName: string | null } | { fromSantim: number | null; showNote: boolean };
  /** The area's free delivery applies: the fee says "Free". */
  freeDelivery?: boolean;
};

/** Subtotal, delivery fee and total, on the cart, checkout and order pages (DESIGN.md §7). */
export function CartTotals({ subtotalSantim, deliveryFeeSantim, totalSantim, delivery, freeDelivery = false }: Props) {
  const t = useTranslations('Cart');
  const row = 'flex items-baseline justify-between gap-x-3';
  const amount = 'whitespace-nowrap tabular-nums';
  const areaChosen = 'areaName' in delivery;
  return (
    <dl className="flex flex-col gap-1">
      <div className={row}>
        <dt>{t('subtotal')}</dt>
        <dd className={amount}>{formatEtb(subtotalSantim)}</dd>
      </div>
      <div data-tour="delivery-fee" className={`${row} flex-wrap`}>
        <dt className="min-w-0">
          {areaChosen && delivery.areaName ? t('deliveryFeeFor', { area: delivery.areaName }) : t('deliveryFee')}
        </dt>
        {areaChosen ? (
          <dd className={amount}>{freeDelivery ? t('free') : formatEtb(deliveryFeeSantim)}</dd>
        ) : (
          <>
            <dd className={amount}>
              {delivery.fromSantim === null
                ? '–'
                : t('deliveryFrom', {
                    fee: formatEtbInText(delivery.fromSantim),
                  })}
            </dd>
            {delivery.showNote && <dd className="basis-full text-sm text-on-surface-variant">{t('deliveryNote')}</dd>}
          </>
        )}
      </div>
      <div className={`${row} mt-1 border-t border-outline-variant pt-2 text-lg font-semibold`}>
        <dt>{areaChosen ? t('total') : t('totalBeforeDelivery')}</dt>
        <dd className={amount}>{formatEtb(totalSantim)}</dd>
      </div>
    </dl>
  );
}

/** The delivery area's minimum order isn't reached yet: by how much (cart and checkout pages). */
export function MinimumOrderNotice({ cart }: { cart: Pick<PricedCart, 'zone' | 'shortfallSantim'> }) {
  const t = useTranslations('Cart');
  if (!cart.zone || cart.shortfallSantim <= 0) return null;
  const minimum = cart.zone.minimumOrderSantim;
  return (
    <div className="mt-3">
      <p id="minimum-order-text" className="flex items-start gap-1.5 font-semibold">
        <AlertIcon className="mt-0.5 size-5 shrink-0 text-error" />
        {t('belowMinimum', {
          area: cart.zone.name,
          minimum: formatEtbInText(minimum),
          shortfall: formatEtbInText(cart.shortfallSantim),
        })}
      </p>
      <ProgressBar value={minimum - cart.shortfallSantim} max={minimum} labelId="minimum-order-text" />
    </div>
  );
}
