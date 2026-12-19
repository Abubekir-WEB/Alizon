import { useLocale, useTranslations } from 'next-intl';
import { AddToCartButton } from '@/components/cart/add-to-cart';
import { BasketIcon } from '@/components/ui/icons';
import { Price } from '@/components/ui/price';
import { SizeText } from '@/components/ui/size-text';
import { badge } from '@/components/ui/styles';
import { Link } from '@/i18n/navigation';
import { productImage } from '@/lib/image-url';
import { formatEtb } from '@/lib/money';
import type { ProductCard as ProductCardData } from '@/server/catalog';

// The cards of one grid row share seven row tracks (subgrid): badge, photo,
// name, size, price, Add and the message under Add. A third line of name or a
// message under one card grows that track for the whole row, so the other
// cards' prices and buttons stay level. Without subgrid (older browsers) each
// card is a flex column whose price and button sit at the bottom.
const cardRows = 'with-subgrid:row-span-7 with-subgrid:grid with-subgrid:grid-rows-subgrid with-subgrid:gap-0';

/**
 * Product cards in a grid: two columns on phones, three from 640 px, four from 1024 px. As a
 * `shelf` (Stitch's Buy again), a row of 172 px cards that scrolls sideways below 1024 px. The
 * first `eager` photos load at once (the first row a phone sees); the rest lazily.
 */
export function ProductGrid({ products, shelf = false, eager = 0 }: { products: ProductCardData[]; shelf?: boolean; eager?: number }) {
  return (
    <ul
      className={
        shelf
          ? 'no-scrollbar -mx-page-margin flex gap-gutter-md overflow-x-auto px-page-margin pb-gutter-xs lg:mx-0 lg:grid lg:grid-cols-4 lg:overflow-visible lg:px-0 lg:pb-0'
          : 'grid grid-cols-2 gap-gutter-md sm:grid-cols-3 lg:grid-cols-4'
      }
    >
      {products.map((product, index) => (
        <li key={product.slug} className={`flex ${shelf ? 'w-43 shrink-0 lg:w-auto' : ''} ${cardRows}`}>
          <ProductCard product={product} eager={index < eager} />
        </li>
      ))}
    </ul>
  );
}

/**
 * The one product card used everywhere (DESIGN.md §4), drawn as in Stitch: Save badge, photo,
 * name, size, price, then "Add to cart" (data-tour="add-to-cart"), which becomes a − qty +
 * stepper once the product is in the cart. From 1024 px the price and a smaller "+ Add" share a
 * row and the photo is 160 px high. The product link covers the whole card except the button.
 * Names wrap; they are never cut off. Ratings and "Fresh"/"Popular" badges: no data (8.6 list).
 */
