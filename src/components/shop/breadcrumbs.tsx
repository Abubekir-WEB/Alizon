import { useTranslations } from 'next-intl';
import { ChevronRightIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';

type Crumb = { href: string; label: string };

/** Links back up the catalog: Home > Category. The current page is not repeated. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  const t = useTranslations('Catalog');
  const crumbs = [{ href: '/', label: t('home') }, ...items];
  return (
    <nav aria-label={t('breadcrumbLabel')}>
      <ol className="flex flex-wrap items-center gap-x-1">
        {crumbs.map((crumb, i) => (
          <li key={crumb.href} className="flex items-center gap-x-1">
            {i > 0 && <ChevronRightIcon className="size-4 shrink-0 text-on-surface-variant" />}
            {/* px-2 with -mx-2 widens the tap area to at least 48px (DESIGN.md §5) without
                moving the text: a short word like "Home" or "መነሻ" is narrower than that. */}
            <Link
              href={crumb.href}
              className="-mx-2 inline-flex min-h-12 min-w-12 items-center px-2 text-primary underline underline-offset-4 hover:text-primary-container active:text-primary-container"
            >
              {crumb.label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
