import { useTranslations } from 'next-intl';
import { BasketIcon } from '@/components/ui/icons';
import { Price } from '@/components/ui/price';
import { SizeText } from '@/components/ui/size-text';
import { Link } from '@/i18n/navigation';
import { formatEtb } from '@/lib/money';
import type { ProductCard as ProductCardData } from '@/server/catalog';

/** Product cards in a grid: two columns on phones. */
export function ProductGrid({ products }: { products: ProductCardData[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {products.map((product) => (
        <li key={product.slug} className="flex">
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The one product card used everywhere (DESIGN.md §4): photo -> name ->
 * size -> price, in that order. The "Add" button (data-tour="add-to-cart")
 * comes with the cart in Milestone 2. Names may wrap; they are never cut off.
 */
export function ProductCard({ product }: { product: ProductCardData }) {
  const t = useTranslations('Catalog');
  return (
    <Link
      href={`/products/${product.slug}`}
      className="flex w-full flex-col overflow-hidden rounded-card border border-border bg-surface transition-colors duration-150 hover:border-primary active:border-primary-dark active:bg-background"
    >
      <ProductPhoto priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} />
      <div className="flex flex-1 flex-col gap-1 p-3">
        {/* wrap-anywhere: a word longer than the card breaks instead of being cut off. */}
        <h2 className="font-medium text-text wrap-anywhere">{product.name}</h2>
        <p className="text-sm text-text-muted">
          <SizeText value={product.sizeValue} unit={product.sizeUnit} />
        </p>
        <div className="mt-auto pt-1">
          <Price priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} />
          {!product.inStock && <p className="text-sm font-semibold text-error">{t('outOfStock')}</p>}
        </div>
      </div>
    </Link>
  );
}

type ProductPhotoProps = { priceSantim: number; oldPriceSantim: number | null; large?: boolean };

/**
 * Placeholder picture until product photos exist (`image_key`), with the
 * saving on discounted products. The saving is integer santim arithmetic.
 */
export function ProductPhoto({ priceSantim, oldPriceSantim, large = false }: ProductPhotoProps) {
  const t = useTranslations('Catalog');
  const savingSantim = oldPriceSantim === null ? 0 : oldPriceSantim - priceSantim;
  return (
    <div
      className={`relative flex w-full items-center justify-center bg-background text-text-muted ${large ? 'aspect-[4/3] rounded-card' : 'aspect-square'}`}
    >
      <BasketIcon className={large ? 'size-24' : 'size-14'} />
      {savingSantim > 0 && (
        <span className="absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-full bg-accent px-2 py-0.5 text-sm font-semibold text-text">
          {t('save', { amount: formatEtb(savingSantim) })}
        </span>
      )}
    </div>
  );
}
