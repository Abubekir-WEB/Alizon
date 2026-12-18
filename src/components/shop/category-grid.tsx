import { useTranslations } from 'next-intl';
import { ChevronRightIcon } from '@/components/ui/icons';
import { Link } from '@/i18n/navigation';
import type { CategoryTile } from '@/server/catalog';

/** Category tiles on the home page: two columns on phones (data-tour="categories"). */
export function CategoryGrid({ categories }: { categories: CategoryTile[] }) {
  const t = useTranslations('Catalog');
  return (
    <ul data-tour="categories" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {categories.map((category) => (
        <li key={category.slug} className="flex">
          <Link
            href={`/categories/${category.slug}`}
            className="flex min-h-24 w-full flex-col justify-between gap-2 rounded-md border border-outline-variant bg-surface p-3 transition-colors duration-150 hover:border-primary active:border-primary-container active:bg-surface-container-low"
          >
            <span className="font-semibold text-primary-container wrap-anywhere">{category.name}</span>
            <span className="flex items-center justify-between gap-2 text-sm text-on-surface-variant">
              {t('productCount', { count: category.productCount })}
              <ChevronRightIcon className="size-5 shrink-0 text-primary" />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
