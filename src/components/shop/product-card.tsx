import { useLocale, useTranslations } from 'next-intl';
import { AddToCartButton } from '@/components/cart/add-to-cart';
import { BasketIcon } from '@/components/ui/icons';
import { Price } from '@/components/ui/price';
import { SizeText } from '@/components/ui/size-text';
import { Link } from '@/i18n/navigation';
import { productImage } from '@/lib/image-url';
import { formatEtb } from '@/lib/money';
import type { ProductCard as ProductCardData } from '@/server/catalog';

// The cards of one grid row share six row tracks (subgrid): photo, name, size,
// price, Add, and the message under Add. When "Added to cart" appears under
// one card, only the last track grows, so the next card's price and button
// stay where they are. Without subgrid (older browsers) each card is a flex
// column whose price sits at the bottom.
const cardRows = 'with-subgrid:row-span-6 with-subgrid:grid with-subgrid:grid-rows-subgrid with-subgrid:gap-0';

/** Product cards in a grid: two columns on phones. */
export function ProductGrid({ products }: { products: ProductCardData[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {products.map((product) => (
        <li key={product.slug} className={`flex ${cardRows}`}>
          <ProductCard product={product} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The one product card used everywhere (DESIGN.md §4): photo -> name ->
 * size -> price -> "Add" (data-tour="add-to-cart"), in that order. The
 * product link covers the whole card except the Add button. Names may wrap;
 * they are never cut off. Made for ProductGrid, whose rows it shares.
 */
export function ProductCard({ product }: { product: ProductCardData }) {
  const t = useTranslations('Catalog');
  const cart = useTranslations('AddToCart');
  const locale = useLocale();
  return (
    <article
      className={`relative flex w-full flex-col overflow-hidden rounded-md border border-outline-variant bg-surface transition-colors duration-150 hover:border-primary has-[a:active]:border-primary-container has-[a:active]:bg-surface-container-low has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary-container ${cardRows}`}
    >
      <ProductPhoto imageKey={product.imageKey} priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} />
      <div className="flex flex-1 flex-col gap-1 p-3 with-subgrid:row-span-5 with-subgrid:grid with-subgrid:grid-rows-subgrid">
        {/* wrap-anywhere: a word longer than the card breaks instead of being cut off. */}
        <h2 className="font-medium text-on-surface wrap-anywhere">
          {/* after:inset-0 stretches the link over the card; the card shows its focus ring. */}
          <Link
            href={`/products/${product.slug}`}
            className="after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
          >
            {product.name}
          </Link>
        </h2>
        <p className="text-sm text-on-surface-variant">
          <SizeText value={product.sizeValue} unit={product.sizeUnit} />
        </p>
        {/* With subgrid this wrapper steps aside (contents): the price and Add get their own rows. */}
        <div className="mt-auto with-subgrid:contents">
          <div className="pt-1">
            <Price priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} />
          </div>
          {product.inStock ? (
            <AddToCartButton
              productId={product.id}
              locale={locale}
              labels={{
                add: cart('add'),
                adding: cart('adding'),
                addName: cart('addName', { name: product.name }),
                networkError: cart('networkError'),
              }}
            />
          ) : (
            <p className="mt-2 flex min-h-12 items-center text-sm font-semibold text-error">{t('outOfStock')}</p>
          )}
        </div>
      </div>
    </article>
  );
}

type ProductPhotoProps = {
  imageKey: string | null;
  priceSantim: number;
  oldPriceSantim: number | null;
  /** The product page's big photo (with alt text, loaded first); cards otherwise. */
  large?: { alt: string };
};

/**
 * The product's photo (or a placeholder picture when it has none), with the
 * saving on discounted products. The saving is integer santim arithmetic.
 * Card photos are 320 px WebP files of 30 KB or less, loaded lazily; the
 * product page picks the 960 px file on larger screens (DESIGN.md §8). A card's
 * photo has empty alt text: the product name, the card's link text, follows.
 */
export function ProductPhoto({ imageKey, priceSantim, oldPriceSantim, large }: ProductPhotoProps) {
  const t = useTranslations('Catalog');
  const savingSantim = oldPriceSantim === null ? 0 : oldPriceSantim - priceSantim;
  const photo = imageKey ? productImage(imageKey) : null;
  return (
    <div
      className={`relative flex w-full items-center justify-center bg-surface-container-low text-on-surface-variant ${large ? 'aspect-[4/3] rounded-md' : 'aspect-square'}`}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- files are already sized WebP; no paid image optimization (plan §5)
        <img
          src={photo.src}
          srcSet={photo.srcSet}
          sizes={large ? '(min-width: 640px) 50vw, 100vw' : '(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw'}
          width={320}
          height={320}
          alt={large?.alt ?? ''}
          loading={large ? 'eager' : 'lazy'}
          fetchPriority={large ? 'high' : undefined}
          decoding="async"
          className={`size-full object-contain ${large ? 'rounded-md' : ''}`}
        />
      ) : (
        <BasketIcon className={large ? 'size-24' : 'size-14'} />
      )}
      {savingSantim > 0 && (
        <span className="absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-full bg-accent px-2 py-0.5 text-sm font-semibold text-on-surface">
          {t('save', { amount: formatEtb(savingSantim) })}
        </span>
      )}
    </div>
  );
}
