import { useTranslations } from 'next-intl';

// Placeholders shown while page content streams in, e.g. right after tapping a
// link before the product data arrives. No animation (DESIGN.md §8).

function Loading({ children }: { children: React.ReactNode }) {
  const t = useTranslations('Common');
  return (
    <div role="status">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function ProductGridSkeleton() {
  return (
    <Loading>
      <div className="mb-3 h-12 w-2/3 rounded-card bg-border" />
      <div className="mb-4 h-8 w-1/2 rounded-card bg-border" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="aspect-[3/4] rounded-card bg-border" />
        ))}
      </div>
    </Loading>
  );
}

export function ProductDetailsSkeleton() {
  return (
    <Loading>
      <div className="mb-3 h-12 w-2/3 rounded-card bg-border" />
      <div className="mb-4 aspect-[4/3] w-full rounded-card bg-border" />
      <div className="mb-2 h-8 w-3/4 rounded-card bg-border" />
      <div className="h-8 w-1/3 rounded-card bg-border" />
    </Loading>
  );
}
