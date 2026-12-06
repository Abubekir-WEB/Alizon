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
            {i > 0 && <ChevronRightIcon className="size-4 shrink-0 text-text-muted" />}
            <Link href={crumb.href} className="inline-flex min-h-12 items-center text-primary underline underline-offset-4">
              {crumb.label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
