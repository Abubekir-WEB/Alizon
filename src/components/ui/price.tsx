import { useTranslations } from 'next-intl';
import { formatEtb } from '@/lib/money';

type PriceProps = {
  priceSantim: number;
  oldPriceSantim?: number | null;
  /** Larger text on the product page. */
  large?: boolean;
};

/**
 * The price (DESIGN.md §7). Cards use Stitch's mono price, green from 1024 px; the product page's
 * is larger. A discount shows the old price struck through in `on-surface-variant`; screen readers
 * hear "Was ETB …" instead of a struck number.
 */
export function Price({ priceSantim, oldPriceSantim, large = false }: PriceProps) {
  const t = useTranslations('Catalog');
  return (
    <p className={`flex flex-wrap items-baseline ${large ? 'gap-x-2' : 'gap-x-gutter-xs'}`}>
      {/* tabular-nums: every digit is the same width, so prices line up across cards. */}
      <span
        className={`whitespace-nowrap tabular-nums ${large ? 'text-2xl font-semibold text-on-surface' : 'font-mono text-mono-price text-on-surface lg:text-primary'}`}
      >
        {formatEtb(priceSantim)}
      </span>
      {oldPriceSantim != null && (
        <span className={`whitespace-nowrap text-on-surface-variant tabular-nums ${large ? 'text-sm' : 'font-body text-body-sm'}`}>
          <span className="sr-only">{t('oldPrice', { price: formatEtb(oldPriceSantim) })}</span>
          <s aria-hidden="true">{formatEtb(oldPriceSantim)}</s>
        </span>
      )}
    </p>
  );
}
