import { useLocale, useTranslations } from 'next-intl';
import { SearchIcon } from '@/components/ui/icons';
import { getPathname } from '@/i18n/navigation';

/**
 * Product search in the header: a plain GET form to /{locale}/search, so it
 * works without JavaScript and costs no extra data. The input carries
 * `data-tour="search"` for the planned guided tour (DESIGN.md §10).
 * Named with aria-label, not <label for=id>: Next.js keeps visited pages in the
 * DOM (hidden), so a fixed id would repeat and the label could name a hidden copy.
 */
export function SearchForm({ defaultValue }: { defaultValue?: string }) {
  const locale = useLocale();
  const t = useTranslations('Header');

  return (
    <form action={getPathname({ href: '/search', locale })} method="get" role="search" className="flex gap-2">
      <input
        aria-label={t('searchLabel')}
        name="q"
        type="search"
        data-tour="search"
        defaultValue={defaultValue}
        placeholder={t('searchPlaceholder')}
        enterKeyHint="search"
        autoComplete="off"
        maxLength={100}
        className="min-h-12 min-w-0 flex-1 rounded-md border border-outline bg-surface px-3 text-on-surface placeholder:text-on-surface-variant"
      />
      {/* Outline style: the one filled button per screen is kept for the main action. */}
      <button
        type="submit"
        className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-md border-2 border-primary bg-surface px-3 font-semibold text-primary hover:bg-surface-container-low active:border-primary-container active:text-primary-container"
      >
        <SearchIcon className="size-5 shrink-0" />
        {t('searchButton')}
      </button>
    </form>
  );
}
