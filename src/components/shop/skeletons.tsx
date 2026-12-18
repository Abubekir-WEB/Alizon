import { useTranslations } from 'next-intl';

// Placeholders shown while page content streams in, e.g. right after tapping a
// link before the product data arrives. Only the product grid's pulses (Stitch), and only when
// the shopper has not asked for less motion; the others are still (DESIGN.md §8).

function Loading({ children }: { children: React.ReactNode }) {
  const t = useTranslations('Common');
  return (
    <div role="status">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

const pulse = 'bg-surface-container motion-safe:animate-pulse';

/**
 * Product cards while they load (Stitch's skeleton: photo, two lines, button), pulsing unless the
 * shopper asked for less motion. Buttons are 44 px like the real ones.
 */
export function ProductGridSkeleton() {
  return (
    <Loading>
      <div className={`mb-3 h-12 w-2/3 rounded-md ${pulse}`} />
      <div className={`mb-4 h-8 w-1/2 rounded-md ${pulse}`} />
      <div className="grid grid-cols-2 gap-gutter-md sm:grid-cols-3 lg:grid-cols-4">
        {['w-4/5', 'w-3/4', 'w-4/5', 'w-3/4'].map((width, i) => (
          <div key={i} className="flex flex-col gap-gutter-xs rounded-md border border-outline-variant p-gutter-md">
            <div className={`aspect-[4/3] w-full rounded-sm lg:aspect-auto lg:h-40 ${pulse}`} />
            <div className={`h-4 ${width} rounded ${pulse}`} />
            <div className={`h-3 w-1/2 rounded ${pulse}`} />
            <div className={`mt-gutter-xs h-11 w-full rounded-full ${pulse}`} />
          </div>
        ))}
      </div>
    </Loading>
  );
}

export function CartSkeleton() {
  return (
    <Loading>
      <div className="mt-2 mb-3 h-6 w-1/3 rounded-md bg-outline-variant" />
      <div className="mb-6 h-56 w-full rounded-md bg-outline-variant" />
      <div className="h-28 w-full rounded-md bg-outline-variant" />
    </Loading>
  );
}

export function CheckoutSkeleton() {
  return (
    <Loading>
      <div className="mb-6 h-48 w-full rounded-md bg-outline-variant" />
      <div className="mb-3 h-8 w-1/2 rounded-md bg-outline-variant" />
      <div className="mb-3 h-12 w-full rounded-md bg-outline-variant" />
      <div className="h-12 w-full rounded-md bg-outline-variant" />
    </Loading>
  );
}

/** The delivery times on the checkout page, while they load. */
export function DeliveryTimesSkeleton() {
  return (
    <Loading>
      <div className="mb-2 h-6 w-1/2 rounded-md bg-outline-variant" />
      <div className="mb-2 h-12 w-full rounded-md bg-outline-variant" />
      <div className="h-12 w-full rounded-md bg-outline-variant" />
    </Loading>
  );
}

export function OrderSkeleton() {
  return (
    <Loading>
      <div className="mb-3 h-8 w-2/3 rounded-md bg-outline-variant" />
      <div className="mb-4 h-6 w-1/3 rounded-md bg-outline-variant" />
      <div className="mb-4 h-48 w-full rounded-md bg-outline-variant" />
      <div className="h-40 w-full rounded-md bg-outline-variant" />
    </Loading>
  );
}

export function ProductDetailsSkeleton() {
  return (
    <Loading>
      <div className="mb-3 h-12 w-2/3 rounded-md bg-outline-variant" />
      <div className="mb-4 aspect-[4/3] w-full rounded-md bg-outline-variant" />
      <div className="mb-2 h-8 w-3/4 rounded-md bg-outline-variant" />
      <div className="h-8 w-1/3 rounded-md bg-outline-variant" />
    </Loading>
  );
}
