import { useTranslations } from 'next-intl';
import { formatEtb } from '@/lib/money';

type Props = { subtotalSantim: number; deliveryFeeSantim: number; totalSantim: number };

/** Subtotal, delivery fee and total, on the cart, checkout and order pages (DESIGN.md §7). */
export function CartTotals({ subtotalSantim, deliveryFeeSantim, totalSantim }: Props) {
  const t = useTranslations('Cart');
  const row = 'flex items-baseline justify-between gap-3';
  const amount = 'whitespace-nowrap tabular-nums';
  return (
    <dl className="flex flex-col gap-1">
      <div className={row}>
        <dt>{t('subtotal')}</dt>
        <dd className={amount}>{formatEtb(subtotalSantim)}</dd>
      </div>
      <div className={row}>
        <dt>{t('deliveryFee')}</dt>
        <dd className={amount}>{formatEtb(deliveryFeeSantim)}</dd>
      </div>
      <div className={`${row} mt-1 border-t border-border pt-2 text-lg font-semibold`}>
        <dt>{t('total')}</dt>
        <dd className={amount}>{formatEtb(totalSantim)}</dd>
      </div>
    </dl>
  );
}
