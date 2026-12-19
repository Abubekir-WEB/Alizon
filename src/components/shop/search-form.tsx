import { useLocale, useTranslations } from 'next-intl';
import { SearchIcon } from '@/components/ui/icons';
import { getPathname } from '@/i18n/navigation';

/**
 * Product search in the header, Stitch's search pill: a plain GET form to
 * /{locale}/search, sent with Enter or the keyboard's search key, so it works
 * without JavaScript and costs no extra data. The input carries
 * `data-tour="search"` for the guided tour (DESIGN.md §10).
 * Named with aria-label, not <label for=id>: Next.js keeps visited pages in the
 * DOM (hidden), so a fixed id would repeat and the label could name a hidden copy.
 */
export function SearchForm({ defaultValue }: { defaultValue?: string }) {
  const locale = useLocale();
  const t = useTranslations('Header');

  return (
    <form
      action={getPathname({ href: '/search', locale })}
      method="get"
      role="search"
      className="flex min-h-11 min-w-0 flex-1 items-center gap-gutter-sm rounded-full border border-outline-variant bg-surface-container-low px-gutter-md focus-within:border-primary focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary"
    >
      <SearchIcon className="size-5 shrink-0 text-on-surface-variant" />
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
        className="min-h-11 w-full min-w-0 bg-transparent font-body text-body-md text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none"
      />
    </form>
  );
}
