import { useTranslations } from 'next-intl';
import { productImage } from '@/lib/image-url';
import type { ProductDetails } from '@/server/catalog';
import { ProductPhoto } from './product-card';

/**
 * The product page's photo: with extra photos, a strip that scrolls sideways
 * (CSS scroll snap: swipe on a phone) and thumbnails that jump to each photo
 * (links to #photo-N). No script, no autoplay. One photo: just that photo.
 */
export function ProductGallery({ product }: { product: ProductDetails }) {
  const t = useTranslations('Catalog');
  const main = (
    <ProductPhoto
      imageKey={product.imageKey}
      priceSantim={product.priceSantim}
      oldPriceSantim={product.oldPriceSantim}
      large={{ alt: product.name }}
    />
  );
  if (!product.imageKey || product.extraImageKeys.length === 0) return main;

  const keys = [product.imageKey, ...product.extraImageKeys];
  return (
    <div className="min-w-0">
      <ul aria-label={t('photos')} className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-md">
        {keys.map((key, index) => (
          <li key={key} id={`photo-${index + 1}`} className="w-full shrink-0 snap-center">
            {index === 0 ? (
              main
            ) : (
              <div className="flex aspect-[4/3] w-full items-center justify-center rounded-md bg-surface-container-low">
                {/* eslint-disable-next-line @next/next/no-img-element -- files are already sized WebP */}
                <img
                  {...productImage(key)}
                  sizes="(min-width: 640px) 50vw, 100vw"
                  width={320}
                  height={320}
                  alt={t('photoNumber', { name: product.name, number: index + 1, total: keys.length })}
                  loading="lazy"
                  decoding="async"
                  className="size-full rounded-md object-contain"
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      <ul className="mt-2 flex gap-2 overflow-x-auto">
        {keys.map((key, index) => (
          <li key={key} className="shrink-0">
            <a
              href={`#photo-${index + 1}`}
              className="flex size-16 items-center justify-center overflow-hidden rounded-md border border-outline-variant bg-surface-container-low hover:border-primary focus-visible:outline-2 focus-visible:outline-primary-container"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- the small (320 px) WebP file */}
              <img
                src={productImage(key).src}
                width={64}
                height={64}
                alt={t('showPhoto', { number: index + 1 })}
                loading="lazy"
                decoding="async"
                className="size-full object-contain"
              />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
