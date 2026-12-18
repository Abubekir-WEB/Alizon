import { useTranslations } from 'next-intl';
import { formatEtb } from '@/lib/money';

type PriceProps = {
  priceSantim: number;
  oldPriceSantim?: number | null;
  /** Larger text on the product page. */
  large?: boolean;
};

/**
 * The price, always in the same style (DESIGN.md §7): `text`, semibold,
 * 18px or more. A discount shows the old price struck through in
 * `text-muted`; screen readers hear "Was ETB …" instead of a struck number.
 */
export function Price({ priceSantim, oldPriceSantim, large = false }: PriceProps) {
  const t = useTranslations('Catalog');
  return (
    <p className="flex flex-wrap items-baseline gap-x-2">
      {/* tabular-nums: every digit is the same width, so prices line up across cards. */}
      <span className={`${large ? 'text-2xl' : 'text-lg'} whitespace-nowrap font-semibold text-on-surface tabular-nums`}>
        {formatEtb(priceSantim)}
      </span>
      {oldPriceSantim != null && (
        <span className="whitespace-nowrap text-sm text-on-surface-variant tabular-nums">
          <span className="sr-only">{t('oldPrice', { price: formatEtb(oldPriceSantim) })}</span>
          <s aria-hidden="true">{formatEtb(oldPriceSantim)}</s>
        </span>
      )}
    </p>
  );
}