export function ProductCard({ product, eager = false }: { product: ProductCardData; eager?: boolean }) {
  const t = useTranslations('Catalog');
  const cart = useTranslations('AddToCart');
  const line = useTranslations('Cart');
  const locale = useLocale();
  const savingSantim = product.oldPriceSantim === null ? 0 : product.oldPriceSantim - product.priceSantim;
  return (
    <article
      className={`relative flex w-full flex-col rounded-md border border-outline-variant bg-surface-container-lowest p-gutter-md transition-colors duration-state-change hover:border-primary has-[a:active]:border-primary-container has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-primary ${cardRows}`}
    >
      <div>
        {savingSantim > 0 && (
          <span className={`${badge} mb-gutter-xs bg-error text-on-error`}>{t('save', { amount: formatEtb(savingSantim) })}</span>
        )}
      </div>
      <ProductPhoto imageKey={product.imageKey} eager={eager} />
      {/* wrap-anywhere: a word longer than the card breaks instead of being cut off. */}
      <h2 className="min-h-[40px] pt-gutter-xs font-title text-title-sm text-on-surface wrap-anywhere lg:min-h-0 lg:pt-gutter-sm lg:text-title-md">
        {/* after:inset-0 stretches the link over the card; the card shows its focus ring. */}
        <Link
          href={`/products/${product.slug}`}
          className="after:absolute after:inset-0 after:rounded-md after:content-[''] focus-visible:outline-none"
        >
          {product.name}
        </Link>
      </h2>
      <p className="pt-0.5 font-body text-body-sm text-on-surface-variant lg:pt-gutter-xs">
        <SizeText value={product.sizeValue} unit={product.sizeUnit} />
      </p>
      {/* Phones: price, then the button under it. From 1024 px they share one row (the wrapper
          stops stepping aside for the subgrid there). */}
      <div className="mt-auto with-subgrid:contents lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-x-gutter-sm lg:pt-gutter-xs lg:with-subgrid:row-span-3 lg:with-subgrid:flex">
        <div className="pt-gutter-xs lg:pt-0">
          <Price priceSantim={product.priceSantim} oldPriceSantim={product.oldPriceSantim} />
        </div>
        {product.inStock ? (
          <AddToCartButton
            productId={product.id}
            locale={locale}
            labels={{
              addToCart: cart('addToCart'),
              add: cart('add'),
              adding: cart('adding'),
              addName: cart('addName', { name: product.name }),
              quantity: line('quantityOf', { name: product.name }),
              decrease: line('decrease', { name: product.name }),
              increase: line('increase', { name: product.name }),
              networkError: cart('networkError'),
            }}
          />
        ) : (
          <p className="flex min-h-11 items-center pt-gutter-sm font-label text-label-md text-error lg:pt-0">{t('outOfStock')}</p>
        )}
      </div>
    </article>
  );
}

type ProductPhotoProps = {
  imageKey: string | null;
  /** A card photo in the first visible row: loaded at once, not lazily. */
  eager?: boolean;
  /** The product page's big photo, with its saving on top (alt text, loaded first); cards otherwise. */
  large?: { alt: string; priceSantim: number; oldPriceSantim: number | null };
};

/**
 * The product's photo, or a placeholder picture when it has none. Cards: 4:3 (160 px high from
 * 1024 px), cropped to fill, as in Stitch. The product page: 4:3, whole photo, with the saving
 * (integer santim arithmetic). Card photos are 320 px WebP files of 30 KB or less, loaded lazily;
 * the product page picks the 960 px file on larger screens (DESIGN.md §8). A card's photo has empty
 * alt text: the product name, the card's link text, follows.
 */
export function ProductPhoto({ imageKey, eager = false, large }: ProductPhotoProps) {
  const t = useTranslations('Catalog');
  const savingSantim = large && large.oldPriceSantim !== null ? large.oldPriceSantim - large.priceSantim : 0;
  const photo = imageKey ? productImage(imageKey) : null;
  return (
    <div
      className={`relative flex w-full items-center justify-center text-on-surface-variant ${large ? 'aspect-[4/3] rounded-md bg-surface-container-low' : 'aspect-[4/3] overflow-hidden rounded-sm bg-surface-container-low lg:aspect-auto lg:h-40'}`}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- files are already sized WebP; no paid image optimization (plan §5)
        <img
          src={photo.src}
          srcSet={photo.srcSet}
          sizes={large ? '(min-width: 640px) 50vw, 100vw' : '(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw'}
          width={320}
          height={large ? 320 : 240}
          alt={large?.alt ?? ''}
          loading={large || eager ? 'eager' : 'lazy'}
          fetchPriority={large ? 'high' : undefined}
          decoding="async"
          className={large ? 'size-full rounded-md object-contain' : 'size-full object-cover'}
        />
      ) : (
        <BasketIcon className={large ? 'size-24' : 'size-[42px]'} />
      )}
      {savingSantim > 0 && (
        <span className="absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-full bg-accent px-2 py-0.5 text-sm font-semibold text-on-surface">
          {t('save', { amount: formatEtb(savingSantim) })}
        </span>
      )}
    </div>
  );
}
