import { useTranslations } from 'next-intl';

// Placeholders shown while an admin page's signed-in parts stream in. Same
// sizes as the real header and list, no animation (DESIGN.md §8).

export function AdminHeaderSkeleton() {
  return (
    <header aria-hidden="true" className="border-b border-outline-variant bg-surface">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-2 px-4">
        <span translate="no" className="flex min-h-12 items-center text-xl font-semibold text-primary">
          Alizon
        </span>
        <span className="h-8 w-28 rounded-md bg-outline-variant" />
        <span className="mb-2 h-5 w-2/3 rounded-md bg-outline-variant" />
      </div>
    </header>
  );
}

export function AdminListSkeleton() {
  const t = useTranslations('Common');
  return (
    <div role="status">
      <span className="sr-only">{t('loading')}</span>
      <div aria-hidden="true" className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          <div className="h-12 w-40 rounded-md bg-outline-variant" />
          <div className="h-12 w-48 rounded-md bg-outline-variant" />
        </div>
        <div className="h-72 rounded-md bg-outline-variant" />
        <div className="h-6 w-32 rounded-md bg-outline-variant" />
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-20 rounded-md bg-outline-variant" />
        ))}
      </div>
    </div>
  );
}
